// Order-and-drag smoke (plan 2026-10-03, phase 4): drag handles reorder via
// keyboard AND pointer, a Part IV drop stays inside its category group, a
// Cycle View drop writes every year the row spans, a drag never opens the
// edit drawer, the handle is 40×40 under touch emulation, and drag is
// disabled while Cycle View's search filters rows.
//
// Stored IDB order is asserted directly — it is the single source of truth
// for the PDF too, whose A tables group through the very same
// groupLinesByCategory (proved against rendered PDF HTML by
// scripts/verify-line-order.ts).
//
// Dev-server drags are timing-sensitive under hydration, so each scenario
// runs up to 3 attempts: re-seed the fixture (idempotent), reload the page,
// settle, drag, verify. A scenario that never passes fails the smoke.
import puppeteer from "puppeteer";

const CHROME = "/root/.cache/puppeteer/chrome/linux-148.0.7778.167/chrome-linux64/chrome";
const BASE = "http://localhost:3000";
const DEMO = "/root/apps/issp/public/demo/ncwtr-issp-2026-2028.issp";
const MACH = "co-ict-machinery-equipment";
const SOFT = "co-ict-software";
// The editor saves to IDB through a debounce — let it flush before asserting.
const SAVE_SETTLE_MS = 2200;
// Key presses need a beat between pick-up, move and drop for the keyboard
// sensor (and React) to register each step.
const KEY_STEP_MS = 300;
const HYDRATION_SETTLE_MS = 800;

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: "new",
  args: ["--no-sandbox", "--disable-setuid-sandbox"],
});

let fails = 0;
function check(cond, msg) {
  if (cond) console.log("PASS:", msg);
  else { console.error("ASSERT FAIL:", msg); fails++; }
}

async function withDoc(page, fnBody) {
  return await page.evaluate(async (fnBody) => {
    const fn = new Function("db", "resolve", "reject", fnBody);
    return await new Promise((resolve, reject) => {
      const req = indexedDB.open("issp-builder", 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains("documents")) db.createObjectStore("documents");
      };
      req.onsuccess = (e) => fn(e.target.result, resolve, reject);
      req.onerror = () => reject(req.error);
    });
  }, fnBody);
}

const readDoc = (page) => withDoc(page, `
  const tx = db.transaction("documents", "readonly");
  const getReq = tx.objectStore("documents").get("current");
  getReq.onsuccess = () => resolve(getReq.result);
  getReq.onerror = () => reject(getReq.error);
  tx.oncomplete = () => db.close();
`);

const writeDoc = (page, mutateSrc) => withDoc(page, `
  const tx = db.transaction("documents", "readwrite");
  const store = tx.objectStore("documents");
  const getReq = store.get("current");
  getReq.onsuccess = () => {
    const doc = getReq.result;
    const next = (${mutateSrc})(doc);
    store.put(next, "current");
  };
  getReq.onerror = () => reject(getReq.error);
  tx.oncomplete = () => { db.close(); resolve(true); };
  tx.onerror = () => reject(tx.error);
`);

// The fixtures every attempt starts from (idempotent — safe to re-run).
const SEED = `(doc) => {
  doc.part2.strategicConcerns = [
    { id: "k1", outcomeIds: [], programIds: [], criticalSystem: "", concern: "Alpha concern", desiredStrategy: "" },
    { id: "k2", outcomeIds: [], programIds: [], criticalSystem: "", concern: "Beta concern", desiredStrategy: "" },
    { id: "k3", outcomeIds: [], programIds: [], criticalSystem: "", concern: "Gamma concern", desiredStrategy: "" },
  ];
  // Flat order scrambled across categories; Routers+Servers share MACH so a
  // drag can reorder them, Licenses (SOFT) must never move for them.
  const L = (id, item, categoryId) => ({ id, item, office: "", categoryId, fundSource: "General Appropriations Act", qty: 1, unitCost: 100 });
  doc.part4.year1 = { ...doc.part4.year1, officeProductivity: { capitalOutlay: [
    L("m-a1", "Routers", "${MACH}"),
    L("s-b1", "Licenses", "${SOFT}"),
    L("m-c1", "Servers", "${MACH}"),
  ], mooe: [] } };
  doc.part4.year2 = { ...doc.part4.year2, officeProductivity: { capitalOutlay: [
    L("m-a2", "Routers", "${MACH}"),
    L("m-c2", "Servers", "${MACH}"),
  ], mooe: [] } };
  doc.part4.year3 = { ...doc.part4.year3, officeProductivity: { capitalOutlay: [], mooe: [] } };
  return doc;
}`;

