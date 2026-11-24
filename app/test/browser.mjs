// Browser test. It drives Google Chrome through the whole app with the local test accounts.
// It needs a fresh copy of the app (new chain, new database), for example:
//   PORT=3100 ANVIL_PORT=8555 ./dev.sh        (in another terminal)
//   npm run test:browser
// Env: BASE_URL (default http://127.0.0.1:3100), CHROME_PATH, SHOTS_DIR (default: a new temporary folder).
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';
import sharp from 'sharp';
import { createWalletClient, http, parseAbi } from 'viem';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3100';
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SHOTS = process.env.SHOTS_DIR || mkdtempSync(join(tmpdir(), 'kyoka-shots-'));
const FILES = mkdtempSync(join(tmpdir(), 'kyoka-images-'));
mkdirSync(SHOTS, { recursive: true });
console.log(`screenshots: ${SHOTS}`);

// ---------------------------------------------------------------- test images
// Each image has its own color, so each has its own hash.
async function image(name, { w, h, color, format }) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <rect width="100%" height="100%" fill="${color}"/>
    <circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) / 3}" fill="#FFFFFF"/>
    <circle cx="${w / 2 - w / 10}" cy="${h / 2 - h / 14}" r="${Math.min(w, h) / 24}" fill="#1E2A78"/>
    <circle cx="${w / 2 + w / 10}" cy="${h / 2 - h / 14}" r="${Math.min(w, h) / 24}" fill="#1E2A78"/></svg>`;
  const path = join(FILES, name);
  await sharp(Buffer.from(svg))[format]().toFile(path);
  return path;
}
const IMG = {
  fan: await image('fan.png', { w: 900, h: 900, color: '#F6B8C4', format: 'png' }),
  wall: await image('wall.png', { w: 1200, h: 800, color: '#9FD3C7', format: 'png' }),
  sticker: await image('sticker.webp', { w: 700, h: 700, color: '#FFE14A', format: 'webp' }),
  icon: await image('icon.jpg', { w: 512, h: 512, color: '#8FA5E8', format: 'jpeg' }),
  small: await image('small.png', { w: 100, h: 100, color: '#CCCCCC', format: 'png' }),
};
writeFileSync(join(FILES, 'not-allowed.gif'), 'GIF89a');

// ---------------------------------------------------------------- the browser
// Responses with these statuses are expected. Anything else with a status of 400 or more fails the run.
const EXPECTED = [
  { status: 400, method: 'POST', path: '/api/works', why: 'the title has a blocked word, on purpose (title_blocked)' },
];
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', defaultViewport: { width: 1280, height: 900 } });
const context = browser.defaultBrowserContext();
await context.overridePermissions(BASE, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
const problems = [];
const seenExpected = new Set();

function watch(page) {
  const own = (url) => url.startsWith(BASE);
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const url = m.location()?.url ?? '';
    // A refused request also writes a console error. The response check below judges it. The fonts come from Google.
    if (/Failed to load resource/.test(m.text()) && (own(url) || !url.startsWith('http://127.0.0.1'))) return;
    problems.push(`console error: ${m.text()}`);
  });
  page.on('response', (r) => {
    if (r.status() < 400 || !own(r.url())) return;
    const path = new URL(r.url()).pathname;
    const hit = EXPECTED.find((e) => e.status === r.status() && e.method === r.request().method() && e.path === path);
    if (hit) seenExpected.add(hit.why);
    else problems.push(`unexpected ${r.status()} ${r.request().method()} ${path}`);
  });
}

const page = await browser.newPage();
await (await page.createCDPSession()).send('Emulation.setFocusEmulationEnabled', { enabled: true }); // the clipboard works only for a focused page
watch(page);

const results = [];
let shotNo = 0;
const shot = (name) => page.screenshot({ path: join(SHOTS, `${String(++shotNo).padStart(2, '0')}-${name}.png`), fullPage: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = (fn, arg, ms = 20000) => page.waitForFunction(fn, { timeout: ms }, arg);
const waitText = (text, ms) => waitFor((t) => document.body.innerText.includes(t), text, ms);
const body = () => page.evaluate(() => document.body.innerText);
const has = async (text) => (await body()).includes(text);
const find = (text, sel = 'button, a') => page.evaluateHandle((t, s) =>
  [...document.querySelectorAll(s)].find((e) => e.textContent.trim() === t && !e.disabled) ?? null, text, sel);
// A DOM click. A mouse click right after a full-page screenshot can miss.
const click = async (text, sel = 'button, a') => {
  await waitFor(([t, s]) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim() === t && !e.disabled), [text, sel]);
  await (await find(text, sel)).asElement().evaluate((e) => e.click());
};
const domClick = (sel) => page.$eval(sel, (e) => e.click());
const go = async (hash) => { await page.goto(`${BASE}/#/${hash}`); await sleep(500); };
const pickDev = async (label) => {
  await waitFor((t) => [...document.querySelectorAll('button.wallet span:first-child')].some((e) => e.textContent.trim() === t), label);
  await page.evaluate((t) => [...document.querySelectorAll('button.wallet')].find((b) => b.querySelector('span')?.textContent.trim() === t).click(), label);
};
const signIn = async (label) => {
  await click('はじめる');
  await pickDev(label);
  await page.waitForSelector('.account-btn', { timeout: 20000 });
  await sleep(600);
};
const once = new Set(); // screenshots that the run takes one time only
const shotOnce = async (name) => { if (!once.has(name)) { once.add(name); await sleep(300); await shot(name); } };
const signOut = async () => {
  await domClick('.account-btn');
  await shotOnce('account-menu');
  await click('ログアウト');
  await waitFor(() => !document.querySelector('.account-btn'));
};
const lang = async (l) => { await domClick(`.lang button[lang="${l}"]`); await sleep(300); };
const api = (path) => fetch(BASE + path).then((r) => r.json());
const workId = async (title) => (await api('/api/works')).find((w) => w.title === title)?.id;
const sideScroll = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const nowFocus = () => page.evaluate(() => `${document.activeElement?.tagName}.${document.activeElement?.className}#${document.activeElement?.id}`);

