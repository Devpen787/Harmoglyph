// New-user task run for the Laws of UX audit: gallery → try a piece / import → play/edit/switch modes →
// select/hear a region → save/reopen/export. Desktop 1440×900 and phone 390×844, same build, same score.
// Usage: HG_URL=http://localhost:3101/ HG_LONG_MIDI=/path/hg-long.mid node ux-run.mjs <outdir>
// Create the MIDI with: node --import tsx scripts/write-long-midi.ts hg-long.mid
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });
const URL = process.env.HG_URL ?? 'http://localhost:3101/';
const LONG_MIDI = process.env.HG_LONG_MIDI ?? 'hg-long.mid';
const browser = await chromium.launch({ channel: 'chrome' });
const result = {};

// Time from pointerdown/keydown to the first DOM mutation plus one painted frame.
const arm = (page) => page.evaluate(() => new Promise((ready) => {
  window.__fb = null;
  const start = performance.now();
  const mo = new MutationObserver(() => { mo.disconnect(); requestAnimationFrame(() => { window.__fb = performance.now() - start; }); });
  mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  ready();
}));
const feedback = async (page, act) => { await arm(page); await act(); await page.waitForFunction(() => window.__fb !== null, null, { timeout: 5000 }).catch(() => {}); return page.evaluate(() => window.__fb === null ? null : +window.__fb.toFixed(1)); };