/** Pointer-drag `el` by (dx, dy) in small steps (dnd-kit activation: 6px). */
async function pointerDrag(page, el, dx, dy) {
  const box = await el.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  // Two phases: cross the activation threshold, let the drag start, then travel.
  await page.mouse.move(x + dx * 0.1, y + dy * 0.1, { steps: 4 });
  await new Promise((r) => setTimeout(r, 150));
  await page.mouse.move(x + dx, y + dy, { steps: 6 });
  await new Promise((r) => setTimeout(r, 150));
  await page.mouse.up();
  await new Promise((r) => setTimeout(r, SAVE_SETTLE_MS));
}

/** Keyboard-drag: focus the handle, Space to pick up, arrows, Space to drop. */
async function keyboardDrag(page, handleEl, arrows) {
  await handleEl.evaluate((h) => h.focus());
  await page.keyboard.press("Space");
  await new Promise((r) => setTimeout(r, KEY_STEP_MS));
  for (const key of arrows) {
    await page.keyboard.press(key);
    await new Promise((r) => setTimeout(r, KEY_STEP_MS));
  }
  await page.keyboard.press("Space");
  await new Promise((r) => setTimeout(r, SAVE_SETTLE_MS));
}

/** One scenario: re-seed, reload, settle, run `perform` (returns boolean).
 *  Up to `tries` attempts against dev-server timing jitter. */
