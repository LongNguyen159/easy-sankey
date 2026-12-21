
import { ChangeDetectionStrategy, Component, inject, input, linkedSignal, output, ViewEncapsulation } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { DateAdapter } from '@angular/material/core';
import { MatCalendarCellClassFunction, MatYearView } from '@angular/material/datepicker';
import { MatIconModule } from '@angular/material/icon';

@Component({
  selector: 'app-month-calendar',
  imports: [MatIconModule, MatButtonModule, MatYearView],
  templateUrl: './month-calendar.component.html',
  styleUrl: './month-calendar.component.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MonthCalendarComponent {
  private readonly dateAdapter = inject<DateAdapter<Date>>(DateAdapter);

  readonly selected = input.required<Date>();
  readonly minDate = input<Date | null>(null);
  readonly dateFilter = input<(date: Date) => boolean>();
  readonly dateClass = input<MatCalendarCellClassFunction<Date>>(() => '');
  readonly monthSelected = output<Date>();
  protected readonly activeDate = linkedSignal(() =>
    this.dateAdapter.clampDate(this.selected(), this.minDate()),
  );
  protected readonly year = () => this.dateAdapter.getYearName(this.activeDate());

  protected moveYear(offset: number) {
    const date = this.dateAdapter.addCalendarYears(this.activeDate(), offset);
    this.activeDate.set(this.dateAdapter.clampDate(date, this.minDate()));
  }

  protected goToToday() {
    const today = this.dateAdapter.today();
    const currentMonth = this.dateAdapter.createDate(today.getFullYear(), today.getMonth(), 1);
    const minDate = this.minDate();
    this.activeDate.set(this.dateAdapter.clampDate(today, minDate));
    if ((!minDate || currentMonth >= minDate) && (this.dateFilter()?.(currentMonth) ?? true)) {
      this.monthSelected.emit(currentMonth);
    }
  }
}