const step = async (name, fn) => {
  try { await fn(); results.push(['ok', name]); console.log(`ok   ${name}`); } catch (e) {
    results.push(['FAIL', name, e.message]);
    console.log(`FAIL ${name}\n       ${e.message.split('\n').slice(0, 4).join('\n       ').slice(0, 500)}`);
    await shot(`FAIL-${name.replace(/\W+/g, '-').slice(0, 40)}`).catch(() => {});
  }
};

// Fills the submit form. It does not click the submit button.
const fillSubmit = async ({ file, title, category, price }) => {
  await page.waitForSelector('#file');
  await (await page.$('#file')).uploadFile(file);
  await page.waitForFunction(() => document.querySelector('.drop img'), { timeout: 5000 });
  await shotOnce('submit-with-file');
  await page.$eval('#title', (e) => { e.value = ''; });
  await page.type('#title', title);
  await page.select('#category', category);
  await page.$eval('#price', (e) => e.select());
  await page.type('#price', price);
  if (!(await page.$eval('form.submit label.check input', (e) => e.checked))) await domClick('form.submit label.check input');
};
// Submits and waits until the new work is in the list of "my works".
const submitWork = async (w, fill = true) => {
  const before = await page.$$eval('.mywork', (l) => l.length);
  if (fill) await fillSubmit(w);
  await click('作品を出す', 'form.submit button');
  await waitFor((n) => document.querySelectorAll('.mywork').length > n, before, 30000);
};

// ================================================================ steps
let ids = {};
const TITLES = { fan: 'もりうさ ファンアート', wall: 'もりうさ 壁紙', sticker: 'もりうさ ステッカー', icon: 'もりうさ アイコン' };

await step('shop: empty state, title, skip link is the first Tab stop', async () => {
  await page.goto(`${BASE}/`);
  await page.waitForSelector('.topbar');
  await sleep(800);
  await shot('shop-empty');
  assert.ok(!(await page.$('a[href^="#/work/"]')), 'the shop is not empty: use a fresh chain');
  assert.equal(await page.title(), 'Kyoka | 公式ファンアートの市場');
  await page.keyboard.press('Tab');
  assert.ok(await page.evaluate(() => document.activeElement.classList.contains('skip')));
  await shot('skip-link-focused');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'main');
  assert.ok(!(await page.$('.chips')), 'no filter bar when the shop has no work');
});

await step('studio, signed out: what will happen, with the real percentages', async () => {
  await go('create');
  await page.waitForSelector('.flow');
  const lines = await page.$$eval('.flow li', (l) => l.map((x) => x.textContent));
  assert.equal(lines.length, 4);
  assert.match(lines[3], /70%.*20%.*10%/);
  assert.equal(await page.title(), 'つくる | Kyoka');
  await shot('studio-signed-out');
});

