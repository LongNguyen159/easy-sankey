# Finance Manager compact layout and savings-rate chart

## Goal and scope

Add monthly savings rate to the savings and cash surplus chart with a secondary percentage axis. Make Finance Manager easier to read and operate on compact screens. Apart from the new chart option, preserve the current desktop layout and interactions. Keep the existing data calculations, timeframe rules, forecast generation, category ranking, drill-down behavior, and persistence.

Use the app’s existing compact-mode signal, `MobileLayoutService.active` in `src/app/services/mobile-layout.service.ts`. It matches widths below 768 px or coarse inputs with no hover. Use compact mode for layout and input capabilities for gesture decisions where they differ. A narrow Electron window still has a mouse.

## 1. Capture the baseline

- Inspect the Finance Manager route in `src/app/pages/storage-page/storage-page.component.html` and the shared view in `src/app/components/storage-manager/`. Also open the storage dialog, which uses the same component without a projected navbar.
- Record desktop screenshots at the top and after scrolling. Exercise the timeframe presets and custom range, forecasts, legend and zoom, category view toggles, category search and shortcuts, month and category drill-down, and distribution controls. Record any existing issue separately so it can be distinguished from a regression.
- Check compact in a narrow mouse-driven window and on a touch device. Preserve existing workspace edits and capture representative fixtures without using personal financial data in screenshots.

## 2. Add the percentage series

Work in `src/app/components/charts/savings-and-surplus-line-chart/`. `StorageManagerComponent.monthlyTrendChartData()` already supplies `MonthlyTrendChartData.savings?.savingsRate` for recorded and forecast months. The value is in percentage points. The existing `savingsRate()` helper in `src/app/utils/month-calculation.ts` returns null for nonpositive net income. The period summary already computes a rate from the recorded totals. Keep that summary distinct from the monthly series.

- Add a right-side value axis and bind the savings-rate line to it with `yAxisIndex: 1`. Existing series stay on the left currency axis. Label the right ticks with a locale-aware percent format and omit right-axis gridlines. Use a distinct line style or color with adequate contrast in both themes. Allow negative rates and rates above 100%.
- Put “Savings rate” in the same legend as the other series. Default it off and hide the right axis until it is selected so the initial desktop chart keeps its current emphasis and plot width. Use the existing legend selection flow and preserve its other defaults. Update axis visibility through the chart’s existing option path. Keep chart and series identities stable when toggling, filtering or resizing so the legend and zoom do not reset.
- Plot recorded values as a solid line and existing forecast values as a dashed line under the same legend item, using distinct stable series IDs. Use null gaps for missing months, absent savings metrics, and undefined rates. Keep zero as a valid plotted value. A dashed segment may join the immediately preceding valid actual point at the forecast boundary. Keep gaps across unavailable months. With no valid rates, show an unavailable hint when the option is selected and avoid a misleading percentage scale.
- Extend the chart’s custom tooltip to format rate rows as percentages, including the forecast label. Keep the existing ordering and currency formatting for money rows. Check the first forecast month, a sparse period, and a range where the rate is the only selected series.

## 3. Reflow the compact overview and navbar

- Use the main page’s compact summary in `src/app/pages/main-page/main-page.component.html` and `main-page-mobile-overview.scss` as the typography reference. In Finance Manager, make **Total savings** the large primary value. Put **Cumulative cash surplus**, **Invested**, and **Savings rate** below it as quieter labelled values in one summary block. Use the same values and conditional helper text as the current overview, including the unavailable-rate dash and the share invested when applicable. Retain currency and percentage formatting, sensitive-data markers, meaningful labels, and readable long values. Keep the four desktop cards in their existing layout.
- The navbar already assigns projected center content to a second grid row at narrow widths. The timeframe field’s 13 rem width can make that row harder to fit, but the center projection itself introduces the row. For the compact Finance Manager route, use the existing `showMobileCenter` input and omit the desktop center template from the compact DOM. Keep Back and existing status behavior. Show the selected period in the overview or timeframe control and keep the desktop expanded selector and collapsed period summary as they are.
- Keep a single interactive instance of the existing timeframe template and its connected overlay in each active layout. When crossing the breakpoint, preserve the selected preset and range. If the custom-range overlay is open, close it cleanly as its anchor moves and ensure focus can reach the new trigger. Keep the dialog fallback usable and preserve its desktop placement.

## 4. Widen charts and move compact controls near the bottom

Use Finance Manager-scoped styles and pass compact presentation into chart components where CSS alone cannot change chart options. Keep a single live chart for each section across layout changes.

| Section | Above the chart on compact screens | Below the chart on compact screens |
| --- | --- | --- |
| Savings and cash surplus | Overview and selected period. Keep Show forecasts near the top as a secondary control because it affects multiple sections. | Timeframe selector and chart legend, including Savings rate. |
| Income and spending | Section heading. | Interactive legend. |
| Category Trends | Section heading. | Stacked bars / Spanned bars / Stacked area switch and interactive legend. Let the switch fit the available width with readable labels and touch targets. |
| Category Detail | Section heading and selected category name. | Searchable category picker, Biggest changes shortcuts, and the uncategorized action when available. |
| Net Income Distribution | Section heading. Keep scroll shortcuts secondary. | Treemap / Sunburst and Reset Zoom. The current `actionsPosition` moves the scroll/reset controls only, so place the mode switch explicitly. |

