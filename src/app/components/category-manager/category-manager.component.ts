import { NgTemplateOutlet } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDragPlaceholder, CdkDragPreview, CdkDropList, moveItemInArray } from '@angular/cdk/drag-drop';
import { afterNextRender, ChangeDetectorRef, Component, computed, DestroyRef, inject, Injector, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ExpenseCategoryDetails } from '../models';
import { CategoryService } from '../../services/category.service';
import { ColorService } from '../../services/color.service';
import { DataService } from '../../services/data.service';
import { UiService } from '../../services/ui.service';
import { MobileLayoutService } from '../../services/mobile-layout.service';
import { EntrySwipeRowComponent } from '../entry-swipe-row/entry-swipe-row.component';

@Component({
  selector: 'app-category-manager',
  imports: [CdkDrag, CdkDragHandle, CdkDragPlaceholder, CdkDragPreview, CdkDropList, MatButtonModule, MatIconModule, MatTooltipModule, NgTemplateOutlet, EntrySwipeRowComponent],
  templateUrl: './category-manager.component.html',
  styleUrl: './category-manager.component.scss',
})
export class CategoryManagerComponent {
  readonly showHeading = input(true);

  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly dialog = inject(MatDialog);
  private readonly categoryService = inject(CategoryService);
  private readonly dataService = inject(DataService);
  private readonly uiService = inject(UiService);
  protected readonly colorService = inject(ColorService);
  protected readonly mobile = inject(MobileLayoutService).active;
  private deleting = false;
  protected readonly pendingOrder = signal<ExpenseCategoryDetails[] | null>(null);
  protected readonly categories = computed(() => this.pendingOrder() ?? this.categoryService.categories());
  private openingEditor = false;
  protected async openEditor(category: ExpenseCategoryDetails | null = null): Promise<void> {
    if (this.openingEditor) return;
    this.openingEditor = true;
    try {
      const { CategoryEditorDialogComponent, CATEGORY_EDITOR_DIALOG_SIZE } = await import('../dialogs/category-editor-dialog/category-editor-dialog.component');
      if (!this.destroyRef.destroyed) {
        this.dialog.open(CategoryEditorDialogComponent, { data: category, ...CATEGORY_EDITOR_DIALOG_SIZE });
      }
    } catch {
      if (!this.destroyRef.destroyed) this.uiService.showSnackBar('Could not open the category editor.');
    } finally {
      this.openingEditor = false;
    }
  }

  protected async drop(event: CdkDragDrop<ExpenseCategoryDetails[], ExpenseCategoryDetails[], ExpenseCategoryDetails>): Promise<void> {
    if (!event.isPointerOverContainer || event.previousIndex === event.currentIndex) return;

    const reordered = [...this.categories()];
    moveItemInArray(reordered, event.previousIndex, event.currentIndex);
    this.pendingOrder.set(reordered);
    this.changeDetector.detectChanges();
    try {
      await this.moveCategory(event.item.data, event.currentIndex);
    } finally {
      this.pendingOrder.set(null);
    }
  }

  protected async moveWithKeyboard(event: Event, category: ExpenseCategoryDetails, toIndex: number): Promise<void> {
    event.preventDefault();
    if (this.pendingOrder()) return;
    const handle = event.currentTarget as HTMLButtonElement;
    if ((await this.moveCategory(category, toIndex))) {
      afterNextRender(() => handle.focus(), { injector: this.injector });
    }
  }

  private async moveCategory(category: ExpenseCategoryDetails, toIndex: number): Promise<boolean> {
    if (!(await this.categoryService.move(category.value, toIndex))) return false;
    void this.announcer.announce(`${category.label} moved to position ${toIndex + 1} of ${this.categories().length}.`);
    return true;
  }

  protected async remove(category: ExpenseCategoryDetails): Promise<void> {
    if (this.deleting) return;
    this.deleting = true;
    try {
      const confirmed = await firstValueFrom(this.uiService.openConfirmDialog({
        title: `Delete “${category.label}”?`,
        message: 'Entries in this category will become uncategorized. Any budget or tracker for this category will be removed.',
        cancelLabel: 'Cancel',
        confirmLabel: 'Delete',
        confirmColor: 'warn',
      }, '440px', 'auto'));
      if (confirmed) await this.dataService.removeCategory(category.value);
    } catch {
      this.uiService.showSnackBar('Could not delete the category. Try again.');
    } finally {
      this.deleting = false;
    }
  }
}