await step('dialog: focus moves in, Tab stays inside, Escape closes, focus returns to the opener', async () => {
  await page.$eval('.topbar-right > .btn', (e) => e.focus());
  const opener = await nowFocus();
  await page.keyboard.press('Enter');
  await page.waitForSelector('.dialog');
  await waitFor(() => document.querySelector('.dialog').contains(document.activeElement), null, 2000).catch(() => { throw new Error('focus did not move into the dialog'); });
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    assert.ok(await page.evaluate(() => document.querySelector('.dialog').contains(document.activeElement)), `Tab ${i} left the dialog`);
  }
  await page.keyboard.down('Shift');
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    assert.ok(await page.evaluate(() => document.querySelector('.dialog').contains(document.activeElement)), `Shift+Tab ${i} left the dialog`);
  }
  await page.keyboard.up('Shift');
  await shot('connect-dialog');
  await page.keyboard.press('Escape');
  await sleep(200);
  assert.ok(!(await page.$('.dialog')), 'Escape did not close the dialog');
  assert.equal(await nowFocus(), opener, 'focus did not return to the opener');
});

await step('Creator A signs in; the session survives a reload', async () => {
  await signIn('クリエイター A');
  await page.reload();
  await page.waitForSelector('.account-btn', { timeout: 10000 });
});

await step('studio: profile, membership, license; the explanation stays until the end', async () => {
  await go('create');
  await page.waitForSelector('#display-name');
  assert.ok(await page.$('.flow'), 'the explanation is missing for a first-time user');
  await shot('studio-step1');
  await page.type('#display-name', 'うさぎ絵師');
  await domClick('label.check input');
  await click('プロフィールを保存');
  await click('会員証をもらう');
  await click('同意して許可をもらう');
  await page.waitForSelector('#file', { timeout: 30000 });
  assert.ok(!(await page.$('.flow')), 'the explanation still shows after the steps are done');
  await shot('studio-step4');
});

await step('submit form: rules first; the browser reports a small image, a wrong type', async () => {
  const rules = await page.$eval('#file-rules', (e) => e.textContent);
  assert.match(rules, /PNG、JPEG、WebP.*256.*8192.*10 MB/);
  await (await page.$('#file')).uploadFile(IMG.small);
  await waitText('100×100 px');
  await shot('submit-small-image');
  await (await page.$('#file')).uploadFile(join(FILES, 'not-allowed.gif'));
  await waitText('PNG、JPEG、WebP の画像だけ');
  assert.ok(await page.$eval('form.submit button[type=submit]', (b) => b.disabled), 'the submit button is on');
});

await step('submit form: a refusal by the server keeps what the user typed', async () => {
  await fillSubmit({ file: IMG.fan, title: 'nsfw pack', category: 'fan_art', price: '5' });
  await click('作品を出す', 'form.submit button');
  await waitText('タイトルに使えない言葉');
  const kept = await page.evaluate(() => ({
    title: document.querySelector('#title').value, price: document.querySelector('#price').value,
    files: document.querySelector('#file').files.length, human: document.querySelector('form.submit label.check input').checked,
    category: document.querySelector('#category').value,
  }));
  assert.deepEqual(kept, { title: 'nsfw pack', price: '5', files: 1, human: true, category: 'fan_art' });
});

await step('submit four works; the icon is approved by itself', async () => {
  await page.$eval('#title', (e) => { e.focus(); e.select(); });
  await page.keyboard.type(TITLES.fan);
  await submitWork(null, false);
  await submitWork({ file: IMG.wall, title: TITLES.wall, category: 'wallpaper', price: '8' });
  await submitWork({ file: IMG.sticker, title: TITLES.sticker, category: 'sticker', price: '3' });
  await submitWork({ file: IMG.icon, title: TITLES.icon, category: 'icon', price: '1' });
  await waitFor(() => document.querySelectorAll('.mywork').length === 4);
});

await step('studio: the approved work has a notice, a badge, the first place, and a date', async () => {
  await page.waitForSelector('.todo');
  assert.match(await page.$eval('.todo', (e) => e.textContent), /^1 件の作品が許可されました。公開してください。/);
  const badge = await page.$eval('.nav a[href="#/create"] .count', (e) => e.textContent);
  assert.equal(badge, '1');
  const titles = await page.$$eval('.mywork strong', (l) => l.map((x) => x.textContent));
  assert.equal(titles[0], TITLES.icon, `approved work is not first: ${titles}`);
  assert.match(await page.$eval('.mywork', (e) => e.textContent), /提出日: \d{4}\/\d{1,2}\/\d{1,2}/);
  await shot('studio-approved-notice');
  const first = await page.$eval('.mywork', (e) => e.id);
  await click('その作品へ移動');
  assert.equal(await page.evaluate(() => document.activeElement.id), first);
});

