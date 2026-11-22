// One line order for Part IV: the PDF's category grouping (DICT handout
// order, Uncategorized last) is the single ordering rule, and a sort moves a
// line only within its category. The year pages and Cycle View group through
// groupLinesByCategory (the same function the PDF renderer uses), so their
// orders cannot drift; moveWithinCategory/reorderByIds are the write-backs.
// Run: npx tsx scripts/verify-line-order.ts   (expect: ALL CHECKS PASSED)
import assert from "node:assert/strict";
import { createEmptyDocument } from "../src/lib/store/defaults";
import { toRenderData } from "../src/lib/pdf/to-render-data";
import { renderContentHtml } from "../src/lib/pdf/render-issp-html";
import { groupLinesByCategory, moveWithinCategory, reorderByIds } from "../src/lib/line-order";
import {
  YEAR_KEYS,
  applyCycleOrder,
  groupLineItemsAcrossCycle,
  type CycleGroupDescriptor,
} from "../src/components/issp-editor/part4/part4-cycle-model";
import type { LineItem } from "../src/lib/store/types";

// Handout order: machinery (1) < communication (2) < software (4);
// "" (uncategorized) always last.
const MACH = "co-ict-machinery-equipment";
const COMM = "co-communication-equipment";
const SOFT = "co-ict-software";

function line(id: string, categoryId: string, item = `Item ${id}`, qty = 1, unitCost = 100): LineItem {
  return { id, item, office: "", categoryId, fundSource: "General Appropriations Act", qty, unitCost };
}

// ─── grouping: handout order, labels, subtotals, Uncategorized last ──────────
{
  // Flat order deliberately scrambled: software, uncategorized, machinery, …
  const lines = [
    line("s1", SOFT), line("u1", ""), line("m1", MACH), line("c1", COMM),
    line("s2", SOFT), line("u2", ""), line("m2", MACH, "Item m2", 2, 50),
  ];
  const groups = groupLinesByCategory(lines);
  assert.deepEqual(groups.map((g) => g.id), [MACH, COMM, SOFT, ""], "groups in DICT handout order, Uncategorized last");
  assert.deepEqual(groups.map((g) => g.label), [
    "ICT Machinery and Equipment", "Communication Equipment", "ICT Software", "Uncategorized",
  ], "labels");
  assert.deepEqual(groups.map((g) => g.items.map((l) => l.id)), [
    ["m1", "m2"], ["c1"], ["s1", "s2"], ["u1", "u2"],
  ], "stored order preserved within a category");
  assert.equal(groups[0].subtotal, 100 + 2 * 50, "subtotal = Σ qty × unitCost (m1 100 + m2 2×50)");
  assert.deepEqual(groupLinesByCategory([]), [], "no lines → no groups");
}

// ─── moveWithinCategory: within / refuses across / others untouched ──────────
{
  // Flat: [m1, c1, m2, u1, m3] — machinery at 0 and 2 with COMM between
  const lines = [line("m1", MACH), line("c1", COMM), line("m2", MACH), line("u1", ""), line("m3", MACH)];

  // Move m3 up one visual slot: within machinery it passes over c1
  const up = moveWithinCategory(lines, "m3", "m1");
  assert.deepEqual(up.map((l) => l.id), ["m3", "c1", "m1", "u1", "m2"],
    "m3 jumps to m1's slot; c1 and u1 keep their flat positions");

  // Move m1 down to m3 (last of its category) — does not run past the group
  const down = moveWithinCategory(lines, "m1", "m3");
  assert.deepEqual(down.map((l) => l.id), ["m2", "c1", "m3", "u1", "m1"],
    "m1 lands at m3's slot");

  // Cross-category drags refuse (return input unchanged)
  assert.equal(moveWithinCategory(lines, "m1", "c1"), lines, "drag across categories refused (m→c)");
  assert.equal(moveWithinCategory(lines, "u1", "m1"), lines, "drag across categories refused (u→m)");
  assert.equal(moveWithinCategory(lines, "nope", "m1"), lines, "unknown active id refused");
  assert.equal(moveWithinCategory(lines, "m1", "m1"), lines, "drop on itself is a no-op");

  // Uncategorized drags stay inside Uncategorized
  const lines2 = [line("u1", ""), line("m1", MACH), line("u2", "")];
  assert.deepEqual(moveWithinCategory(lines2, "u2", "u1").map((l) => l.id), ["u2", "m1", "u1"],
    "uncategorized reorder skips over the machinery line between them");
}

// ─── reorderByIds: every year follows the cycle row order, others stay ────────
{
  const y = [line("a", MACH), line("b", MACH), line("c", MACH), line("x", SOFT)];
  // Drag moved row c before a (cycle order c,a,b); x was not rendered by the cycle view
  const out = reorderByIds(y, ["c", "a", "b"]);
  assert.deepEqual(out.map((l) => l.id), ["c", "a", "b", "x"], "listed ids follow the cycle order");
  // A row missing from a later year's bucket: that year keeps the rest ordered
  const y2 = [line("a", MACH), line("c", MACH)];
  assert.deepEqual(reorderByIds(y2, ["c", "a", "b"]).map((l) => l.id), ["c", "a"],
    "ids absent from this year are ignored");
  assert.equal(reorderByIds(y, []), y, "empty order is a no-op");
}