async function scenario(page, path, waitFor, perform, tries = 3) {
  for (let i = 0; i < tries; i++) {
    await writeDoc(page, SEED);
    await page.goto(BASE + path, { waitUntil: "domcontentloaded", timeout: 60000 });
    await waitFor(page);
    await new Promise((r) => setTimeout(r, HYDRATION_SETTLE_MS));
    if (await perform(page)) return true;
  }
  return false;
}

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  page.on("pageerror", (e) => console.error("PAGE ERROR:", e.message));
  // A successful drag leaves the doc unsaved-to-file, which arms the editor's
  // beforeunload guard — and headless Chrome then blocks every later
  // navigation on the dialog. Drop beforeunload listeners entirely.
  await page.evaluateOnNewDocument(() => {
    const orig = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (type, ...rest) {
      if (type === "beforeunload") return;
      return orig.call(this, type, ...rest);
    };
  });

  // 0. Load the demo document (fresh browser profile has none).
  await page.goto(BASE + "/", { waitUntil: "networkidle0", timeout: 30000 });
  const input = await page.$('input[type="file"]');
  if (!input) throw new Error("no file input on home page");
  await input.uploadFile(DEMO);
  await page.waitForFunction(() => location.pathname === "/editor", { timeout: 15000 });
  await page.waitForSelector("aside nav", { timeout: 10000 });

  // ── A. II-A: keyboard drag reorders concerns, deterministically ──────────
  const aOk = await scenario(
    page,
    "/editor/part2/a",
    (p) => p.waitForSelector('[aria-label="Drag to reorder concern #1"]', { timeout: 20000 }),
    async (p) => {
      const handle = await p.$('[aria-label="Drag to reorder concern #1"]');
      await keyboardDrag(p, handle, ["ArrowDown"]);
      const doc = await readDoc(p);
      return doc.part2.strategicConcerns.map((c) => c.id).join(",") === "k2,k1,k3";
    }
  );
  check(aOk, "II-A keyboard drag: concern #1 drops below #2 (IDB order k2,k1,k3)");

  // ── B. Part IV year page: pointer drag within a category group ───────────
  let bDrawerOk = false;
  const bOk = await scenario(
    page,
    "/editor/part4/year1",
    (p) => p.waitForFunction(() => document.body.innerText.includes("Routers"), { timeout: 20000 }).then(() => true),
    async (p) => {
      const serversRowEl = (
        await p.evaluateHandle(() =>
          [...document.querySelectorAll("div")].find(
            (d) => d.textContent.trim().startsWith("Servers") && d.closest("[class*='cursor-pointer']")
          )
        )
      ).asElement();
      if (!serversRowEl) return false;
      const serversHandle = await serversRowEl.$('[aria-label^="Drag to reorder"]');
      if (!serversHandle) return false;
      await pointerDrag(p, serversHandle, 0, -110); // drag up past Routers
      const doc = await readDoc(p);
      // moveWithinCategory's slot-swap: Servers takes Routers' flat slot (0),
      // Routers shifts into Servers' old slot (2), Licenses keeps slot 1 —
      // the grouped view shows Servers above Routers either way.
      const ok =
        doc.part4.year1.officeProductivity.capitalOutlay.map((l) => l.id).join(",") ===
        "m-c1,s-b1,m-a1";
      bDrawerOk = !(await p.$('[data-slot="sheet-content"], [role="dialog"]'));
      if (ok) await p.screenshot({ path: "/tmp/drag-year1-desktop.png" });
      return ok;
    }
  );
  check(bOk, "year1 pointer drag: Servers takes Routers' slot; Licenses keeps its flat slot (m-c1,s-b1,m-a1)");
  check(bDrawerOk, "the drag did not open the edit drawer");
  const groupsShown = await page.evaluate(() => ({
    machinery: document.body.innerText.includes("ICT MACHINERY AND EQUIPMENT"),
    software: document.body.innerText.includes("ICT SOFTWARE"),
  }));
  check(groupsShown.machinery && groupsShown.software, "year page shows the PDF's category headings");

  // ── C. Cycle View: one drag writes every year the row spans ──────────────
  const cOk = await scenario(
    page,
    "/editor/part4/cycle",
    (p) => p.waitForFunction(() => document.body.innerText.includes("Routers"), { timeout: 20000 }).then(() => true),
    async (p) => {
      const serversBtn = (
        await p.evaluateHandle(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Servers")))
      ).asElement();
      if (!serversBtn) return false;
      const cycleRow = await serversBtn.evaluateHandle((b) => b.closest("div"));
      const cycleHandle = await cycleRow.asElement().$('[aria-label^="Drag to reorder"]');
      if (!cycleHandle) return false;
      await pointerDrag(p, cycleHandle, 0, -110);
      const doc = await readDoc(p);
      return (
        doc.part4.year1.officeProductivity.capitalOutlay.map((l) => l.id).join(",") === "m-c1,s-b1,m-a1" &&
        doc.part4.year2.officeProductivity.capitalOutlay.map((l) => l.id).join(",") === "m-c2,m-a2"
      );
    }
  );
  check(cOk, "Cycle View drag: BOTH years follow the new row order");

  // ── D. Search disables drag (on the already-loaded Cycle View) ────────────
  await page.type('input[placeholder*="Search by item"]', "Routers");
  await new Promise((r) => setTimeout(r, 300));
  const handleDisabledWhileSearching = await page.evaluate(() => {
    const h = document.querySelector('[aria-label^="Drag to reorder"]');
    return h ? h.disabled : null;
  });
  check(handleDisabledWhileSearching === true, "drag disabled while the search box filters rows");
  await page.screenshot({ path: "/tmp/drag-cycle-search.png" });

  // ── E. Touch: 40×40 handle ───────────────────────────────────────────────
  const touch = await browser.newPage();
  await touch.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await touch.goto(BASE + "/editor/part4/year1", { waitUntil: "domcontentloaded", timeout: 60000 });
  await touch.waitForSelector('[aria-label^="Drag to reorder"]', { timeout: 20000 });
  await new Promise((r) => setTimeout(r, HYDRATION_SETTLE_MS));
  const touchBox = await touch.evaluate(() => {
    const h = document.querySelector('[aria-label^="Drag to reorder"]');
    const r = h.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height) };
  });
  check(touchBox.w === 40 && touchBox.h === 40, `handle is 40×40 under touch emulation (got ${touchBox.w}×${touchBox.h})`);
  await touch.screenshot({ path: "/tmp/drag-year1-phone.png" });
} catch (e) {
  console.error("SMOKE ERROR:", e.message);
  fails++;
} finally {
  await browser.close();
}

console.log(fails === 0 ? "ALL PASS" : `${fails} FAILURES`);
process.exit(fails === 0 ? 0 : 1);