- Reduce compact page gutters from the current route’s `p-8`, use the available width for each chart, and remove the compact distribution chart’s 80% width constraint. Keep a small safe inset for controls and device safe areas. Check the actual ECharts plot width as well as the host width. Tighten compact `grid` insets and top spacing, and reserve room below the plot for axis labels and the legend. Prefer fewer month labels over cropped text. Check the right-side percent labels with rates enabled, long currency labels, and the forecast region labels. Keep desktop sizing, spacing and control positions.
- Reuse the existing handlers, labels, selected values, and overlay behavior. Keep responsive control order consistent with keyboard focus order where there are DOM controls. Use the existing ECharts/ngx-echarts resize handling first. If chart width changes are missed when a parent or dialog reflows, observe the chart container and call `chart.resize()` as needed, with cleanup on destruction.
- The chart entry points are under `src/app/components/charts/`: `savings-and-surplus-line-chart/`, `income-spending-trend/`, `category-trends-chart/`, `category-regression-chart/`, and `treemap-chart/`. Scope placement changes to Finance Manager. The distribution chart also serves `income-distribution-chart/`, and the category regression chart is used in the category drill-down dialog.

## 5. Tune native ECharts touch interactions

The lockfile pins Apache ECharts 6.1.0. ECharts supports touch via its event layer, native tooltip and axis-pointer options, and inside zoom. Use the existing renderer and directive.

- Start with a confined, compact axis tooltip and test the ECharts x-axis pointer handle for inspecting a month on touch. Keep inspection separate from activation. A deliberate tap on a valid chart target must still open the same month or category detail once. A drag on the handle or a scroll gesture must not open it. Where the axis handle is incompatible with a chart, use an existing non-drill target for inspection where available, and keep the tap on data targets assigned to drill-down. Avoid attaching multiple click handlers to the same chart action.
- Inspect `BaseChartComponent.bindMonthSelection()` in `src/app/base-components/base-chart/`. It already maps zrender clicks within the plot to months. Keep the recorded-month guards and existing category-series behavior. Verify that blank, missing and forecast regions retain their current click policy. Keep desktop hover, pointer feedback, click behavior and wheel/trackpad zoom.
- Verify that a vertical one-finger swipe starting over a chart scrolls the page. Evaluate compact-only inside-zoom and pointer settings locally if the plot claims the gesture. Preserve existing touch zoom where compatible with page scrolling. For a conflict that cannot be resolved with gesture settings, keep equivalent horizontal zoom through a reachable explicit control and verify that it retains the same chart range behavior. Avoid blanket touch overrides on the app shell or chart base class. Test a real iPhone before choosing the final gesture settings.
- Verify that tooltips stay inside the viewport, do not linger over controls after scrolling or opening detail, and respect existing theme and sensitive-data behavior. Keep the legend and other controls easy to tap and their selected state legible.

## 6. Render Biggest changes as a compact list

In `src/app/components/storage-manager/storage-manager.component.html` and its styles, render the existing ranked changes as quiet, full-width rows with lightweight separators. Keep the comparison months as a muted caption. Each row is a real button with a category name on the left and a signed, tabular currency delta on the right. Let long names wrap, preserve readable amounts, and show selection through a subtle background and `aria-pressed`. Provide comparable focus and pressed feedback. Keep the desktop button group.

Use the existing `categoryChanges()`, `selectedCategoryId`, and `selectedCategoryReport()`. Retain the current ranking and maximum of three results, category search, empty-state text, and separate uncategorized action. The picker and shortcuts must update the same selected category and chart.

## 7. Verify before completion

- Update the existing savings chart spec where it currently asserts that “Savings rate” is absent. Cover the second-axis binding, actual and forecast series, a missing month, a zero or negative income month, a valid 0% rate, negative and above-100% rates, and mixed money/percent tooltip formatting. Keep the existing monthly savings forecast assertions. Extend the Finance Manager spec where useful for a compact-only placement or state-preservation regression.
- Exercise compact widths around 320, 375–390, and 767–768 px, a wide touch viewport, and desktop. Check iPhone Safari and standalone PWA where available, a narrow mouse-driven window, and desktop Electron and web. Cover landscape, light and dark themes, long category names and amounts, and empty or one-month data. Confirm one navbar row on compact, usable chart width, no horizontal page overflow, and controls clear of the mobile bottom bar.
- For both layouts, verify custom range and overlay focus, forecast toggling, legend selections, zoom and resize, chart clicks, category switching, uncategorized spending, and treemap/sunburst. Resize in both directions with a chosen timeframe, category, view mode and legend selection. Confirm the selections and existing zoom persist through the layout change. Verify desktop chart positions, default series, scroll behavior and the storage dialog against the baseline. Check for duplicate drill-down events and privacy-mode rendering.
- Run the affected Angular specs, then `npm run check`, `npm test`, and `npm run build:web`. Check the production bundle and component style budgets in `angular.json` before changing any limits. Report any pre-existing failures separately and state which platforms were actually exercised.

## ECharts references

- [Apache ECharts options for tooltip, axis pointer, grid, legend, and inside zoom](https://echarts.apache.org/en/option.html)
- [Apache ECharts event and action handbook](https://echarts.apache.org/handbook/en/concepts/event/)
- [Apache ECharts container sizing and resize handbook](https://echarts.apache.org/handbook/en/concepts/chart-size/)
- [Apache ECharts example of a touch axis pointer](https://echarts.apache.org/examples/en/editor.html?c=line-tooltip-touch)