await step('creator publishes the icon; the notice and the badge go away', async () => {
  await click('公開する');
  await page.waitForSelector('.badge-published', { timeout: 30000 });
  await waitFor(() => !document.querySelector('.todo') && !document.querySelector('.nav a[href="#/create"] .count'));
  ids = { icon: await workId(TITLES.icon) };
  assert.ok(ids.icon);
});

await step('a creator has no review page', async () => {
  assert.ok(!(await page.$('.nav a[href="#/review"]')));
  await go('review');
  assert.ok(!(await page.$('.desk')));
  await shot('review-not-for-you');
});

await step('IP owner: badge with the number of pending works; the desk shows the original', async () => {
  await signOut();
  await signIn('IP オーナー (Moriusa)');
  assert.equal(await page.$eval('.nav a[href="#/review"] .count', (e) => e.textContent), '3');
  await go('review');
  await page.waitForSelector('.desk');
  assert.equal(await page.title(), '審査 | Kyoka');
  assert.ok(await has('残り 3 件'));
  await waitFor(() => document.querySelector('.desk-img img')?.complete);
  const img = await page.$eval('.desk-img img', (i) => ({ src: i.src, w: i.naturalWidth }));
  assert.match(img.src, /\/original$/);
  assert.equal(img.w, 900, 'the desk shows the small preview, not the original');
  await shot('review-desk');
});

await step('English and 360 px: no side scroll on shop, work, studio, review, my page', async () => {
  await lang('en');
  await page.setViewport({ width: 360, height: 780 });
  const wide = [];
  for (const [name, hash] of [['shop', ''], ['work', `work/${ids.icon}`], ['studio', 'create'], ['review', 'review'], ['me', 'me']]) {
    await go(hash);
    await sleep(700);
    if (await sideScroll()) wide.push(name);
    await shot(`mobile-${name}-en`);
  }
  await page.setViewport({ width: 1280, height: 900 });
  await lang('ja');
  assert.deepEqual(wide, [], `these pages scroll sideways: ${wide}`);
});

