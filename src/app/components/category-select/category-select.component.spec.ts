import { TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { CategoryService } from '../../services/category.service';
import { ColorService } from '../../services/color.service';
import { CategorySelectComponent } from './category-select.component';

describe('CategorySelectComponent', () => {
  it('highlights the first match and selects it on Enter while filtering', async () => {
    const categories = [
      { value: 'food', label: 'Food' },
      { value: 'seafood', label: 'Seafood' },
    ];
    const openDialog = jasmine.createSpy('open');
    TestBed.configureTestingModule({
      providers: [
        { provide: CategoryService, useValue: {
          categories: () => categories,
          get: (value: string) => categories.find(category => category.value === value),
        } },
        { provide: ColorService, useValue: { isDarkMode: () => false } },
        { provide: MatDialog, useValue: { open: openDialog } },
      ],
    });
    const fixture = TestBed.createComponent(CategorySelectComponent);
    const control = new FormControl('', { nonNullable: true });
    fixture.componentRef.setInput('control', control);
    fixture.detectChanges();
    await fixture.whenStable();

    const select = (fixture.nativeElement as HTMLElement).querySelector('mat-select')!;
    select.querySelector<HTMLElement>('.mat-mdc-select-trigger')!.click();
    await fixture.whenStable();

    const panel = document.querySelector<HTMLElement>('.custom-select-panel')!;
    const search = panel.querySelector<HTMLInputElement>('input:not(.mat-select-search-hidden)')!;
    search.value = 'food';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    await fixture.whenStable();

    const options = [...panel.querySelectorAll<HTMLElement>('mat-option:not([aria-disabled="true"])')];
    expect(options.map(option => option.querySelector('.mdc-list-item__primary-text')!.textContent!.trim())).toEqual([
      'Food', 'Seafood', 'Add category', 'Manage categories',
    ]);
    expect(select.getAttribute('aria-activedescendant')).toBe(options[0].id);

    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true }));
    expect(control.value).toBe('food');
    expect(openDialog).not.toHaveBeenCalled();
  });
});
