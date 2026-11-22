# Plan — One line order for Part IV, and drag handles for every sortable list (2026-10-03)

> Status: **implemented 2026-11-22 on branch `feat/order-and-drag-impl`** (off main `4597f05` + the issue #8 nudge fix `18db2ea`; the original `feat/order-and-drag` worktree is archived). Four commits, one per phase: `4eb1feb` (line-order + year-page groups + PDF import), `b59b065` (@dnd-kit + handles on II-A/III-D/III-E/year pages, reorder-buttons removed), `39e21f7` (Cycle View groups + applyCycleOrder), phase 4 (smoke + docs). Gates: `verify-line-order.ts`, `smoke-order-and-drag.mjs`, full suite green. Not deployed.

> **Credit:** builds directly on contributor **kosinix**'s line-item operations
> (move up/down for II-A / III-D / III-E, Part IV reorder / duplicate /
> move-to-year, merged 2026-10-02 via `feat/kosinix-line-item-ops`). This plan
> replaces the up/down buttons with drag handles and unifies the ordering rules
> across surfaces; the duplicate and move-to-year machinery is kept as-is.

## Problem (explored 2026-10-03)

The same Part IV lines appear in three different orders:

| Surface | Rule today |
|---|---|
| Year page (list + table) | Flat stored order of that year; the new up/down buttons reorder that year only. |
| Cycle View | Year 1 order; items first seen in a later year are appended. A reorder on the Year 2/3 page has no effect. No reorder of its own. |
| PDF A tables | Lines grouped by expense category (`groupByCategory`, DICT handout order, Uncategorized last); stored order only within a category. |

So a user's sort mostly does nothing in the PDF (a line can only move within its category), and Cycle View ignores later-year sorts. The DICT template does not require category grouping in the A tables — it is the app's own structure (since the UACS era); B.4 carries the per-category totals.

The new up/down buttons also cost a lot of room on phones (two 40px buttons per row).

## Decisions (Carlos, 2026-10-03)

- **Q1 — the PDF's structure is the truth.** Keep category groups in the PDF A tables; the year pages and Cycle View show the same groups. A sort moves a line only within its category.
- **Q2 — scope of a sort.** On a year page a sort changes that year only; in Cycle View a sort applies to every year where the item exists. Cycle View gains sorting.
- **Q3 — drag handles.** Replace the up/down buttons everywhere (II-A concerns, III-D systems, III-E.1/E.2 projects, Part IV year pages, Cycle View) with one drag handle, built on `@dnd-kit`, with keyboard support and touch rules.

## Defaults this plan assumes (say so if any is wrong)

1. Category groups in the editor are always on (no toggle), with the PDF's heading text and a per-category subtotal; Uncategorized last, with its amber "Set category" flag.
2. Drag works only inside one category group (inside one CO/MOOE section of one project/category). To move a line elsewhere, the existing tools stay: the category picker (the line then appears in its new group), the drawer's project/class fields, and the "move to another year" menu.
3. A new line lands at the end of its category group; a duplicate lands right after its original (already true).
4. Drag is off while Cycle View's search box filters rows (positions would be ambiguous); the handle shows disabled with a tooltip.
5. While a tall II-A concern card is dragged, a compact copy (number + concern text, one line) follows the pointer.

## Design

### A. One ordering module — `src/lib/line-order.ts`
- `groupLinesByCategory(lines)` — moved from the PDF renderer (`render-issp-html.ts` `groupByCategory`) so the editor and the PDF use the same function, same order, same labels.
- `moveWithinCategory(lines, activeId, overId)` — reorders a year's flat array so `activeId` takes `overId`'s place among the lines of the same category; lines of other categories keep their positions. Refuses (returns the input) across categories.
- `applyCycleOrder(part4, groupClass, orderedRowIds)` — Cycle View: for every year, reorders that year's lines of the group+class so their relative order follows the cycle rows (each row's cell id per year); lines not in the given rows keep their places.
- Cycle View's row order rule stays "earliest year first" (documented); after a Cycle View drag every year carries the same relative order, so all three surfaces agree from then on.

