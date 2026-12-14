import { TestBed } from '@angular/core/testing';
import type { DriveComparison } from '../../../../../features/drive-sync/status';
import { DriveChangesComponent } from './drive-changes.component';

describe(DriveChangesComponent.name, () => {
  it('highlights whole words and matches reordered items by ID', async () => {
    const fuel = { ID: 'fuel', Name: 'Car fuel' };
    const insurance = { ID: 'insurance', Name: 'Car insurance' };
    const parking = { ID: 'parking', Name: 'Car parking' };
    const comparison: DriveComparison = {
      showYear: false,
      groups: [{
        name: 'Entries',
        rows: [
          { key: 'name', name: 'Coffee', local: true, drive: true, editedSides: { local: true, drive: false }, fields: [
            { label: 'Name', local: 'Coffee beans', drive: 'Toffee beans' },
            { label: 'Amount', local: '€2.00', drive: '€2.00', highlightWhole: true },
          ] },
          { key: 'order', name: 'Display order', local: true, drive: true, fields: [
            { kind: 'order', label: 'Order', local: [fuel, insurance, parking],
              drive: [{ ...insurance, Name: 'Insurance' }, parking, fuel] },
          ] },
        ],
      }],
    };
    const fixture = TestBed.createComponent(DriveChangesComponent);
    fixture.componentRef.setInput('load', () => Promise.resolve(comparison));
    await fixture.componentInstance.refresh(() => Promise.resolve(comparison));
    fixture.detectChanges();

    const table: HTMLTableElement = fixture.nativeElement.querySelector('table');
    expect(Array.from(table.querySelectorAll('thead th'), header => header.textContent)).toEqual([
      'Item', 'Keep local copy', 'Keep Google Drive',
    ]);
    const cells = Array.from(table.querySelectorAll('td'));
    expect(table.textContent).not.toContain('Amount');
    expect(cells[0].querySelector('.copy-badge')).toBeNull();
    expect(cells[1].querySelector('.copy-badge')).toBeNull();
    expect(cells.map(cell => cell.querySelector('.field-value')?.textContent)).toEqual([
      'Coffee', 'Toffee', 'Car fuel', 'Car fuel',
    ]);
    expect(cells.map(cell => Array.from(cell.querySelectorAll('.field-value .changed'), span => span.textContent))).toEqual([
      ['Coffee'], [], ['Car fuel'], ['Car fuel'],
    ]);
  });

  it('marks a deletion in the column where the item was removed', async () => {
    const comparison: DriveComparison = {
      showYear: false,
      groups: [{
        name: 'Entries',
        rows: [{
          key: 'coffee', name: 'Coffee', local: false, drive: true,
          difference: { kind: 'deleted', side: 'local' },
          fields: [{ label: 'Name', drive: 'Coffee' }],
        }, {
          key: 'fuel', name: 'Fuel', local: false, drive: true,
          difference: { kind: 'added', side: 'drive' },
          fields: [{ label: 'Name', drive: 'Fuel' }],
        }],
      }],
    };
    const fixture = TestBed.createComponent(DriveChangesComponent);
    fixture.componentRef.setInput('load', () => Promise.resolve(comparison));
    await fixture.componentInstance.refresh(() => Promise.resolve(comparison));
    fixture.detectChanges();

    const table: HTMLTableElement = fixture.nativeElement.querySelector('table');
    const cells = table.querySelectorAll('td');
    expect(cells[0].querySelector('.removed')?.textContent).toBe('Deleted');
    expect(cells[1].querySelector('.field-value')?.textContent).toBe('Coffee');
    expect(cells[1].querySelector('.removed, .added, .changed')).toBeNull();
    expect(cells[2].querySelector('.absent-copy')?.textContent).toBe('Absent');
    expect(cells[3].querySelector('.copy-badge')).toBeNull();
    expect(cells[3].querySelector('.field-value .added')?.textContent).toBe('Fuel');
  });
});
