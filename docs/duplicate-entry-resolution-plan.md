# Duplicate entry resolution implementation plan

## Assignment

Implement the duplicate resolution fixes in Easy Sankey. Start from the current working tree, which includes staged changes that share the dialog between the entry list and clipboard paste. Keep those changes and any unrelated workspace edits.

Start with `src/app/components/input-list/input-list.component.ts` and its template, `src/app/services/data.service.ts`, and `src/app/utils/data-transfer.ts`. Follow the month save path through `features/database/operations.ts` and `features/database/database.js` for category persistence and undo.

## 1. Make the choices clear in the shared dialog

- Group conflicting names using the existing trimmed, case-insensitive comparison. For display, compare the actual names and amounts that would be saved, along with type, source, budget, and monthly repeat. Ignore IDs and edit timestamps when deciding whether the visible details match. Use the existing amount parser and preserve meaningful precision in the comparison.
- When all details match, show the entry once and state where the copies came from. For an existing $10 entry and one pasted $10 copy, show **Keep $10.00** and **Add both → $20.00**. For several copies, use **Add all** and show the total. If the copies all came from the clipboard, say so and make clear that **Keep** saves one copy. Make **Keep** the primary choice for identical entries, and keep an explicit **Cancel** for abandoning the paste.
- When name, amount, type, and source match but budget or monthly repeat differs, show the shared details once. Compare the differing settings and identify which settings each action will keep. When core fields differ, keep the comparison and show every candidate’s amount.
- For a source value, resolve the destination category label, then the clipboard category label, then the parent entry name. Compare and display the source that would actually be saved. Use **None** for an empty source. Retain the dialog’s keyboard and privacy-mode behavior.
- Keep the current combine eligibility. Full entries of different types cannot combine. Preserve the existing rules for expenses, income, and name-only drafts. Combining adds the amounts and keeps the existing entry’s details, or the first pasted entry’s details for clipboard-only groups. Explain which source, budget, or repeat setting survives when those settings differ.

## 2. Preserve child expenses when resolving a typed duplicate

- Use the pasted resolution path as the reference for reassigning child sources to the surviving name. In the typed path, use the saved form snapshot and row IDs to identify the original names of renamed rows. Include the current spellings where needed and preserve real category references. Avoid guessing when a reference cannot be resolved safely.
- Compute the resulting entry hierarchy before removing controls or saving. Validate it for cycles, including self-parenting. If a choice creates a cycle, allow the user to choose another resolution and keep the draft available. Preserve normal validation and the save queue’s revision checks.
- Verify that keeping `food` over `Food` keeps `Groceries` under `food`, and that a child linked to an earlier name of a row renamed into a conflict still has the intended parent after resolution.

## 3. Persist only categories used by the final paste

- Use clipboard category definitions to compare candidates and resolve their sources. After all duplicate decisions and final hierarchy validation, derive the category insertions from surviving entries. Commit those insertions with the month save in the existing database transaction.
- Track the category definitions actually created by the transaction so the paste undo can restore the month and clean up its own category additions in one transaction. Reuse the expected month revision check. Remove an imported category only when it is still the definition created by this paste and has no references after restoration. Inspect the database’s existing category reference handling for entries in other months, recurring templates, and tracking or settings. Preserve a category if it has been edited, adopted elsewhere, or its ownership is uncertain. Avoid using category deletion that would clear independent references.
- Refresh the category cache after a committed addition or removal using the existing reload path. A cancelled resolution or rejected paste should leave both the month and categories as they were.

## 4. Skip writes for unchanged paste results

- After duplicate resolution, compare the final persisted entries, ordering, and category additions with the destination snapshot. If keeping the existing copies leaves the month unchanged, return a distinct outcome from cancellation. Show **These entries already exist**, close the paste prompt as appropriate, and skip the month write, revision change, and undo notification.
- Preserve the existing identical replacement shortcut. If a regular paste contains both identical copies and new entries, keep the selected existing copies and save the new entries normally. Keep the existing behavior for callers that use month transfer for cut or deletion.

## Verification

Extend the existing input-list, data transfer, and data service specs. Add a database test for transactional undo and category reference checks because the Angular fake database does not exercise those guarantees.

| Scenario | Expected result |
| --- | --- |
| Existing $10 expense plus an identical pasted $10 expense | The dialog shows one summary. Keep performs no write or revision change. Add saves $20 under the existing ID. |
| Two identical clipboard entries in a month with no matching entry | The dialog identifies both as pasted. Keep inserts one entry. Add saves one entry with the summed amount. |
| Core details match and budget or repeat differs | The dialog shows the shared details once and compares the differing settings. The saved settings match the choice. |
| Same name with different parents or entry types | The dialog shows actual parent names. Different types disable combining. For eligible same-type entries, combining keeps the base entry’s source, budget, and repeat setting. |
| Resolve a typed duplicate with child expenses | Children still point to the survivor and render beneath it. A resolution that creates a cycle leaves the draft available. |
| Discard a pasted entry that introduced a category | The category is never inserted if no surviving entry uses it. |
| Undo a paste that introduced a used category | Undo restores the previous month and removes the now-unused category. A category edited or used elsewhere survives. A stale month revision blocks the undo. |
| Multiple duplicate groups, with cancellation after an earlier choice | Neither entries nor categories are committed. A paste with both identical and new entries saves the new entries and supports undo. |

Run the focused Chrome Headless specs and database tests, then run `npm run check`, `npm test`, and `npm run build:web`. Report the implemented behavior, test results, and any verification that remains blocked.
