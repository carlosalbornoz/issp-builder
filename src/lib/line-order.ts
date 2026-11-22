/**
 * One line order for Part IV, shared by the editor and the PDF.
 *
 * The PDF's A tables group line items by expense category (DICT handout
 * order, Uncategorized last) and only ever order lines within their category.
 * The editor used to keep a flat stored order that meant something different
 * on every surface; these helpers make the PDF's grouping the single rule —
 * the year pages and Cycle View group through the same function, and a sort
 * (drag handle or arrow key) moves a line only within its category group.
 *
 * Stored array order stays the persistence format; "sorted" means the flat
 * array has been rewritten so each category's lines are contiguous and in
 * their displayed order (the grouping below is then stable regardless).
 */

import { categoryName, categoryOrder } from "@/lib/expense-categories";
import type { LineItem } from "@/lib/store/types";

export interface CategoryGroup {
  /** Expense-category id, or "" for the Uncategorized group. */
  id: string;
  label: string;
  items: LineItem[];
  subtotal: number;
}

/**
 * Group line items by expense category in DICT handout order, with
 * subtotals. Uncategorized items group under "Uncategorized" (label) and
 * sort last. The PDF A tables, the Part IV year pages and Cycle View all
 * render through this one function, so their orders can't drift.
 */
export function groupLinesByCategory(lines: LineItem[]): CategoryGroup[] {
  const map = new Map<string, LineItem[]>();
  for (const l of lines) {
    const key = l.categoryId || "";
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(l);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => (a ? categoryOrder(a) : Infinity) - (b ? categoryOrder(b) : Infinity))
    .map(([id, items]) => ({
      id,
      label: id ? categoryName(id) : "Uncategorized",
      items,
      subtotal: items.reduce((s, l) => s + l.qty * l.unitCost, 0),
    }));
}

/**
 * Reorder `lines` so the item `activeId` takes the position of `overId`
 * among the lines of the same category; lines of other categories keep
 * their positions untouched. Returns the input array unchanged when either
 * id is unknown or the two lines belong to different categories — a drag
 * never crosses category groups (use the category picker / edit drawer to
 * move a line to another group).
 */
export function moveWithinCategory(lines: LineItem[], activeId: string, overId: string): LineItem[] {
  const active = lines.find((l) => l.id === activeId);
  const over = lines.find((l) => l.id === overId);
  if (!active || !over || activeId === overId) return lines;
  if ((active.categoryId || "") !== (over.categoryId || "")) return lines;

  // Indexes (in the flat array) of this category's lines, in order
  const catKey = active.categoryId || "";
  const members = lines
    .map((l, i) => ({ l, i }))
    .filter(({ l }) => (l.categoryId || "") === catKey);
  const from = members.findIndex(({ l }) => l.id === activeId);
  const to = members.findIndex(({ l }) => l.id === overId);
  if (from === -1 || to === -1) return lines;

  const next = [...lines];
  if (from < to) {
    for (let k = from; k < to; k++) next[members[k].i] = members[k + 1].l;
    next[members[to].i] = members[from].l;
  } else {
    for (let k = from; k > to; k--) next[members[k].i] = members[k - 1].l;
    next[members[to].i] = members[from].l;
  }
  return next;
}

/**
 * Rewrite `lines` so the items whose ids appear in `orderedIds` follow that
 * sequence, in the positions those items already occupy; items not listed
 * keep their relative order in between. This is the Cycle View write-back:
 * each year's bucket is reordered to follow the dragged row order (each row
 * contributes its cell id for that year), and lines the cycle view didn't
 * render (mis-paired same-name rows, off-duration strays) stay put.
 */
export function reorderByIds(lines: LineItem[], orderedIds: string[]): LineItem[] {
  const order = new Map(orderedIds.map((id, i) => [id, i] as const));
  if (order.size === 0) return lines;
  const listed = lines
    .filter((l) => order.has(l.id))
    .sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  let k = 0;
  return lines.map((l) => (order.has(l.id) ? listed[k++] : l));
}
