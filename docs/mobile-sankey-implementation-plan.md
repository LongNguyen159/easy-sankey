# Mobile Sankey implementation plan

## Objective

Implement a touch-friendly overview for the Sankey page in Easy Sankey. The first screen should answer “Where did my money go this month?” Show the selected month, cash surplus or deficit, and a compact flow. Let users inspect a group and open an individual entry. Make the existing full Sankey available with one tap.

Work from the current checkout and follow the repository instructions. Use the existing Angular, ECharts, month picker, and entry editor. This task covers the mobile Sankey page at `/?view=sankey`. Preserve the desktop page and the single-month Sankey dialog, including its category and entry highlights. Keep the existing downstream charts, budget section, and their entry points.

## Target experience

| Area | Behavior |
| --- | --- |
| Month picker | Keep the current picker and navbar behavior. Use the same selected month in the overview and full chart. |
| Monthly summary | Put cash surplus above the chart. Show **Cash deficit** when the balance is negative. Show total savings when investments make it distinct from cash surplus, and savings rate when available. Follow the compact home page's numeric hierarchy. |
| Flow | Render a simplified top-to-bottom Sankey with net income feeding spending categories, investments, and positive cash surplus. Show up to two largest income sources plus an **Other income** group when the upstream amounts can be represented accurately. Collapse a single source into the net income stage if a separate node adds no information. |
| Spending groups | Start with the three largest positive spending categories. Roll up the remaining positive categories into **Other spending**. Keep uncategorised spending distinct in the breakdown, whether it appears on its own or lands inside **Other spending**. Keep investments and cash surplus separate from the spending limit. |
| Group details | Tap a group to focus it and show its breakdown immediately below the chart. Provide equivalent HTML controls with readable names and amounts. Tapping the selected group again clears the selection. |
| Full Sankey | Provide a visible **Full Sankey** action and an **Overview** return action within the page. Put the existing Horizontal/Vertical, Trends, and Budgets controls in full mode, wherever applicable. |
| Safe layout | Use the shared compact page padding. Give the flow room on a phone and allow wider gutters on iPad. Let the page scroll naturally across the chart. Keep the manual height resize handle on desktop. |

The initial group limits are design defaults. Keep them in one place. A phone-width chart may use sparse labels on the canvas if all groups and amounts are clearly labeled in the adjacent HTML controls. The normal interaction is a tap on a node or group control, with full-size list rows for drilling into entries. A thin ribbon is optional to tap.

## Existing code to inspect

| File | Role |
| --- | --- |
| `src/app/pages/main-page/main-page.component.ts` | `showSankey()`, `mobile()` from `MobileLayoutService`, selected month data, `revealedEntryName()`, `sankeySection`, and `openChartEntry(id)`. The edit method already routes compact entry editing to the shared mobile entry editor. Review when the reveal scroll runs relative to chart creation. |
| `src/app/pages/main-page/main-page.component.html` | Compact home summary, mobile Sankey month picker, full chart bindings, and following budget and distribution sections. |
| `src/app/components/charts/sankey-chart/sankey-chart.component.{ts,html,scss}` | Shared ECharts component, orientation, budgeting projection, click and drag handling, summary, height resize, and existing chart highlight lifecycle. |
| `src/app/components/models.ts` | `SingleMonthData`, `SankeyData`, `SankeyNode`, `SankeyLink`, `UserDefinedLink`, and entry types. |
| `src/app/utils/month-calculation.ts` and `src/app/utils/envelope-sankey.ts` | Canonical monthly calculations, nested expenses, category view, and the budget-capacity projection. Trace these before selecting inputs for the compact chart. |
| `src/app/pages/main-page-single-month/main-page-single-month.component.html` and `src/app/components/dialogs/main-page-dialog/` | Other callers of the full chart and integration coverage for editing and highlighting. |
| `src/styles.scss` and main page styles | Shared compact page padding, theme tokens, privacy presentation, and mobile layout conventions. |

## Implementation sequence

### 1. Build the overview data from the selected month

- Create a small, pure projection of the existing monthly data. Give the overview stable group IDs, display labels, numeric amounts, and breakdown membership. Give editable rows the real entry ID. Keep the projection in presentation code and leave stored data and canonical calculations alone.
- Use the actual-spending basis. The existing `categoryView` is available on an envelope projection. The unwrapped graph is already the base graph when that projection is absent. Inspect the existing expense tree and aggregation helpers as well. The full budget graph can size links to the greater of allowance and spending, which would exaggerate spending in the overview.
- Roll up nested expenses once. A parent can have its own residual spending in addition to its children. The parent total and child totals cannot both be counted as separate spending. Reconcile category totals, investment outflows, and cash surplus to a representative month's canonical data before wiring the chart. Use the existing category-name lookup and keep group and entry identity independent of display names.
- Take net income from the canonical usable-income figure. With tax entries, only draw source-to-net flows if the amounts reconcile on a net basis. If the app has only gross-by-source amounts, start the chart at **Net income** and show source detail separately with its gross label, if surfaced. Skip zero or invalid links and omit empty rollups. Sort by amount with a stable tie break.
- Add an explicit **Funding shortfall** source when positive outflows exceed positive net income and a coherent flow can be drawn. Label it as the gap in the month's income, show the canonical deficit in the summary, and keep it distinct from actual income. For cases that cannot be represented faithfully with nonnegative links, such as signed offsets that do not reconcile or negative net income, show the same summary and breakdown without the diagram. Keep **Full Sankey** available. Never draw a negative or absolute-valued surplus ribbon.
- Preserve exact underlying figures and format them using the app's selected currency and locale. Use the repository's existing money precision rules for reconciliation. Apply the chart and page's existing sensitive-data behavior to the new amounts and names, including any amounts drawn on the canvas.