await step('reject: four presets fill the field, which stays editable; the counter and the next work are right', async () => {
  await go('review');
  await page.waitForSelector('.desk');
  // Record every title that the desk shows. A work that comes back after its judgment is a flash.
  await page.evaluate(() => {
    window.__titles = [];
    new MutationObserver(() => {
      const t = document.querySelector('.desk-info h2')?.textContent;
      if (t && window.__titles.at(-1) !== t) window.__titles.push(t);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await click('許可', 'button');
  await waitText('許可しました', 20000);
  await shot('review-stamped');
  await waitFor((t) => document.querySelector('.desk-info h2')?.textContent === t, TITLES.wall, 10000);
  assert.ok(await has('残り 2 件'), 'the counter is wrong after an approval');
  await waitFor(() => document.querySelector('.nav a[href="#/review"] .count')?.textContent === '2', null, 5000);
  await click('差し戻し', 'button');
  assert.equal((await page.$$('.presets button')).length, 4);
  await shot('review-presets');
  await domClick('.presets button');
  const preset = await page.$eval('#reason', (e) => e.value);
  assert.equal(preset, 'Moriusa の作品ではありません。');
  await page.type('#reason', ' 別の作品に見えます。');
  await click('差し戻す');
  await waitFor((t) => document.querySelector('.desk-info h2')?.textContent === t, TITLES.sticker, 10000);
  assert.ok(await has('残り 1 件'));
  assert.deepEqual(await page.evaluate(() => window.__titles), [TITLES.fan, TITLES.wall, TITLES.sticker], 'a judged work came back');
  await click('許可', 'button');
  await waitText('許可しました', 20000);
  await waitFor(() => !document.querySelector('.desk'), null, 10000);
  assert.ok(await has('審査待ちの作品はありません'));
  await waitFor(() => !document.querySelector('.nav a[href="#/review"] .count'), null, 5000); // no badge at 0
  await shot('review-empty');
});

await step('creator: two approved works wait; the reject reason shows; publish both', async () => {
  await signOut();
  await signIn('クリエイター A');
  await go('create');
  await page.waitForSelector('.todo');
  assert.match(await page.$eval('.todo', (e) => e.textContent), /^2 件の作品が許可されました/);
  assert.equal(await page.$eval('.nav a[href="#/create"] .count', (e) => e.textContent), '2');
  const order = await page.$$eval('.mywork .badge', (l) => l.map((x) => x.textContent));
  assert.deepEqual(order, ['許可済み', '許可済み', '販売中', '差し戻し']);
  assert.ok(await has('理由: Moriusa の作品ではありません。 別の作品に見えます。'));
  await shot('studio-with-approved');
  await click('公開する');
  await waitFor(() => document.querySelectorAll('.badge-published').length === 2, null, 30000);
  await click('公開する');
  await waitFor(() => document.querySelectorAll('.badge-published').length === 3, null, 30000);
  ids = { ...ids, fan: await workId(TITLES.fan), sticker: await workId(TITLES.sticker) };
  assert.ok(ids.fan && ids.sticker);
});

await step('copy button: the text changes, a live region says it, and it goes back', async () => {
  await go(`work/${ids.fan}`);
  await page.waitForSelector('.addr .copy');
  await page.$eval('.addr .copy', (e) => e.focus());
  await page.keyboard.press('Enter');
  await waitFor(() => document.querySelector('.addr .copy').textContent === 'コピーしました', null, 2000);
  assert.equal(await page.$eval('.addr > .sr', (e) => `${e.getAttribute('aria-live')}:${e.textContent}`), 'polite:コピーしました');
  assert.ok((await page.evaluate(() => navigator.clipboard.readText())).startsWith('0x'));
  await sleep(1800);
  assert.equal(await page.$eval('.addr .copy', (e) => e.textContent), 'コピー');
  assert.equal(await page.$eval('.addr > .sr', (e) => e.textContent), '');
});

await step('buyer: the age form is on the work page; no trip to the studio', async () => {
  await signOut();
  await signIn('購入者');
  await go(`work/${ids.fan}`);
  await page.waitForSelector('form.age');
  assert.ok(!(await find('5.00 USDSC で買う')).asElement(), 'a buy button shows before the age declaration');
  assert.ok(await page.$eval('form.age button[type=submit]', (b) => b.disabled), 'the save button is on without the checkbox');
  await shot('work-age-form');
  await domClick('form.age label.check input');
  await click('保存して続ける');
  await page.waitForSelector('.slip-action .note-err', { timeout: 15000 }); // the shortfall note: the balance is 0
  assert.equal(await page.evaluate(() => location.hash), `#/work/${ids.fan}`);
  const me = await page.evaluate(() => fetch('/api/me').then((r) => r.json()));
  assert.match(me.profile.displayName, /^0x[0-9a-fA-F]{4}…[0-9a-fA-F]{4}$/);
});

await step('buyer with too little balance: the shortfall and the test USDSC action, no buy button', async () => {
  assert.ok(await has('残高が足りません。あと 5.00 USDSC 必要です。'));
  assert.ok(!(await find('5.00 USDSC で買う')).asElement());
  await shot('work-shortfall');
  await click('テスト用 USDSC を受け取る', '.slip-action button');
  await page.waitForSelector('.steps', { timeout: 20000 });
});

await step('work page before buying: two named steps and the price on the button', async () => {
  const steps = await page.$$eval('.steps li', (l) => l.map((x) => x.textContent));
  assert.equal(steps.length, 2);
  assert.match(steps[0], /支払いを許可する/);
  assert.match(steps[1], /支払う/);
  assert.ok((await find('5.00 USDSC で買う')).asElement());
  const preview = await page.$eval('.work-img img', (i) => i.src);
  assert.match(preview, /\/preview$/, 'the buyer sees the original before paying');
  await shot('work-before-buy');
});

await step('buy: the current step is marked; the page then shows the original', async () => {
  await page.evaluate(() => {
    window.__marked = [];
    new MutationObserver(() => {
      const e = document.querySelector('.steps li[aria-current="step"]');
      if (e && !window.__marked.includes(e.textContent)) window.__marked.push(e.textContent);
    }).observe(document.body, { subtree: true, attributes: true, childList: true });
  });
  await click('5.00 USDSC で買う');
  await waitText('買いました', 40000);
  const marked = await page.evaluate(() => window.__marked);
  assert.ok(marked.some((m) => m.includes('支払いを許可する')) && marked.some((m) => m.includes('支払う')), `marked steps: ${marked}`);
  await waitFor(() => document.querySelector('.work-img img')?.src.endsWith('/original') && document.querySelector('.work-img img').complete, null, 10000);
  assert.equal(await page.$eval('.work-img img', (i) => i.naturalWidth), 900);
  assert.match(await page.$eval('.slip', (e) => e.textContent), /公開日: \d{4}\/\d{1,2}\/\d{1,2}/);
  await sleep(500);
  await shot('work-bought');
  const st = await page.evaluate(async () => (await fetch(document.querySelector('a[download]').href)).status);
  assert.equal(st, 200);
});

await step('an allowance that is already enough hides step 1', async () => {
  const cfg = await api('/api/config');
  const buyer = '0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc';
  const wallet = createWalletClient({ account: buyer, transport: http(cfg.rpcUrl) });
  const hash = await wallet.writeContract({
    address: cfg.payToken.address, abi: parseAbi(['function approve(address spender, uint256 value) returns (bool)']),
    functionName: 'approve', args: [cfg.market, 3_000_000n], chain: null,
  });
  assert.match(hash, /^0x[0-9a-f]{64}$/); // anvil mines at once
  await page.goto(`${BASE}/#/work/${ids.sticker}`);
  await page.reload();
  await page.waitForSelector('.steps', { timeout: 15000 });
  assert.equal((await page.$$('.steps li')).length, 1);
  assert.match(await page.$eval('.steps li', (e) => e.textContent), /支払う/);
  assert.ok((await find('3.00 USDSC で買う')).asElement());
});

await step('shop: owned label, category filter with counts, URL, reload, back and forward', async () => {
  await go('');
  await page.waitForSelector('.chips');
  const chips = await page.$$eval('.chips button', (l) => l.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
  assert.deepEqual(chips, ['すべて 3', 'ファンアート 1', 'ステッカー 1', '壁紙 0', 'アイコン 1']);
  const owned = await page.$$eval('.tile-wrap', (l) => l.filter((t) => t.querySelector('.owned')).map((t) => t.querySelector('.tile-title').textContent));
  assert.deepEqual(owned, [TITLES.fan]);
  await click('ステッカー 1', '.chips button');
  await waitFor(() => document.querySelectorAll('.tile-wrap').length === 1);
  assert.equal(await page.evaluate(() => location.hash), '#/?cat=sticker');
  assert.equal(await page.$eval('.chips button[aria-pressed="true"]', (e) => e.textContent.trim()), 'ステッカー 1');
  await shot('shop-filter');
  await page.reload();
  await waitFor(() => document.querySelectorAll('.tile-wrap').length === 1, null, 10000);
  await click('壁紙 0', '.chips button');
  await waitText('「壁紙」の作品は、まだありません。');
  assert.ok(!(await has('まだ作品がありません。最初')), 'the empty filter shows the empty text of the whole shop');
  await shot('shop-filter-empty');
  await page.goBack();
  await waitFor(() => document.querySelectorAll('.tile-wrap').length === 1);
  assert.equal(await page.evaluate(() => location.hash), '#/?cat=sticker');
  await page.goBack();
  await waitFor(() => document.querySelectorAll('.tile-wrap').length === 3);
  await page.goForward();
  await waitFor(() => document.querySelectorAll('.tile-wrap').length === 1);
  await click('すべて 3', '.chips button');
  await waitFor(() => document.querySelectorAll('.tile-wrap').length === 3);
});

await step('route change: the title, the scroll, and the focus on the h1', async () => {
  await page.setViewport({ width: 1280, height: 400 });
  await go(`work/${ids.fan}`);
  await page.waitForSelector('.chain');
  await page.evaluate(() => window.scrollTo(0, 300));
  assert.ok(await page.evaluate(() => window.scrollY > 100), 'the page does not scroll: the check is void');
  assert.equal(await page.title(), `${TITLES.fan} | Kyoka`);
  await click('マイページ', '.nav a');
  await waitFor(() => document.querySelector('h1')?.textContent === 'マイページ');
  assert.equal(await page.title(), 'マイページ | Kyoka');
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'H1');
  await click('ショップ', '.nav a');
  await waitFor(() => document.querySelector('h1')?.textContent === 'ショップ');
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'H1');
  await lang('en');
  assert.equal(await page.title(), 'Kyoka | Official fan works');
  await click('Create', '.nav a');
  await waitFor(() => document.querySelector('h1')?.textContent === 'Create');
  assert.equal(await page.title(), 'Create | Kyoka');
  await lang('ja');
  await page.setViewport({ width: 1280, height: 900 });
});

await step('my page: library with the bought work', async () => {
  await go('me');
  await waitText(TITLES.fan);
  await shot('me-library');
});

await step('creator: earnings and ledger rows carry a date', async () => {
  await signOut();
  await signIn('クリエイター A');
  await go('me');
  await click('売上', '.tabs button');
  await waitFor(() => document.querySelector('.row-sale'));
  assert.match(await page.$eval('.row-sale', (e) => e.textContent), /\d{4}\/\d{1,2}\/\d{1,2}/);
  await shot('me-earnings');
  await click('全体の記録', '.tabs button');
  await waitFor(() => document.querySelector('tbody tr'));
  assert.equal(await page.$eval('thead th:nth-child(2)', (e) => e.textContent), '日付');
  assert.match(await page.$eval('tbody tr td', (e) => e.textContent), /\d{4}\/\d{1,2}\/\d{1,2}/);
  await shot('me-ledger');
});

await step('creator changes the price on the work page', async () => {
  await go(`work/${ids.icon}`);
  await page.waitForSelector('#new-price');
  await page.type('#new-price', '2');
  await click('価格を変える');
  await waitText('価格を変えました', 30000);
  await waitFor(() => document.querySelector('.slip-price').textContent.includes('2.00 USDSC'), null, 10000);
});

await step('creator stops selling: a confirm step first, then the work leaves the shop', async () => {
  await click('販売をやめる');
  await waitText('この操作は取り消せません');
  assert.ok(await api('/api/works').then((l) => l.some((w) => w.id === ids.icon)), 'the work left the shop before the confirm');
  await click('販売をやめる', '.confirm button');
  await waitText('販売をやめました', 30000);
  assert.ok(!(await api('/api/works').then((l) => l.some((w) => w.id === ids.icon))));
  await go('');
  await waitFor(() => document.querySelectorAll('.tile-wrap').length === 2);
});

await step('IP owner takes a work down: a confirm step first, then the work leaves the shop', async () => {
  await signOut();
  await signIn('IP オーナー (Moriusa)');
  await go(`work/${ids.sticker}`);
  await click('取り下げる');
  await waitText('この操作は取り消せません');
  await click('取り下げる', '.confirm button');
  await waitText('取り下げました', 30000);
  assert.ok(!(await api('/api/works').then((l) => l.some((w) => w.id === ids.sticker))));
});

await step('buyer with the mobile layout: work page in English', async () => {
  await signOut();
  await signIn('購入者');
  await lang('en');
  await page.setViewport({ width: 360, height: 780 });
  await go(`work/${ids.fan}`);
  await waitFor(() => document.querySelector('.slip'));
  await sleep(600);
  assert.ok(!(await sideScroll()), 'the work page scrolls sideways');
  await shot('mobile-work-bought-en');
  await page.setViewport({ width: 1280, height: 900 });
  await lang('ja');
});

// ---------------------------------------------------------------- an injected wallet (a second browser page)
const fresh = await browser.createBrowserContext();
await fresh.overridePermissions(BASE, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write']);
const wpage = await fresh.newPage();
watch(wpage);
{
  const cfg = await api('/api/config');
  await wpage.evaluateOnNewDocument((rpc) => {
    // A wallet like a browser extension: it has events, and it announces itself with EIP-6963.
    const buyer = '0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc';
    const state = { account: buyer, chain: '0x7a69', on: {} };
    const emit = (ev, arg) => (state.on[ev] ?? []).forEach((f) => f(arg));
    const provider = {
      async request({ method, params = [] }) {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [state.account];
        if (method === 'eth_chainId') return state.chain;
        if (method === 'wallet_switchEthereumChain') { state.chain = params[0].chainId; emit('chainChanged', state.chain); return null; }
        const res = await fetch(rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
        const j = await res.json();
        if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code, data: j.error.data });
        return j.result;
      },
      on(ev, f) { (state.on[ev] ??= []).push(f); },
      removeListener(ev, f) { state.on[ev] = (state.on[ev] ?? []).filter((x) => x !== f); },
    };
    window.__wallet = { state, emit };
    const info = { uuid: 'test-wallet', name: 'Test Wallet', icon: '', rdns: 'test.wallet' };
    window.addEventListener('eip6963:requestProvider', () =>
      window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info, provider }) })));
  }, cfg.rpcUrl);
}
const wclick = async (text, sel = 'button, a') => {
  await wpage.waitForFunction(([t, s]) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim() === t && !e.disabled), { timeout: 20000 }, [text, sel]);
  await wpage.evaluate(([t, s]) => [...document.querySelectorAll(s)].find((e) => e.textContent.trim() === t && !e.disabled).click(), [text, sel]);
};
const wtext = (t, ms = 15000) => wpage.waitForFunction((x) => document.body.innerText.includes(x), { timeout: ms }, t);
const wpick = async () => {
  await wpage.waitForFunction(() => [...document.querySelectorAll('button.wallet')].some((b) => b.textContent.includes('Test Wallet')), { timeout: 10000 });
  await wpage.evaluate(() => [...document.querySelectorAll('button.wallet')].find((b) => b.textContent.includes('Test Wallet')).click());
};
const wsign = async () => {
  await wclick('はじめる');
  await wpage.waitForFunction(() => [...document.querySelectorAll('button.wallet')].some((b) => b.textContent.includes('Test Wallet')), { timeout: 10000 });
  await wpick();
  await wpage.waitForSelector('.account-btn', { timeout: 20000 });
  await sleep(500);
};

