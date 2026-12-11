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
          { key: 'name', name: 'Coffee', local: true, drive: true, fields: [
            { label: 'Name', local: 'Coffee beans', drive: 'Toffee beans' },
          ] },
          { key: 'order', name: 'Display order', local: true, drive: true, fields: [
            { kind: 'order', label: 'Order', local: [fuel, insurance, parking],
              drive: [{ ...insurance, Name: 'Insurance' }, parking, fuel] },
          ] },
        ],
      }],
    };
    const fixture = TestBed.createComponent(DriveChangesComponent);
    fixture.componentRef.setInput('localLabel', 'Local');
    fixture.componentRef.setInput('load', () => Promise.resolve(comparison));
    await fixture.componentInstance.refresh(() => Promise.resolve(comparison));
    fixture.detectChanges();

    const table: HTMLTableElement = fixture.nativeElement.querySelector('table');
    const cells = Array.from(table.querySelectorAll('td'));
    expect(cells.map(cell => cell.querySelector('.field-value')?.textContent)).toEqual([
      'Coffee beans', 'Toffee beans', 'Car fuel, Car insurance, Car parking', 'Insurance, Car parking, Car fuel',
    ]);
    expect(cells.map(cell => Array.from(cell.querySelectorAll('.field-value .changed'), span => span.textContent))).toEqual([
      ['Coffee'], ['Toffee'], ['Car fuel'], ['Car fuel'],
    ]);
  });
});