// ─── PDF order == editor order for a fixture ─────────────────────────────────
{
  const doc = createEmptyDocument({
    title: "Line order fixture", startYear: 2028, endYear: 2030, amendmentNumber: 0, scope: "AGENCY_WIDE",
    agencyHeadName: "Head", agency: { name: "Smoke Agency", acronym: "SMK", type: "NGA", websiteUrl: "", logoBase64: null },
  });
  // Stored flat order is scrambled across categories; both surfaces must show
  // handout order, and within each category the stored order.
  doc.part4.year1.officeProductivity.capitalOutlay = [
    line("s1", SOFT, "Software line one"),
    line("u1", "", "Uncategorized line"),
    line("m1", MACH, "Machinery line one"),
    line("s2", SOFT, "Software line two"),
    line("m2", MACH, "Machinery line two"),
  ];
  const groups = groupLinesByCategory(doc.part4.year1.officeProductivity.capitalOutlay);
  assert.deepEqual(groups.map((g) => g.id), [MACH, SOFT, ""], "editor grouping: handout order, Uncategorized last");

  const html = renderContentHtml(toRenderData(doc));
  const pos = (s: string) => html.indexOf(s);
  assert.ok(pos("Machinery line one") > -1 && pos("Machinery line two") > -1 && pos("Software line one") > -1,
    "fixture lines present in the PDF");
  // A-table rows of year 2028 appear in grouped order: machinery block, then
  // software, then uncategorized — regardless of the stored flat order.
  assert.ok(pos("ICT Machinery and Equipment") < pos("Machinery line one"), "PDF prints the machinery heading before its lines");
  assert.ok(pos("Machinery line two") < pos("ICT Software"), "machinery block ends before the software heading");
  assert.ok(pos("Software line two") < pos("Uncategorized"), "software block ends before Uncategorized");
  // And the PDF's row sequence within a category equals the editor's
  const pdfRows = ["Machinery line one", "Machinery line two", "Software line one", "Software line two", "Uncategorized line"];
  const positions = pdfRows.map(pos);
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b), "PDF row sequence == grouped editor order");
}

// ─── applyCycleOrder: every year follows the dragged row order ───────────────
{
  const group: CycleGroupDescriptor = { kind: "officeProductivity", label: "Office Productivity", activeYears: [...YEAR_KEYS] };
  // year1: a,b,c(+x unpaired); year2: a,b only; year3: b,c (+a missing)
  const budget = (lines: LineItem[]) => ({
    officeProductivity: { capitalOutlay: lines, mooe: [] },
    internalProjects: {}, crossAgencyProjects: {}, continuingCosts: { mooe: [] },
  });
  const part4 = {
    year1: budget([line("a", MACH, "Shared"), line("b", MACH, "Second"), line("c", MACH, "Third"), line("x", SOFT, "Other cat")]),
    year2: budget([line("a2", MACH, "Shared"), line("b2", MACH, "Second")]),
    year3: budget([line("b3", MACH, "Second"), line("c3", MACH, "Third")]),
  };
  const rows = groupLineItemsAcrossCycle(part4, [group]);
  assert.equal(rows.length, 4, "cycle rows: 3 shared-name rows + 1 other-category");
  // Drag "Third" above "Shared": new row order for that category
  const orderedRows = [rows.find((r) => r.item === "Third")!, rows.find((r) => r.item === "Shared")!, rows.find((r) => r.item === "Second")!];
  const { part4: next, touchedYears } = applyCycleOrder(part4, group, "capitalOutlay", orderedRows);
  // year2 only spans Shared+Second, whose relative order the drag did not
  // change — so it is already in order and (correctly) not written.
  assert.deepEqual(touchedYears.sort(), ["year1", "year3"], "years whose order actually changes are written");
  assert.deepEqual(next.year1.officeProductivity.capitalOutlay.map((l) => l.item), ["Third", "Shared", "Second", "Other cat"],
    "year1 follows the new order; the unpaired other-category line keeps its place");
  assert.deepEqual(next.year2.officeProductivity.capitalOutlay.map((l) => l.item), ["Shared", "Second"],
    "year2 unchanged: Shared-before-Second is already the dragged order (Third absent)");
  assert.deepEqual(next.year3.officeProductivity.capitalOutlay.map((l) => l.item), ["Third", "Second"],
    "year3 follows the new order for the rows it has (Shared absent)");
  // Idempotence: applying the same order again writes nothing
  const again = applyCycleOrder(next, group, "capitalOutlay", orderedRows);
  assert.deepEqual(again.touchedYears, [], "re-applying the same order touches nothing");
}

console.log("ALL CHECKS PASSED");
