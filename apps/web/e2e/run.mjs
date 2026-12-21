/**
 * End-to-end checks in a real Chromium, two "devices" (separate browser profiles)
 * syncing through the local API server.
 *
 *   npm run build -w apps/web && npx vite preview --port 4173 (in apps/web)
 *   npm run local -w apps/api
 *   CHROME_PATH=/path/to/chrome node apps/web/e2e/run.mjs
 */
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const APP = process.env.APP_URL ?? 'http://localhost:4173/';
const API = process.env.API_URL ?? 'http://localhost:8787';
const SHOTS = process.env.SHOTS ?? '/tmp/e2e-shots';
mkdirSync(SHOTS, { recursive: true });
const mod = 'Control';

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox', '--disable-gpu'] });
let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? '✓' : '✗'} ${msg}`);
  if (!cond) failures++;
};

async function device(name, { sync = true, width = 1280, height = 820 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  await ctx.addInitScript(([api, s]) => {
    if (!localStorage.getItem('bp.settings')) localStorage.setItem('bp.settings', JSON.stringify(s ? { syncUrl: api, syncEvery: 1 } : {}));
  }, [API, sync]);
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(APP);
  await page.waitForSelector('.ProseMirror');
  page.ctx = ctx;
  page.label = name;
  return page;
}

const bodies = (page) =>
  page.evaluate(async () => {
    const req = indexedDB.open('blankpage');
    const db = await new Promise((r) => (req.onsuccess = () => r(req.result)));
    const all = db.transaction('records').objectStore('records').getAll();
    return await new Promise((r) => (all.onsuccess = () => r(all.result)));
  });

async function typeNew(page, lines) {
  await page.keyboard.press(`${mod}+Shift+O`);
  await page.waitForTimeout(200);
  await page.click('.ProseMirror');
  for (let i = 0; i < lines.length; i++) {
    await page.keyboard.type(lines[i]);
    if (i < lines.length - 1) await page.keyboard.press('Enter');
  }
  await page.waitForTimeout(500);
}

const syncNow = async (page) => {
  await page.click('.sync-status');
  await page.waitForFunction(() => !document.querySelector('.sync-status.syncing'), null, { timeout: 10000 });
  await page.waitForTimeout(300);
};

// ---------------- single device UI ----------------
const a = await device('A');
await a.click('.ProseMirror');
await a.keyboard.type('# Groceries');
await a.keyboard.press('Enter');
await a.keyboard.type('Milk, eggs and bread #home');
await a.waitForTimeout(600);
ok((await a.locator('.page-row .page-title').first().textContent()) === 'Groceries', 'first line becomes the page title');

// Slash menu: checklist
await a.keyboard.press('Enter');
await a.keyboard.type('/check');
await a.waitForSelector('.popup-menu .menu-item');
await a.keyboard.press('Enter');
await a.keyboard.type('Buy apples');
await a.waitForTimeout(500);
let recs = await bodies(a);
ok(recs.some((r) => r.data.body.includes('- [ ] Buy apples')), 'slash menu inserts a working checklist');
await a.click('ul[data-type="taskList"] input[type="checkbox"]');
await a.waitForTimeout(500);
recs = await bodies(a);
ok(recs.some((r) => r.data.body.includes('- [x] Buy apples')), 'checklist box can be ticked in the editor');

// Emoji
await a.keyboard.press('End');
await a.keyboard.type(' :tada');
await a.waitForSelector('.popup-menu .menu-item');
await a.keyboard.press('Enter');
await a.waitForTimeout(400);
recs = await bodies(a);
ok(recs.some((r) => r.data.body.includes('🎉')), 'emoji picker on ":" inserts an emoji');

// Folders
await a.click('text=New folder');
await a.fill('.dialog input', 'Work');
await a.click('.dialog button[type=submit]');
await a.waitForTimeout(400);
ok(await a.locator('.nav-row:has-text("Work")').count() === 1, 'folder created');
await typeNew(a, ['# Project plan', 'Ship the milkshake feature #work', '', 'Phase two notes']);
ok(await a.locator('.list-head:has-text("Work")').count() === 1, 'new page goes into the open folder');
await a.click('.nav-row:has-text("All pages")');
await a.waitForTimeout(200);
ok((await a.locator('.page-row').count()) === 2, 'All pages lists both pages');
await a.screenshot({ path: `${SHOTS}/01-editor-folders.png` });

// Page menu: move Groceries into a new subfolder via the menu
await a.locator('.page-row:has-text("Groceries") .row-more').click();
await a.click('.dd-item:has-text("Move to")');
await a.click('.dd-item:has-text("New folder")');
await a.fill('.dialog input', 'Home');
await a.click('.dialog button[type=submit]');
await a.waitForTimeout(400);
await a.click('.nav-row:has-text("Home")');
await a.waitForTimeout(200);
ok((await a.locator('.page-row').allTextContents()).some((t) => t.includes('Groceries')), 'page moved to a folder from the page menu');
await a.click('.nav-row:has-text("All pages")');

// Search
await a.keyboard.press(`${mod}+K`);
await a.fill('.search-box input', 'milkshake');
await a.waitForTimeout(200);
ok((await a.locator('.result-title').first().textContent()) === 'Project plan', 'search finds text inside pages');
ok((await a.locator('.result-snippet mark').count()) > 0, 'search highlights the match');
await a.screenshot({ path: `${SHOTS}/02-search.png` });
await a.keyboard.press('Enter');
await a.waitForTimeout(300);
ok((await a.locator('.title-btn').textContent()).includes('Project plan'), 'Enter opens the search result');

// Tag view and smart folder
await a.click('.tag:has-text("#work")');
await a.waitForTimeout(200);
ok((await a.locator('.page-row').count()) === 1, 'tag view filters pages');
await a.click('text=New smart folder');
await a.fill('.dialog input >> nth=0', 'Home stuff');
await a.fill('.dialog input >> nth=1', '#home');
await a.click('.dialog button[type=submit]');
await a.waitForTimeout(300);
ok((await a.locator('.page-row').allTextContents()).join().includes('Groceries'), 'smart folder shows matching pages');
await a.click('.nav-row:has-text("All pages")');

// Settings menu: dark theme, markdown mode, counter, preview
await a.click('.settings-btn');
await a.click('.dd-item:has-text("Theme")');
await a.click('.dd-item:has-text("Dark")');
ok((await a.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'dark theme');
await a.keyboard.press(`${mod}+Shift+Y`);
await a.waitForTimeout(200);
ok((await a.locator('.counter').textContent()).includes('words'), 'word counter shows');
await a.mouse.move(600, 300);
await a.screenshot({ path: `${SHOTS}/03-dark-counter.png` });
await a.keyboard.press(`${mod}+Shift+M`);
await a.waitForTimeout(200);
ok((await a.locator('.markdown-area').inputValue()).includes('# Project plan'), 'Markdown mode shows raw symbols');
await a.keyboard.press(`${mod}+Shift+M`);
await a.keyboard.press(`${mod}+P`);
await a.waitForTimeout(200);
ok((await a.locator('.preview h1').textContent()) === 'Project plan', 'preview renders the page');
await a.keyboard.press('Escape');
await a.click('.settings-btn');
await a.click('.dd-item:has-text("Theme")');
await a.click('.dd-item:has-text("Light")');

// Shortcuts panel rows run their action
await a.keyboard.press(`${mod}+Shift+K`);
await a.waitForSelector('.side-panel h2:has-text("Shortcuts")');
await a.screenshot({ path: `${SHOTS}/04-shortcuts.png` });
await a.click('.shortcut-row:has-text("Focus mode")');
ok(await a.locator('.app.focus').count() === 1, 'clicking a shortcut row runs it (focus mode)');
await a.keyboard.press(`${mod}+.`);
await a.keyboard.press(`${mod}+Shift+K`);

// History
await a.click('.ProseMirror');
await a.keyboard.press(`${mod}+End`);
await a.keyboard.type(' more words added here');
await a.waitForTimeout(500);
await a.keyboard.press(`${mod}+Shift+H`);
await a.waitForSelector('.side-panel h2:has-text("History")');
await a.waitForTimeout(400);
ok((await a.locator('.version').count()) >= 2, 'version history lists versions');
await a.mouse.move(600, 300);
await a.screenshot({ path: `${SHOTS}/05-history.png` });
await a.keyboard.press(`${mod}+Shift+H`);

// Delete & restore
await a.locator('.page-row:has-text("Groceries") .row-more').click();
await a.click('.dd-item:has-text("Delete")');
await a.waitForTimeout(300);
await a.click('.nav-row:has-text("Recently Deleted")');
ok((await a.locator('.page-row').allTextContents()).join().includes('Groceries'), 'deleted page is in Recently Deleted');
await a.locator('.page-row:has-text("Groceries") .row-more').click();
await a.click('.dd-item:has-text("Restore")');
await a.waitForTimeout(300);
ok((await a.locator('.page-row').count()) === 0, 'restore takes it out of Recently Deleted');
await a.click('.nav-row:has-text("All pages")');

// Lock
await typeNew(a, ['# Diary', 'Very private text']);
await a.mouse.move(700, 400);
await a.mouse.move(710, 410);
await a.locator('.title-btn').click();
await a.click('.dd-item:has-text("Lock")');
await a.fill('.dialog input >> nth=0', 'pw1234');
await a.fill('.dialog input >> nth=1', 'pw1234');
await a.click('.dialog button[type=submit]');
await a.waitForTimeout(1500);
recs = await bodies(a);
const diary = recs.find((r) => r.data.locked);
ok(diary && !diary.data.body.includes('Very private') && diary.data.body.startsWith('Diary\n'), 'locked page is stored encrypted');

// Sync: wait until A's pages reach the server
await syncNow(a);
const serverHas = await (await fetch(`${API}/api/sync/pull?cursor=0`)).json();
ok(serverHas.records.filter((r) => r.kind === 'page').length >= 3, 'device A pushed its pages to the sync server');

// ---------------- second device ----------------
const b = await device('B');
await syncNow(b);
await b.waitForTimeout(500);
const bTitles = await b.locator('.page-row .page-title').allTextContents();
ok(bTitles.some((t) => t.includes('Project plan')) && bTitles.some((t) => t.includes('Diary')), 'device B received the pages');
ok(await b.locator('.nav-row:has-text("Work")').count() === 1, 'device B received the folders');

// Unlock on B with the password
await b.click('.page-row:has-text("Diary")');
await b.fill('.unlock input', 'pw1234');
await b.click('.unlock button');
await b.waitForSelector('.ProseMirror');
ok((await b.locator('.ProseMirror').textContent()).includes('Very private text'), 'locked page unlocks on another device');

// Offline edits to different paragraphs merge
await a.click('.page-row:has-text("Project plan")');
await b.click('.page-row:has-text("Project plan")');
await a.ctx.setOffline(true);
await b.ctx.setOffline(true);
await a.locator('.ProseMirror p:has-text("Ship the milkshake")').click();
await a.keyboard.press('End');
await a.keyboard.type(' (A)');
await b.locator('.ProseMirror p:has-text("Phase two")').click();
await b.keyboard.press('End');
await b.keyboard.type(' (B)');
await a.waitForTimeout(600);
await b.waitForTimeout(600);
ok((await a.locator('.sync-status').textContent()).includes('Offline'), 'offline state shows in the sidebar');
await a.ctx.setOffline(false);
await syncNow(a);
await b.ctx.setOffline(false);
await syncNow(b);
await syncNow(a);
await a.waitForTimeout(500);
const merged = (await bodies(a)).find((r) => r.data.body?.includes('Project plan')).data.body;
ok(merged.includes('milkshake feature #work (A)') && merged.includes('Phase two notes (B)'), 'edits to different paragraphs merge automatically');
ok((await a.locator('.ProseMirror').textContent()).includes('Phase two notes (B)'), 'merged text shows in the open editor');

// Offline edits to the same paragraph: conflict, both kept, highlighted
await a.ctx.setOffline(true);
await b.ctx.setOffline(true);
await a.locator('.ProseMirror p:has-text("Phase two")').click();
await a.keyboard.press('End');
await a.keyboard.type(' edited on A');
await b.locator('.ProseMirror p:has-text("Phase two")').click();
await b.keyboard.press('End');
await b.keyboard.type(' edited on B');
await a.waitForTimeout(600);
await b.waitForTimeout(600);
await a.ctx.setOffline(false);
await syncNow(a);
await b.ctx.setOffline(false);
await syncNow(b);
await b.waitForSelector('.conflict-banner');
ok(await b.locator('.page-row.conflicted .badge.conflict').count() === 1, 'conflicted page has a badge in the sidebar');
ok((await b.locator('.sync-status').textContent()).includes('1 conflict'), 'sync status counts conflicts');
await b.mouse.move(600, 300);
await b.screenshot({ path: `${SHOTS}/06-conflict-banner.png` });
await b.click('.conflict-banner button');
await b.waitForSelector('.diff');
ok(await b.locator('.diff-line.add').count() >= 1 && (await b.locator('.diff-line.del').count()) >= 1, 'conflict view highlights changed lines');
await b.screenshot({ path: `${SHOTS}/07-conflict-view.png` });
await b.click('.dialog button:has-text("Keep both")');
await b.waitForTimeout(500);
await syncNow(b);
await syncNow(a);
const aBodies = (await bodies(a)).filter((r) => r.kind === 'page' && !r.data.deletedAt).map((r) => r.data.body);
ok(aBodies.some((x) => x.includes('edited on A')) && aBodies.some((x) => x.includes('edited on B')), 'Keep both keeps both versions on every device');
ok(await b.locator('.conflict-banner').count() === 0, 'conflict cleared after choosing');

// Phone layout
const phone = await device('Phone', { sync: true, width: 390, height: 800 });
await syncNow(phone).catch(() => {});
await phone.screenshot({ path: `${SHOTS}/08-phone-editor.png` });
await phone.click('button[aria-label="Toggle sidebar"]');
await phone.waitForTimeout(300);
await phone.screenshot({ path: `${SHOTS}/09-phone-sidebar.png` });
ok(await phone.locator('.sidebar').isVisible(), 'phone: sidebar opens as a drawer');

for (const p of [a, b, phone]) ok(p.errors.length === 0, `no page errors on ${p.label}${p.errors.length ? ': ' + p.errors.join(' | ') : ''}`);

await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