### 2. Add the compact overview and connect it to the page

- Add a focused overview component under the chart components if needed. Let the parent provide the selected month, own overview/full mode, and handle entry editing. Keep group selection local to the overview. Mount the active chart only, and keep the following page sections outside the mode switch.
- Enter the new overview only when `mobile() && showSankey()`. Keep a local mode choice for the current page visit. Switching modes retains the selected month. Changing month or leaving the overview clears the selected group. On a same-month data refresh, retain the group if its stable ID still exists.
- Reuse the current mobile month picker and the existing compact spacing and summary conventions. Render the overview summary only once in the active view. Keep the full chart's current financial summary in full mode. Prefer a small input with an existing-behavior default if the full chart needs an option to hide the resize handle on the mobile page.
- Reuse the existing ECharts integration, formatting, and palette wherever practical. Give the simplified chart fixed stage order, width-aware spacing, and no node dragging. Avoid routing the overview group click through the full chart's editable-node handler, which expects a real entry and can show a snackbar. Leave the full chart's desktop node gestures intact.
- Keep the chart readable as the container resizes or the device rotates. Use the existing compact layout service for the choice of view and CSS/container sizing for space within the view. An iPad in compact mode gets the same interaction model, with more room.

### 3. Wire group selection, entry editing, and reveals

- Offer the same selection operation from the chart node and a semantic HTML button. Show focused flows and a visible selected state on the corresponding button. Use text or state alongside color. Use native buttons with `aria-pressed` for the group selection, and ordinary buttons for editable rows. Use the existing touch target sizing and focus styles.
- A normal category shows its contributing entries. **Other spending** lists the hidden categories with their amounts and allows the user to expand one for its entries. Use the same interaction for **Other income** if present. Keep the breakdown in place and preserve normal vertical touch scrolling. Investments show their contributing entries. Cash surplus and funding shortfall are informational and have no editor action.
- Emit entry IDs and call the existing `openChartEntry(id)` path. Maintain the selected group when the editor closes and it still exists. If an edit moves an entry to another group, refresh the data and remove stale rows.
- Preserve **Reveal in chart** by opening full mode for a valid reveal for the selected month. Preserve the existing highlighted-entry binding and fallback to category view. Ensure the chart is mounted before the reveal scroll executes, and leave the full chart active when the highlight clears. Avoid routing through the compact overview based on label matching, since grouping can hide the entry. Continue using the full chart's established highlight-dismissal semantics.

### 4. Verify the change

Add focused tests for the projection and compact route behavior. Extend the existing main page and Sankey tests where appropriate. Cover these cases.

| Scenario | Expected result |
| --- | --- |
| Large month with nested entries and several categories | Stable groups, exact totals, no double-counted parent and child amounts, and `Other spending` containing every collapsed category. |
| Budget allowance exceeds actual spending | Compact category amounts use actual spending. The full chart still shows the existing budget and category views. |
| Multiple income sources with tax | Net income is accurate. The overview represents upstream flows only when they reconcile with net income. |
| Investments and cash surplus | Both appear as distinct destinations when positive, with correct total savings and savings rate in the summary. |
| Deficit, expenses without income, income only, empty month, and nonrepresentable signed values | Summary matches canonical values. The model omits invalid links, uses a labeled shortfall where supported, and provides a useful breakdown or existing empty-state action. |
| Group tap, repeated tap, and row tap | Group selection and clearing work with touch and keyboard. Row tap opens the existing editor with the correct month and ID. Synthetic groups do not trigger the editable-node snackbar. |
| Month change, editing, and mode switching | The current month survives switching. Old group details clear on a new month. Editing refreshes amounts and membership. |
| Reveal hidden entry | Full chart mounts, scrolls into view, and shows the existing highlight even when the entry would fall inside `Other spending`. |
| Desktop and the single-month dialog | Full chart options, resizing on desktop, entry editing, and existing highlights behave as before. |

Run `npm run check`, `npm test`, and the web build with `npm run build:web`. If a command is blocked by the environment, record the exact blocker and the narrower checks that ran. Verify the compact view in iPhone Safari or Simulator, at a narrow phone width and at iPad width. Check long labels, dark and light mode, hidden sensitive data, scrolling over the chart, editor opening and dismissal, rotation, and the absence of page-level horizontal overflow. Check desktop and a single-month reveal in the dialog. Report which browser or device checks were actually performed.

## Done when

- The compact Sankey page opens on the overview and shows the month, signed financial summary, and readable groups without zooming.
- The user can reach an entry from the breakdown and switch to the full chart in one tap. Switching charts leaves the selected month intact.
- Grouped amounts reconcile with the existing monthly calculations, including tax, investments, nested entries, budgets, and deficit cases.
- The full chart's desktop and dialog callers pass their existing checks. The change introduces no dependency, route, or persisted schema changes.
- The implementation handoff lists changed files, the final group limits and any layout decisions, verification results, and remaining device checks.