### B. Drag infrastructure — `src/components/ui/sortable.tsx`
- Targeted install: `npm install @dnd-kit/core@^6.3.1 @dnd-kit/sortable@^10 @dnd-kit/utilities` (React 19 OK; a targeted install is allowed while prod is live — no node_modules wipe).
- `SortableList` (DndContext + SortableContext, vertical strategy, auto-scroll, `restrictToVerticalAxis`/parent modifiers) and `useSortableRow` + `DragHandle`.
- Sensors: Pointer (activation distance 6px, so a tap never starts a drag) and Keyboard (`sortableKeyboardCoordinates`: Space/Enter to pick up, arrows to move, Space/Enter to drop, Esc to cancel). Screen-reader announcements in plain English ("Picked up Laptops. Position 2 of 4.").
- `DragHandle`: grip icon, 28px desktop / 40px on `coarse`, `touch-action: none` on the handle only (the rest of the row still scrolls), `cursor-grab`, `aria-label="Drag to reorder <name>"`, tooltip "Drag to reorder (or focus and press Space, then arrow keys)". It really drags (usability principle 9).
- Click guard: the drop never triggers the row's click (Part IV rows open the drawer on tap).
- Remove `components/ui/reorder-buttons.tsx` and the move/up-down handlers once every list uses the handle.

### C. Surfaces
- **II-A / III-D / III-E.1 / III-E.2:** handle at the left of the card header (replaces the two arrow buttons; frees one 40px slot on phones). Store writes stay the same (`update(projects)` etc.); the delete dialog keeps keying by id.
- **Part IV year page — list mode:** CO and MOOE sections show category sub-headings (name + subtotal) like the PDF; each category group is its own SortableList. **Table mode:** category sub-header rows; rows drag within their category (`<tbody>` per category).
- **Cycle View — list and table:** same category sub-groups inside each group+class; drag writes every year via `applyCycleOrder`; disabled while searching.
- **PDF:** unchanged output; imports `groupLinesByCategory` from the shared module.

## Tests
- `scripts/verify-line-order.ts` (red first): grouping identical to the PDF (order, labels, Uncategorized last); `moveWithinCategory` within / refuses across categories / leaves other categories in place; `applyCycleOrder` makes every year follow the cycle order and leaves unrelated lines alone; **PDF order == editor order** for a fixture (render HTML, compare row sequences).
- `scripts/smoke-order-and-drag.mjs`: keyboard drag (deterministic) and pointer drag on II-A, III-E, a Part IV category group and Cycle View; asserts IDB order, the PDF HTML order via `/api/export`, no drawer opened by a drag, handle is 40×40 under touch emulation, drag disabled while searching; phone (390, touch) + desktop screenshots read.
- Existing gates: tsc, lint, all verify scripts, `smoke-hidden-values`, `smoke-part4-cycle`, `smoke-part2a-oo-single` (prod copies use `endsWith("/editor")`).

## Phases (one commit each)
1. `line-order.ts` + PDF uses it + year pages show category groups (up/down still work, within category) — red→green on `verify-line-order`.
2. `@dnd-kit` + `sortable.tsx`; replace up/down in II-A, III-D, III-E, Part IV year pages; remove `reorder-buttons.tsx`.
3. Cycle View category groups + drag across all years (`applyCycleOrder`); search disables drag.
4. Smoke + screenshots; docs (CONTEXT "Line order", usability skill note, project-status), What's New; deploy only on Carlos's go-ahead.

## Risks
- Same-name items in one group+class can mis-pair in Cycle View (existing, documented trade-off); `applyCycleOrder` uses cell ids, so it never moves a line it did not render.
- Drag inside `overflow-x-auto` tables (Cycle View `min-w-[960px]`): restrict to the vertical axis and the scroll container.
- Bundle: `@dnd-kit` adds roughly 15–20 kB gzipped to the editor routes.
