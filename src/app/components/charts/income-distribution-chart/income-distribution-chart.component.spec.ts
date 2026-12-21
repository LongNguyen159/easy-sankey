import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { DatePipe } from '@angular/common';
import { provideRouter } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideTestDatabase } from '../../../testing/database';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { getInstanceByDom } from 'echarts';
import { NgxEchartsDirective } from 'ngx-echarts';
import { By } from '@angular/platform-browser';
import { outputToObservable } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';

import { IncomeDistributionChartComponent } from './income-distribution-chart.component';

describe('IncomeDistributionChartComponent', () => {
  let component: IncomeDistributionChartComponent;
  let fixture: ComponentFixture<IncomeDistributionChartComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [DatePipe, provideNoopAnimations(), provideRouter([]), { provide: MAT_DIALOG_DATA, useValue: {} }, { provide: MatDialogRef, useValue: { close: () => {} } }, ...provideTestDatabase()],
      imports: [IncomeDistributionChartComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(IncomeDistributionChartComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('keeps the previous chart size from extending the page when the bar plot shrinks', async () => {
    const categories = Array.from({ length: 60 }, (_, index) => ({ name: `Category ${index}`, value: index + 1 }));
    fixture.componentRef.setInput('chartHeight', '200px');
    fixture.componentRef.setInput('pieChartData', categories);
    fixture.detectChanges();

    const plotElement = fixture.debugElement.query(By.directive(NgxEchartsDirective));
    const plot: HTMLElement = plotElement.nativeElement;
    const directive = plotElement.injector.get(NgxEchartsDirective);
    const chart = getInstanceByDom(plot) ?? await firstValueFrom(outputToObservable(directive.chartInit));
    chart.resize();
    expect(chart.getHeight()).toBeGreaterThan(1000);

    fixture.componentRef.setInput('pieChartData', categories.slice(0, 1));
    fixture.detectChanges();

    const content = plot.parentElement!;
    expect(plot.clientHeight).toBe(200);
    expect(content.scrollHeight).toBe(content.clientHeight);
  });

  it('uses regular expenses as the denominator in pie and stacked bar views', () => {
    component.pieChartData = [
      { name: 'Rent', value: 600 }, { name: 'Groceries', value: 400 },
      { name: 'ETF', value: 300 }, { name: 'Surplus', value: 700 },
    ];
    component.regularExpenseTree = [
      { name: 'Groceries', value: 400, children: [{ name: 'Food shop', value: 400, children: [] }] },
      { name: 'Rent', value: 600, children: [] },
    ];

    component.setExpenseDistribution(true);
    expect(component.regularExpenses).toBe(1000);
    expect(component.barLegend.map(item => item.name)).toEqual(['Rent', 'Groceries']);
    component.setChartView('stacked');
    component.toggleBar('Rent');
    expect(component.visibleBarCount).toBe(1);
    component.setExpenseDistribution(false);
    expect(component.barLegend.map(item => item.name)).toContain('ETF');
  });
});
