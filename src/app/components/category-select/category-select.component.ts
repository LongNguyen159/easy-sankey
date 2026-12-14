import { afterRenderEffect, ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, output, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelect, MatSelectChange, MatSelectModule } from '@angular/material/select';
import { NgxMatSelectSearchModule } from 'ngx-mat-select-search';
import { CategoryService } from '../../services/category.service';
import { ColorService } from '../../services/color.service';
import { UiService } from '../../services/ui.service';
import { ManageCategoriesDialogComponent } from '../dialogs/manage-categories-dialog/manage-categories-dialog.component';
import { ExpenseCategoryDetails } from '../models';

@Component({
  selector: 'app-category-select',
  imports: [ReactiveFormsModule, MatFormFieldModule, MatIconModule, MatSelectModule, NgxMatSelectSearchModule],
  templateUrl: './category-select.component.html',
  styleUrl: './category-select.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class CategorySelectComponent {
  readonly control = input.required<FormControl<string>>();
  readonly categoryChange = output<void>();

  private readonly categories = inject(CategoryService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  private readonly uiService = inject(UiService);
  private readonly errorMatcher = inject(ErrorStateMatcher);
  protected readonly entryErrorMatcher: ErrorStateMatcher = {
    isErrorState: (_, form) => this.errorMatcher.isErrorState(this.control(), form),
  };
  protected readonly addAction = Symbol('add category');
  protected readonly manageAction = Symbol('manage categories');
  protected readonly theme = inject(ColorService);
  protected readonly search = new FormControl('', { nonNullable: true });
  private readonly searchValue = toSignal(this.search.valueChanges, { initialValue: '' });
  protected readonly query = computed(() => this.searchValue().trim().toLowerCase());
  protected readonly showUncategorized = computed(() => 'uncategorized'.includes(this.query()));
  protected readonly options = computed(() =>
    this.categories.categories().filter(category => category.label.toLowerCase().includes(this.query())),
  );
  private readonly actions = [this.addAction, this.manageAction];
  protected readonly rows = computed(() => {
    const categories = this.showUncategorized() ? [null, ...this.options()] : this.options();
    return this.query() ? [...categories, ...this.actions] : [...this.actions, ...categories];
  });
  private readonly select = viewChild.required(MatSelect);

  constructor() {
    afterRenderEffect(() => {
      if (!this.query()) return;

      const select = this.select();
      if (!select.panelOpen) return;

      // Keep typing focus in the search field while highlighting the first result for Enter.
      const firstMatchValue = this.showUncategorized() ? '' : this.options()[0]?.value;
      const firstOption = select.options.find(option => !option.disabled && option.value === firstMatchValue);
      if (firstOption) select._keyManager.setActiveItem(firstOption);
    });
  }

  protected selectedCategory(): ExpenseCategoryDetails | undefined {
    return this.categories.get(this.control().value);
  }

  protected selectOption({ source, value }: MatSelectChange): void {
    const control = this.control();
    this.search.reset();

    if (value === this.addAction || value === this.manageAction) {
      // Action rows use the select's keyboard navigation without replacing the category.
      source.value = this.selectedCategory()?.value ?? '';
      if (!source.panelOpen) return;
      source.close();
      source.focus();

      if (value === this.addAction) {
        void this.addCategory(control);
      } else {
        this.dialog.open(ManageCategoriesDialogComponent, { width: '540px' });
      }
      return;
    }

    control.markAsDirty();
    control.setValue(value);
    this.categoryChange.emit();
  }

  private addingCategory = false;
  private async addCategory(control: FormControl<string>): Promise<void> {
    if (this.addingCategory) return;
    this.addingCategory = true;
    try {
      const { CategoryEditorDialogComponent, CATEGORY_EDITOR_DIALOG_SIZE } = await import('../dialogs/category-editor-dialog/category-editor-dialog.component');
      if (this.destroyRef.destroyed || control !== this.control() || !control.enabled) return;
      this.dialog.open<InstanceType<typeof CategoryEditorDialogComponent>, null, ExpenseCategoryDetails>(
        CategoryEditorDialogComponent, { data: null, ...CATEGORY_EDITOR_DIALOG_SIZE },
      ).afterClosed().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(saved => {
        if (saved && control === this.control() && control.enabled) {
          control.markAsDirty();
          control.setValue(saved.value);
          this.categoryChange.emit();
        }
      });
    } catch {
      if (!this.destroyRef.destroyed) this.uiService.showSnackBar('Could not open the category editor.');
    } finally {
      this.addingCategory = false;
    }
  }
}