const metrics = (page, minTarget) => page.evaluate((min) => {
  const els = [...document.querySelectorAll('button,a[href],input,select,textarea,[role=button],[role=slider]')].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden');
  const small = [], tinyText = [];
  for (const e of els) {
    const r = e.getBoundingClientRect();
    const name = (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40);
    if (e.tagName !== 'path' && (r.width < min || r.height < min) && !(e.type === 'range')) small.push(`${name} ${Math.round(r.width)}×${Math.round(r.height)}`);
  }
  for (const e of document.querySelectorAll('body *')) {
    if (!e.childNodes.length || ![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    if (!e.getClientRects().length) continue;
    const fs = parseFloat(getComputedStyle(e).fontSize);
    if (fs < 12) tinyText.push(`${e.textContent.trim().slice(0, 30)} ${fs}px`);
  }
  return { controls: els.length, belowMinTarget: small, textBelow12px: [...new Set(tinyText)].slice(0, 40), scrollWidth: document.documentElement.scrollWidth, innerWidth };
}, minTarget);

// Tab through the page; record whether each focused element shows a visible focus indicator.
const keyboard = async (page, n = 45) => {
  await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
  const seen = [];
  for (let i = 0; i < n; i++) {
    await page.keyboard.press('Tab');
    seen.push(await page.evaluate(() => {
      const e = document.activeElement; if (!e || e === document.body) return null;
      const s = getComputedStyle(e);
      const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow && s.boxShadow !== 'none') || (e instanceof SVGElement && s.strokeDasharray && s.strokeDasharray !== 'none');
      return { name: (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 36), ring };
    }));
  }
  const f = seen.filter(Boolean);
  return { tabbed: f.length, withoutVisibleFocus: [...new Set(f.filter((x) => !x.ring).map((x) => x.name))] };
};

async function run(name, opts, minTarget) {
  const ctx = await browser.newContext({ ...opts, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  const r = { steps: [], feedbackMs: {}, metrics: {}, keyboard: {}, imports: {}, exports: {} };
  const shot = async (step) => { await page.waitForTimeout(350); await page.screenshot({ path: `${OUT}/${name}-${String(r.steps.length).padStart(2, '0')}-${step}.png`, fullPage: false }); r.steps.push(step); };
  const t0 = Date.now();

  await page.goto(URL); await page.waitForTimeout(900);
  await shot('gallery'); r.metrics.gallery = await metrics(page, minTarget); r.keyboard.gallery = await keyboard(page);
  r.feedbackMs.openPieces = await feedback(page, () => page.getByRole('button', { name: 'Pieces' }).click());
  await shot('pieces'); r.metrics.pieces = await metrics(page, minTarget);

  // Import tolerance (Postel): a valid long MIDI, then invalid inputs; record the visible messages.
  for (const [label, file] of [['garbage.mid', { name: 'garbage.mid', mimeType: 'audio/midi', buffer: Buffer.from('not a midi file at all') }], ['empty.json', { name: 'empty.json', mimeType: 'application/json', buffer: Buffer.from('') }], ['notes.txt', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('C D E F G') }], ['wrong-ext.json (MIDI bytes)', LONG_MIDI]]) {
    const before = await page.evaluate(() => document.body.innerText);
    const ms = await feedback(page, () => page.setInputFiles('dialog input[type=file]', typeof file === 'string' ? { name: 'song.json', mimeType: 'application/json', buffer: readFileSync(file) } : file));
    await page.waitForTimeout(400);
    const msg = await page.evaluate(() => [...document.querySelectorAll('[role=alert],[aria-live],.hg-error,.hg-import-error')].map((e) => e.textContent.trim()).filter(Boolean).join(' | '));
    const inEditor = await page.locator('.hg-score').count();
    r.imports[label] = { feedbackMs: ms, message: msg.slice(0, 220), openedEditor: !!inEditor, changed: before !== await page.evaluate(() => document.body.innerText) };
    if (inEditor) { await page.getByRole('button', { name: 'Pieces' }).click(); await page.waitForTimeout(300); }
  }
  await shot('import-error');
  const ms = await feedback(page, () => page.setInputFiles('dialog input[type=file]', LONG_MIDI));
  await page.waitForSelector('.hg-score', { timeout: 10000 }).catch(() => {});
  r.imports['hg-long.mid'] = { feedbackMs: ms, openedEditor: !!(await page.locator('.hg-score').count()) };
  await shot('import-long');

  // Try a piece.
  await page.getByRole('button', { name: 'Pieces' }).click(); await page.waitForTimeout(300);
  r.feedbackMs.tryPiece = await feedback(page, () => page.getByRole('button', { name: 'Make a copy of Leap Dialogue' }).click());
  await page.waitForSelector('.hg-score');
  r.editorTitleVisibleOnOpen = await page.evaluate(() => { const h = document.querySelector('.hg-caption h1, h1'); const b = h?.getBoundingClientRect(); return b ? b.top >= 0 : null; });
  await shot('editor'); r.metrics.editor = await metrics(page, minTarget); r.keyboard.editor = await keyboard(page, 70);

  // Play.
  const play = page.getByRole('button', { name: /Play with sound|Play/ }).first();
  r.feedbackMs.play = await feedback(page, () => play.click());
  await page.waitForTimeout(1500); await shot('playing');
  await page.getByRole('button', { name: /Pause|Stop/ }).first().click().catch(() => {});

  // Edit: add a note, then change the selected note's pitch.
  r.feedbackMs.addNote = await feedback(page, () => page.getByRole('button', { name: 'Add note', exact: true }).click());
  await shot('edited');

  // Switch modes.
  for (const fam of ['Graphical Calculus', 'Curves', 'Dynamics', 'Structures', 'Filament']) r.feedbackMs[`mode:${fam}`] = await feedback(page, () => page.getByRole('button', { name: fam, exact: true }).click());
  await page.getByRole('button', { name: 'Graphical Calculus', exact: true }).click();
  r.feedbackMs.variant = await feedback(page, () => page.selectOption('[aria-label="Math variant"]', 'wheel'));
  await shot('mode-calculus-wheel');

  // Select and hear a region by clicking the artwork.
  const art = page.locator('svg.hg-artwork[data-wheel-mode]');
  await art.scrollIntoViewIfNeeded();
  const box = await art.boundingBox();
  r.feedbackMs.missClick = await feedback(page, () => page.mouse.click(box.x + 6, box.y + 6));
  r.missHint = await page.evaluate(() => [...document.querySelectorAll('[role=status]')].map((e) => e.textContent.trim()).filter(Boolean).join(' | ').slice(0, 160));
  // Click the brightest painted cell (the hottest field mark), found from the rendered SVG.
  const hot = await page.evaluate(() => { const svg = document.querySelector('svg.hg-artwork[data-wheel-mode]'); let best = null, lum = -1; for (const r of svg.querySelectorAll('rect[fill]')) { const f = r.getAttribute('fill'); if (!/^#[0-9a-f]{6}$/i.test(f)) continue; const v = parseInt(f.slice(1, 3), 16) + parseInt(f.slice(3, 5), 16) + parseInt(f.slice(5, 7), 16); if (v > lum) { lum = v; best = r.getBoundingClientRect(); } } return best && { x: best.x + best.width / 2, y: best.y + best.height / 2 }; });
  r.feedbackMs.selectRegion = await feedback(page, () => page.mouse.click(hot.x, hot.y));
  // Keyboard-only selection: focus the art, press ArrowRight, read the passage heading and focus ring.
  await art.focus();
  r.keyboardArt = await page.evaluate(() => { const e = document.activeElement; return { focusVisible: e.matches(':focus-visible'), outline: getComputedStyle(e).outlineStyle }; });
  r.feedbackMs.keyboardSelect = await feedback(page, () => page.keyboard.press('ArrowRight'));
  r.keyboardArt.passage = await page.evaluate(() => document.querySelector('.hg-passage')?.textContent.trim().slice(0, 60) ?? null);
  await page.mouse.click(hot.x, hot.y);
  await shot('region-selected');
  r.passage = await page.evaluate(() => document.querySelector('.hg-passage, [class*=passage]')?.textContent.trim().slice(0, 200) ?? null);
  const insp = page.locator('details', { has: page.locator('summary', { hasText: 'Find the music in the artwork' }) });
  r.inspectorOpenAfterArtClick = (await insp.count()) ? await insp.evaluate((d) => d.open) : null;
  const hear = page.getByRole('button', { name: /Play passage|Hear|Play this/ }).first();
  r.feedbackMs.hearRegion = (await hear.count()) ? await feedback(page, () => hear.click()) : null;

  // Save, reopen, export. Record whether the save/export disclosure had to be opened by hand.
  const keep = page.locator('details', { has: page.locator('summary', { hasText: 'Keep or export this artwork' }) });
  r.exportPanelInitiallyOpen = (await keep.count()) ? await keep.evaluate((d) => d.open) : null;
  if (r.exportPanelInitiallyOpen === false) await keep.locator('summary').click();
  r.svgExportDisabledMidPiece = await page.getByRole('button', { name: 'Export SVG' }).isDisabled().catch(() => null);
  if (r.svgExportDisabledMidPiece) { await page.evaluate(() => { const sc = document.querySelector('input[aria-label="Song position"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(sc, sc.max); sc.dispatchEvent(new Event('input', { bubbles: true })); }); await page.waitForTimeout(300); }
  r.feedbackMs.save = await feedback(page, () => page.getByRole('button', { name: 'Save editable original' }).click());
  await shot('saved');
  r.saveMessage = await page.evaluate(() => [...document.querySelectorAll('[role=status],[aria-live]')].map((e) => e.textContent.trim()).filter(Boolean).join(' | ').slice(0, 200));
  for (const [label, btn] of [['svg', 'Export SVG'], ['png', 'Export print PNG'], ['glb', 'Export 3D GLB']]) {
    const t = Date.now();
    const fb = await arm(page).then(async () => { const dl = page.waitForEvent('download', { timeout: 20000 }).catch(() => null); await page.getByRole('button', { name: btn }).click(); const d = await dl; return { downloadMs: Date.now() - t, file: d ? d.suggestedFilename() : null }; });
    fb.firstFeedbackMs = await page.evaluate(() => window.__fb === null ? null : +window.__fb.toFixed(1));
    r.exports[label] = fb;
  }
  await page.getByRole('button', { name: 'Pieces' }).click(); await page.waitForTimeout(400);
  await shot('pieces-after-save');
  r.reopenCandidates = await page.evaluate(() => [...document.querySelectorAll('dialog button')].map((b) => (b.getAttribute('aria-label') || b.textContent).trim()).filter((t) => /Leap|Original|Draft|Open/i.test(t)).slice(0, 10));
  r.taskSeconds = (Date.now() - t0) / 1000;
  r.errors = errors;
  result[name] = r;
  await ctx.close();
}

await run('desktop', { viewport: { width: 1440, height: 900 } }, 24);
await run('phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 44);

// Reduced motion: does anything animate while idle on gallery and in the editor's 3D?
const rm = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
const p = await rm.newPage(); await p.goto(URL); await p.waitForTimeout(800);
result.reducedMotion = await p.evaluate(() => ({ animations: document.getAnimations().filter((a) => a.playState === 'running').map((a) => a.animationName || a.constructor.name).slice(0, 20) }));
await rm.close();

writeFileSync(`${OUT}/ux-run.json`, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 1));
await browser.close();