await step('wallet event: the account changes, so Kyoka signs out and says why', async () => {
  await wpage.goto(`${BASE}/`);
  await wpage.waitForSelector('.topbar');
  await wsign();
  await wpage.evaluate(() => window.__wallet.emit('accountsChanged', ['0x70997970C51812dc3A010C7d01b50e0d17dc79C8']));
  await wtext('ウォレットのアカウントが変わったため、ログアウトしました。');
  assert.ok(!(await wpage.$('.account-btn')));
  assert.equal(await wpage.evaluate(() => fetch('/api/me').then((r) => r.json())), null, 'the session is still valid on the server');
  await wpage.screenshot({ path: join(SHOTS, `${String(++shotNo).padStart(2, '0')}-notice-account-changed.png`) });
});

await step('wallet event: a wrong network shows a notice; the button switches back', async () => {
  await wsign();
  assert.ok(!(await wpage.$('.banner')), 'the banner stays after a new sign-in');
  await wpage.evaluate(() => { window.__wallet.state.chain = '0x1'; window.__wallet.emit('chainChanged', '0x1'); });
  await wtext('ウォレットのネットワークが違います');
  await wpage.screenshot({ path: join(SHOTS, `${String(++shotNo).padStart(2, '0')}-notice-network.png`) });
  await wclick('ネットワークを切り替える');
  await wpage.waitForFunction(() => !document.querySelector('.banner'), { timeout: 10000 });
  assert.equal(await wpage.evaluate(() => window.__wallet.state.chain), '0x7a69');
});

