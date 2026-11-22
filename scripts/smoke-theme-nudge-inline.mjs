// Issue #8 regression smoke: the editor's theme nudges render inline in the
// sidebar footer — with a nudge visible, every in-viewport nav link and the
// save-status line must stay visible and clickable (nothing overlays them).
//
// Setup: demo doc + stored theme "system-light", with the one-time eGov
// migration and BetterGovPH reset pre-armed off so neither rewrites the theme
// under us; that combination is what shows the "Try themes" nudge.
import puppeteer from "puppeteer";

const CHROME = "/root/.cache/puppeteer/chrome/linux-148.0.7778.167/chrome-linux64/chrome";
const BASE = "http://localhost:3000";
const DEMO = "/root/apps/issp/public/demo/ncwtr-issp-2026-2028.issp";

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

// Nav links VISIBLE in the nav's scrollport (plus the save-status line) must
// not intersect the card. Links scrolled out of the scrollport don't count —
// they are reachable by scrolling, which is the acceptance criterion.
function overlaps(page) {
  return page.evaluate(() => {
    const card = document.querySelector('[data-nudge="theme"]');
    if (!card) return { error: "no nudge card" };
    const c = card.getBoundingClientRect();
    const aside = document.querySelector("aside");
    const nav = document.querySelector("aside nav");
    const asideRect = aside?.getBoundingClientRect();
    const navRect = nav?.getBoundingClientRect();
    const intersect = (a, b) =>
      !(a.right < b.left || b.right < a.left || a.bottom < b.top || b.bottom < a.top);
    const hits = [];
    const targets = [
      ...document.querySelectorAll("aside nav a"),
      aside?.querySelector(".border-t > .text-xs") ?? null,
    ].filter(Boolean);
    let visibleCount = 0;
    for (const el of targets) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      // Clip the link to the nav scrollport (save-status has no scroll parent)
      const clip = el.closest("nav") ? navRect : { top: 0, bottom: innerHeight, left: 0, right: innerWidth };
      const visible = {
        left: Math.max(r.left, clip.left), right: Math.min(r.right, clip.right),
        top: Math.max(r.top, clip.top), bottom: Math.min(r.bottom, clip.bottom),
      };
      if (visible.right <= visible.left || visible.bottom <= visible.top) continue; // scrolled out
      visibleCount++;
      if (intersect(visible, c)) hits.push(el.textContent.trim().slice(0, 40));
    }
    const inViewport = c.top >= 0 && c.bottom <= innerHeight && c.height > 0;
    const inAside =
      !!asideRect && c.left >= asideRect.left && c.right <= asideRect.right + 1;
    return { hits, inViewport, inAside, count: targets.length, visibleCount };
  });
}

async function armNudge(page, { theme }) {
  await page.evaluate((t) => {
    localStorage.setItem("issp-theme", t);
    localStorage.setItem("issp-theme-egov-migrated", "1"); // skip eGov migration
    localStorage.setItem("issp-theme-bettergov-reset", "1"); // skip one-time reset
    localStorage.removeItem("issp-theme-nudge-dismissed");
    localStorage.removeItem("issp-theme-migration-nudge-dismissed");
  }, theme);
  await page.goto(BASE + "/editor", { waitUntil: "domcontentloaded", timeout: 30000 });
}

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  page.on("pageerror", (e) => console.error("PAGE ERROR:", e.message));

  // 1. Load the demo doc (home upload → /editor)
  await page.goto(BASE + "/", { waitUntil: "networkidle0", timeout: 30000 });
  const input = await page.$('input[type="file"]');
  if (!input) throw new Error("no file input on home page");
  await input.uploadFile(DEMO);
  await page.waitForFunction(() => location.pathname === "/editor", { timeout: 15000 });
  await page.waitForSelector("aside nav", { timeout: 10000 });

  // 2. "Try themes" nudge (stored system-light, migration already armed)
  await armNudge(page, { theme: "system-light" });
  await page.waitForFunction(() => document.body.innerText.includes("Try themes"), { timeout: 20000 });
  await new Promise((r) => setTimeout(r, 500));

  // A. card visible, inside the sidebar, overlaps nothing
  const a = await overlaps(page);
  check(a.count >= 6, `nav + save-status targets found (${a.count})`);
  check(a.inViewport, "nudge card fully visible in the viewport");
  check(a.inAside, "nudge card sits inside the sidebar");
  check(a.hits.length === 0, `nudge covers no nav link / save status (${JSON.stringify(a.hits)})`);
  await page.screenshot({ path: "/tmp/nudge-try-themes.png" });

  // B. click-through: the bottom-most link visible in the nav scrollport is
  // hittable at the center of its visible part
  const clickThrough = await page.evaluate(() => {
    const nav = document.querySelector("aside nav");
    const nr = nav.getBoundingClientRect();
    const links = [...document.querySelectorAll("aside nav a")]
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.height > 0 && Math.min(r.bottom, nr.bottom) - Math.max(r.top, nr.top) > 4)
      .map(({ el, r }) => ({
        el,
        y: (Math.max(r.top, nr.top) + Math.min(r.bottom, nr.bottom)) / 2,
        x: r.left + r.width / 2,
      }));
    if (!links.length) return false;
    const { el, x, y } = links[links.length - 1];
    const at = document.elementFromPoint(x, y);
    return !!at && (at === el || el.contains(at));
  });
  check(clickThrough, "bottom-most visible nav link is clickable (not covered)");

  // C. Open menu still opens the kebab with the Theme submenu
  await page.evaluate(() => {
    const card = document.querySelector('[data-nudge="theme"]');
    const btn = [...card.querySelectorAll("button")].find((b) => b.textContent.trim() === "Open menu");
    btn.click();
  });
  const menuOpened = await page.waitForFunction(
    () => [...document.querySelectorAll("[role='menuitem']")].some((m) => m.textContent.includes("Theme")),
    { timeout: 5000 },
  ).then(() => true).catch(() => false);
  check(menuOpened, "Open menu opens the kebab menu with the Theme submenu");
  await page.keyboard.press("Escape");

  // D. dismiss removes the card
  await page.evaluate(() => {
    const card = document.querySelector('[data-nudge="theme"]');
    const x = card.querySelector('button[aria-label="Dismiss theme notice"]');
    x.click();
  });
  await new Promise((r) => setTimeout(r, 300));
  const dismissed = await page.evaluate(() => !document.querySelector('[data-nudge="theme"]'));
  check(dismissed, "dismiss removes the nudge card");
  check(
    await page.evaluate(() => localStorage.getItem("issp-theme-nudge-dismissed") === "true"),
    "dismissal persists to localStorage",
  );

  // 3. "New default theme" migration nudge — same non-overlap rule
  await armNudge(page, { theme: "egov-light" });
  await page.waitForFunction(() => document.body.innerText.includes("New default theme"), { timeout: 20000 });
  await new Promise((r) => setTimeout(r, 500));
  const m = await overlaps(page);
  check(m.inViewport && m.inAside, "migration nudge visible inside the sidebar");
  check(m.hits.length === 0, `migration nudge covers no nav link / save status (${JSON.stringify(m.hits)})`);
  await page.screenshot({ path: "/tmp/nudge-migration.png" });
} catch (e) {
  console.error("SMOKE ERROR:", e.message);
  fails++;
} finally {
  await browser.close();
}

console.log(fails === 0 ? "ALL PASS" : `${fails} FAILURES`);
process.exit(fails === 0 ? 0 : 1);
