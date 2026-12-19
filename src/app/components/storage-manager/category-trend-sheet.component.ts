import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatIconModule } from '@angular/material/icon';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { CategoryService } from '../../services/category.service';
import { CurrencyService } from '../../services/currency.service';

export interface CategoryTrendSheetData {
  month: string;
  isPrediction?: boolean;
  categories: { name: string; value: number; entries: { name: string; value: number }[] }[];
}

@Component({
  selector: 'app-category-trend-sheet',
  imports: [CurrencyPipe, DatePipe, MatButtonModule, MatDialogModule, MatIconModule, MatExpansionModule],
  templateUrl: './category-trend-sheet.component.html',
  styleUrl: './category-trend-sheet.component.scss',
})
export class CategoryTrendSheetComponent {
  protected readonly data = inject<CategoryTrendSheetData>(MAT_DIALOG_DATA);
  protected readonly categoryService = inject(CategoryService);
  protected readonly currencyService = inject(CurrencyService);
}