await step('the wallet is gone on reload: read-only view, a reconnect notice, and a reconnect on an action', async () => {
  await wpage.evaluate(() => localStorage.setItem('kyoka_wallet', 'gone.wallet'));
  await wpage.reload();
  await wtext('ウォレットをつなぎ直してください。');
  assert.ok(await wpage.$('.account-btn'), 'the app signed the user out');
  await wpage.screenshot({ path: join(SHOTS, `${String(++shotNo).padStart(2, '0')}-notice-reconnect.png`) });
  await wpage.evaluate(() => document.querySelector('.account-btn').click());
  await wclick('テスト用 USDSC を受け取る');
  await wpage.waitForSelector('.dialog', { timeout: 10000 });
  await wpage.keyboard.press('Escape');
  await wclick('つなぎ直す');
  await wpage.waitForSelector('.dialog');
  await wpick();
  await wpage.waitForFunction(() => !document.querySelector('.banner') && !document.querySelector('.dialog'), { timeout: 20000 });
});
await fresh.close();

// ================================================================ result
await browser.close();
console.log('\nexpected responses with a status of 400 or more:');
for (const e of EXPECTED) console.log(`  ${seenExpected.has(e.why) ? 'seen   ' : 'MISSING'} ${e.status} ${e.method} ${e.path} (${e.why})`);
const missing = EXPECTED.filter((e) => !seenExpected.has(e.why));
const unique = [...new Set(problems)];
console.log(`problems seen in the browser: ${unique.length ? `\n  ${unique.join('\n  ')}` : 'none'}`);
const failed = results.filter((r) => r[0] === 'FAIL');
console.log(`\n${results.length - failed.length} of ${results.length} steps passed. Screenshots: ${SHOTS}`);
if (failed.length || unique.length || missing.length) { console.log('BROWSER TEST FAILED'); process.exit(1); }
console.log('browser test passed');
