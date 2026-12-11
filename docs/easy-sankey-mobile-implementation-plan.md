# Easy Sankey mobile implementation plan

## Assignment

Implement the mobile experience in the **Easy Sankey** Angular repository. Verify that the checkout has `src/app/pages/main-page`, `src/app/components/navbar`, and `src/app/services/data.service.ts` before editing. The PQ Service checkout belongs to a different project.

Prioritize logging an expense or income with one hand. The default flow is **+ Add → amount → name → Save expense**. For income, tap **Income** before saving. Keep the existing desktop experience, account model, data schema, and Drive sync behavior.

## Product requirements

| Order | Control | Behavior |
| --- | --- | --- |
| 1 | Amount | Required. Focus it from the Add action and request the decimal keypad. Accept both `12,50` and `12.50`. Next moves to Name where supported. |
| 2 | Name | Required. Trim whitespace, apply the existing naming rules, and show a useful error when the name cannot be saved. |
| 3 | Type | Visible Expense / Income toggle. Default every new entry to Expense. Show Save expense or Save income to match the selection. |
| 4 | Category | Optional. Show it directly below Type when the selected entry type supports it. Leave it empty by default. |
| 5 | Budget | Optional. Put it under More details and show the applicable budgets for the target month and entry type. Leave it empty by default. |

- Open the form in a bottom sheet. Keep the save action reachable above the keyboard and let the sheet content scroll. Since browser keyboard activation can depend on the original tap, test this on iOS. The user must be able to tap Amount directly if the keypad does not open automatically.
- Default a new entry to the current calendar month using the app’s local month convention. Show the destination month so the user knows where the entry will go. Offer a month override under More details. Changing the month must refresh the budget options and clear any budget that is no longer valid.
- Allow users to open a saved entry from the mobile list or global search and add, change, or clear its category and budget. Keep category and budget independent and apply the existing eligibility rules. The desktop input list currently disables the category source on income and tax entries.
- Show a compact month summary and recent entries on the mobile home screen. Put newly saved entries at the top. Keep the Sankey and finance analytics accessible from the menu. Load the chart view when opened.
- Put a floating **+ Add** button at the horizontal center near the bottom of the mobile home screen. Allow for the bottom safe area and browser chrome. Reserve enough space at the end of the list to keep its final row reachable.
- Collapse the mobile navbar into a single menu icon with global search as the first item in the opened surface. Keep Home, analytics, and the existing relevant navigation and account actions reachable. Surface actionable sync states through the menu or the existing sync notice.

## Implementation sequence

### 1. Establish responsive behavior

- Use viewport width alone. Start with **below 768 CSS pixels** for mobile and **768 pixels and above** for desktop. Check navbar fit around the cutoff before changing it, and record any adjustment.
- Use the same media query for the Angular render decision and layout styles. Keep it consistent across home and navbar. The layout must respond to resizing and rotation without a reload. A narrow Electron window can enter mobile mode.
- Reuse the current routes and underlying data. Keep the existing desktop navigation, search result handling, and editor entry points. Keep any open entry draft available if the viewport crosses the breakpoint.

### 2. Implement the mobile entry sheet and save path

- Inspect `src/app/components/input-list/input-list.component.ts` and its template for entry construction, name validation, category sources, budget eligibility, and existing drafts. Use the existing entry model in `src/app/components/models.ts`. Preserve the ID, edit time, and fields that the compact form does not expose when editing an existing entry.
- Use a labeled decimal input with locale-aware handling for comma and point. Verify the entered string before converting it, reject ambiguous or invalid values, and use the repository’s amount constraints. Keep type separate from the amount sign. Focus Amount first and keep focus order aligned with the visible form.
- Connect the sheet to `src/app/services/data.service.ts` and the existing database and web draft mechanisms. Prefer an existing entry mutation. If the save API requires a full month array, assemble the change from the latest month state inside the serialized save path and preserve other entries. Honor pending edits, revision checks, and Drive conflict handling. Avoid taking a month snapshot when the sheet opens and later replacing the entire month with it.
- Inspect the return value before treating a save as successful. The current `saveMonthDraft` path has validation branches that can return without committing. Close the sheet and update the list only after confirmed local persistence. Drive upload can continue in the background. Keep form values visible on failure, show an actionable error, disable double submission, and keep the same entry ID on retry.
- Use the existing styling tokens and Angular Material dialog accessibility behavior for focus trapping, dismissal, and restoring focus. Provide visible labels, comfortable touch targets, and a way to dismiss the sheet without losing data silently after edits.

### 3. Wire up mobile home and navigation

- Use `src/app/pages/main-page/main-page.component.*` for responsive home composition and month data. Use the existing totals and entry metadata. Order the mobile list so newly saved entries appear first without modifying the saved desktop order. Give older records with missing edit timestamps a stable fallback.
- In `src/app/components/navbar/navbar.component.*` and `navbar-search.component.ts`, reuse the global search index, current-month preference, and result grouping. Give the mobile search an overlay that supports text input and touch. Selecting a result should open that entry using its exact ID and month, including results outside the home month.
- Keep analytics reachable through the menu using the existing Finance Manager and Sankey views. Keep the mobile landing view lightweight and avoid mounting the Sankey until requested. Confirm that the floating action and sync notices do not obscure entries or each other.

## Verification and completion

| Scenario | Expected result |
| --- | --- |
| Add expense or income on a phone | Amount and name are sufficient for an expense. Income takes one additional tap. After successful local save, the new entry appears once and has the selected type and amount. |
| Enter invalid or conflicting data | Empty, invalid, duplicate, or reserved values are handled according to the form and existing entry rules. The sheet stays open with the entered values and a clear message. |
| Save with optional fields | Category and budget can both be omitted or assigned later where eligible. Switching type or target month cannot save an incompatible selection. |
| Retry or change the month concurrently | Rapid taps and retry create at most one entry. Existing entries and unrelated changes survive. The sheet gives clear feedback if the save requires conflict resolution. |
| Search and edit | Search finds entries from other months. A result opens the intended entry, and edits preserve its identity and unrelated fields. |
| Test viewport and keyboard | Verify widths around 768 px, a small phone, and phone rotation. Check iPhone Safari and Android Chrome for keypad, scrolling, safe-area spacing, and access to Save. Check desktop web and Electron for navigation and editor regressions. |
| Test persistence and sync | Refresh after local save and verify the entry is present. Verify pending Drive sync, failure feedback, and conflict handling through the existing flow. |

Run `npm run check`, `npm test`, and `npm run build:web` in Easy Sankey. Use focused coverage for amount parsing and save behavior where existing tests would miss a regression, especially duplicate submission or overwriting another entry. In the handoff, report the files changed, the final breakpoint, the checks performed, and any device or runtime verification still pending.
