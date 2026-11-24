// Kyoka server. It stores files, the review queue, and an index of market events.
// The chain is the source of truth for ownership, price, and sales. Users sign with their own wallets.
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { readFile, writeFile, stat } from 'node:fs/promises';
import { randomBytes, createHash } from 'node:crypto';
import { extname, join, resolve, sep } from 'node:path';
import { keccak256, getAddress, isHex } from 'viem';
import { generateSiweNonce, parseSiweMessage } from 'viem/siwe';
import sharp from 'sharp';
import {
  chainId, publicUrl, origin, host, rpcUrl, port, bindHost, jpyPerUsd, approverAccount, explorerUrl,
  dep, abis, pc, market, token, payToken, same, rolesOf, isMember, agreementsOf,
} from './chain.mjs';
import {
  CATEGORIES, LIMITS, ipid, assetIdOf, registrationParams, derivation, attested, jsonSafe,
} from './web/shared.js';

const AUTO_APPROVE_CATEGORIES = ['icon'];
// DATA_DIR lets a second copy of the server run with its own state (for tests).
const DATA = process.env.DATA_DIR || new URL('./data/', import.meta.url).pathname;
const PUBLIC = resolve(new URL('./public/', import.meta.url).pathname);
const ROOT = new URL('../', import.meta.url);
const SESSION_MS = 7 * 24 * 3600 * 1000;
const NONCE_MS = 10 * 60 * 1000;
// ponytail: a short word list and plain word match. Upgrade path: a moderation service and a human report button.
const BLOCKLIST = /\b(porn|nsfw|hentai|nude|gore|r-?18)\b|エロ|無修正/i;

mkdirSync(join(DATA, 'files'), { recursive: true });
const db = new DatabaseSync(join(DATA, 'kyoka.db'));
db.exec(`
  create table if not exists nonces(nonce text primary key, created integer);
  create table if not exists sessions(hash text primary key, address text, expires integer);
  create table if not exists profiles(address text primary key, display_name text, adult integer);
  create table if not exists meta(k text primary key, v text);
  create table if not exists works(
    id integer primary key autoincrement, creator text, creator_name text, title text, category text,
    price text, content_hash text unique, mime text, width integer, height integer,
    status text, reject_reason text, asset_id text unique, issuer text, signature text,
    registration_hash text, created integer);
`);
// The event index holds no data of its own. An old index without the `ts` column is dropped and read again from the chain.
if (!db.prepare('pragma table_info(sales)').all().some((c) => c.name === 'ts')) {
  db.exec(`drop table if exists listings; drop table if exists sales; delete from meta where k = 'next'`);
}
db.exec(`
  create table if not exists listings(
    asset_id text primary key, creator text, price text, active integer, approver text, tx text, block integer, ts integer);
  create table if not exists sales(
    tx text, log_index integer, asset_id text, buyer text, creator text, price text,
    ip_share text, creator_share text, platform_share text, block integer, ts integer, primary key(tx, log_index));
`);
const q = {
  all: (sql, ...a) => db.prepare(sql).all(...a),
  get: (sql, ...a) => db.prepare(sql).get(...a),
  run: (sql, ...a) => db.prepare(sql).run(...a),
};

class ApiError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const fail = (status, code, message) => { throw new ApiError(status, code, message); };

// ---------------------------------------------------------------- event index
// ponytail: polling sync on request, with no reorg handling. Upgrade path: an indexer or a websocket subscription.
const EVENTS = abis.market.filter((x) => x.type === 'event' && ['Published', 'Sold', 'Delisted', 'PriceSet'].includes(x.name));
let syncChain = Promise.resolve();
let lastSync = 0;

async function runSync() {
  const latest = await pc.getBlockNumber({ cacheTime: 0 }); // viem caches the block number by default
  let from = BigInt(q.get(`select v from meta where k = 'next'`)?.v ?? dep.deployBlock);
  while (from <= latest) {
    const to = from + 4999n < latest ? from + 4999n : latest;
    const logs = await pc.getLogs({ address: dep.market, events: EVENTS, fromBlock: from, toBlock: to });
    const times = new Map(); // block number to block time in seconds
    for (const n of new Set(logs.map((l) => l.blockNumber))) times.set(n, Number((await pc.getBlock({ blockNumber: n })).timestamp));
    db.exec('begin');
    for (const l of logs) applyLog(l, times.get(l.blockNumber));
    q.run(`insert or replace into meta values ('next', ?)`, String(to + 1n));
    db.exec('commit');
    from = to + 1n;
  }
}

function applyLog({ eventName: ev, args: a, transactionHash: tx, logIndex, blockNumber }, ts) {
  if (ev === 'Published') {
    q.run('insert or replace into listings values (?,?,?,1,?,?,?,?)', a.assetId, a.creator, String(a.price), a.approvedBy, tx, Number(blockNumber), ts);
  } else if (ev === 'PriceSet') {
    q.run('update listings set price = ? where asset_id = ?', String(a.price), a.assetId);
  } else if (ev === 'Delisted') {
    q.run('update listings set active = 0 where asset_id = ?', a.assetId);
  } else {
    q.run('insert or ignore into sales values (?,?,?,?,?,?,?,?,?,?,?)', tx, logIndex, a.assetId, a.buyer, a.creator,
      String(a.price), String(a.ipOwnerShare), String(a.creatorShare), String(a.platformShare), Number(blockNumber), ts);
  }
}

/** Reads new market logs. Calls run one at a time. A call within one second of the last sync does nothing unless `force`. */
function sync(force = false) {
  syncChain = syncChain.then(async () => {
    if (!force && Date.now() - lastSync < 1000) return;
    try { await runSync(); lastSync = Date.now(); } catch (e) { try { db.exec('rollback'); } catch {} console.error('sync failed:', e.message); }
  }).catch(() => {});
  return syncChain;
}

// ---------------------------------------------------------------- sessions
const sha = (s) => createHash('sha256').update(s).digest('hex');

function sessionOf(req) {
  const token = /(?:^|;\s*)kyoka_session=([0-9a-f]{64})/.exec(req.headers.cookie ?? '')?.[1];
  if (!token) return null;
  return q.get('select address from sessions where hash = ? and expires > ?', sha(token), Date.now()) ?? null;
}
const need = (ctx) => ctx.session ?? fail(401, 'not_signed_in', 'Sign in first.');
const needReviewer = async (ctx) => {
  const { address } = need(ctx);
  const roles = await rolesOf(address);
  if (!roles.reviewer) fail(403, 'not_reviewer', 'Only the IP owner or an approver can do this.');
  return roles;
};

const cookie = (value, maxAge) =>
  `kyoka_session=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${publicUrl.startsWith('https:') ? '; Secure' : ''}`;

async function authVerify(ctx) {
  const { message, signature } = ctx.body;
  if (typeof message !== 'string' || !isHex(signature)) fail(400, 'bad_request', 'Send a message and a signature.');
  let f;
  try { f = parseSiweMessage(message); } catch { fail(400, 'bad_siwe', 'The sign-in message is not valid.'); }
  if (f.domain !== host) fail(401, 'bad_domain', 'The domain in the sign-in message is wrong.');
  if (f.chainId !== chainId) fail(401, 'bad_chain', 'The chain id in the sign-in message is wrong.');
  // The nonce works once. A failed attempt also uses it up.
  const n = q.get('delete from nonces where nonce = ? returning created', f.nonce ?? '');
  if (!n || n.created < Date.now() - NONCE_MS) fail(401, 'bad_nonce', 'The nonce is unknown, used, or too old.');
  const ok = await pc.verifySiweMessage({ message, signature, domain: host, nonce: f.nonce }).catch(() => false);
  if (!ok) fail(401, 'bad_signature', 'The signature does not match the message.');
  const address = getAddress(f.address);
  const tokenValue = randomBytes(32).toString('hex');
  q.run('insert into sessions values (?,?,?)', sha(tokenValue), address, Date.now() + SESSION_MS);
  return [200, { address }, { 'set-cookie': cookie(tokenValue, SESSION_MS / 1000) }];
}

// ---------------------------------------------------------------- works
const WORKS = `select w.*, l.price lprice, l.active lactive, l.approver lapprover, l.tx ltx, l.ts lts,
  (select count(*) from sales s where s.asset_id = w.asset_id) sold
  from works w left join listings l on l.asset_id = w.asset_id`;

const statusOf = (w) => (w.lactive == null ? w.status : w.lactive ? 'published' : 'delisted');
const metadataURI = (hash) => `${publicUrl}/api/meta/${hash}.json`;

function workOut(w, session) {
  const status = statusOf(w);
  return {
    id: w.id, creator: w.creator, creatorName: w.creator_name, title: w.title, category: w.category,
    price: w.lprice ?? w.price, contentHash: w.content_hash, mime: w.mime, width: w.width, height: w.height,
    status, rejectReason: w.reject_reason, assetId: w.asset_id,
    ipid: ipid(chainId, dep.registry, w.asset_id), publishTx: w.ltx ?? null,
    approver: w.lapprover ?? w.issuer ?? null, sales: w.sold, created: w.created,
    createdAt: w.created, publishedAt: w.lts ? w.lts * 1000 : null, // milliseconds
    previewUrl: `/files/${w.content_hash}/preview`,
    ...(session && { purchased: !!q.get('select 1 x from sales where asset_id = ? and buyer = ?', w.asset_id, session.address) }),
  };
}

const typedDataOf = (w) => derivation({
  chainId, registry: dep.registry, market: dep.market, ipAssetId: dep.ipAssetId,
  params: registrationParams({ creator: w.creator, contentHash: w.content_hash, metadataURI: metadataURI(w.content_hash) }),
});

const workById = (id) => q.get(`${WORKS} where w.id = ?`, id);

/** Who may see a work that is not public. */
async function canSee(w, session) {
  if (statusOf(w) === 'published') return true;
  if (!session) return false;
  return same(w.creator, session.address) || (await rolesOf(session.address)).reviewer;
}

const sniff = (b) =>
  b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? 'image/png'
    : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg'
      : b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : null;

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

async function makePreview(buf, w, h) {
  const s = Math.min(1, 640 / Math.max(w, h));
  const pw = Math.max(1, Math.round(w * s));
  const ph = Math.max(1, Math.round(h * s));
  const mark = `<svg xmlns="http://www.w3.org/2000/svg" width="${pw}" height="${ph}"><defs>
    <pattern id="p" width="220" height="110" patternUnits="userSpaceOnUse" patternTransform="rotate(-30)">
    <text x="10" y="60" font-family="sans-serif" font-size="22" font-weight="bold" fill="white" fill-opacity="0.6"
      stroke="black" stroke-opacity="0.35" stroke-width="1">KYOKA PREVIEW</text></pattern></defs>
    <rect width="100%" height="100%" fill="url(#p)"/></svg>`;
  return sharp(buf, { limitInputPixels: LIMITS.maxPx * LIMITS.maxPx })
    .rotate().resize(pw, ph, { fit: 'fill' })
    .composite([{ input: Buffer.from(mark) }]).webp({ quality: 80 }).toBuffer(); // no metadata is kept
}

async function readBody(req, max) {
  const chunks = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > max) fail(413, 'file_too_large', 'The upload is larger than 10 MB.');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

async function submitWork(ctx) {
  const { address } = need(ctx);
  const { req } = ctx;
  const profile = q.get('select * from profiles where address = ?', address);
  if (!profile?.adult) fail(403, 'not_adult', 'Declare that you are 18 or older in your profile first.');
  if (!(await isMember(address))) fail(403, 'not_member', 'Join the membership first.');
  if (!(await agreementsOf(address)).sale) fail(403, 'no_sale_license', 'Get the sale license first.');

  // Filters, in order. Each one has its own code.
  const len = req.headers['content-length'];
  if (len === undefined) fail(411, 'length_required', 'The request needs a Content-Length header.');
  if (Number(len) > LIMITS.maxBytes) fail(413, 'file_too_large', 'The upload is larger than 10 MB.');
  let form;
  try {
    const body = await readBody(req, LIMITS.maxBytes);
    form = await new Request('http://x/', { method: 'POST', headers: { 'content-type': req.headers['content-type'] ?? '' }, body }).formData();
  } catch (e) { if (e instanceof ApiError) throw e; fail(400, 'bad_form', 'The form data is not valid.'); }
  const file = form.get('file');
  if (typeof file === 'string' || !file) fail(400, 'no_file', 'Send the image in the "file" field.');
  const buf = Buffer.from(await file.arrayBuffer());
  const mime = sniff(buf);
  if (!mime) fail(415, 'bad_file_type', 'Only PNG, JPEG, and WebP files are allowed.');
  let width, height, preview;
  try {
    ({ width, height } = await sharp(buf, { limitInputPixels: LIMITS.maxPx * LIMITS.maxPx }).metadata());
    if (width && height) preview = await makePreview(buf, width, height); // a full decode
  } catch { fail(422, 'bad_image', 'The image cannot be decoded.'); }
  if (!preview) fail(422, 'bad_image', 'The image cannot be decoded.');
  if (Math.min(width, height) < LIMITS.minPx || Math.max(width, height) > LIMITS.maxPx) {
    fail(422, 'bad_dimensions', 'Width and height must each be from 256 to 8192 pixels.');
  }
  if (form.get('humanMade') !== 'true') fail(400, 'not_human_made', 'Confirm that a person made this work.');
  const category = form.get('category');
  if (!CATEGORIES.includes(category)) fail(400, 'bad_category', `The category must be one of: ${CATEGORIES.join(', ')}.`);
  const price = form.get('price');
  if (typeof price !== 'string' || !/^\d{1,12}$/.test(price) || BigInt(price) < LIMITS.minPrice || BigInt(price) > LIMITS.maxPrice) {
    fail(400, 'bad_price', 'The price must be an integer from 100000 to 1000000000 (0.10 to 1000 USDSC).');
  }
  const title = String(form.get('title') ?? '').trim();
  if (title.length < 1 || title.length > 80) fail(400, 'bad_title', 'The title must have 1 to 80 characters.');
  if (BLOCKLIST.test(title)) fail(400, 'title_blocked', 'The title has a word that is not allowed.');
  const hash = keccak256(buf);
  if (q.get('select 1 x from works where content_hash = ?', hash)) fail(409, 'duplicate', 'This image is already submitted.');

  await writeFile(join(DATA, 'files', hash), buf);
  await writeFile(join(DATA, 'files', `${hash}.preview.webp`), preview);
  const assetId = assetIdOf({ chainId, registry: dep.registry, market: dep.market, salt: hash });
  const id = Number(q.run(
    `insert into works (creator, creator_name, title, category, price, content_hash, mime, width, height, status, asset_id, created)
     values (?,?,?,?,?,?,?,?,?, 'pending', ?, ?)`,
    address, profile.display_name, title, category, price, hash, mime, width, height, assetId, Date.now()).lastInsertRowid);

  // Some categories need no human review, if the server approver key is an approver on chain.
  if (AUTO_APPROVE_CATEGORIES.includes(category) && approverAccount && (await market('isApprover', [approverAccount.address]))) {
    const w = workById(id);
    const d = typedDataOf(w);
    const signature = await approverAccount.signTypedData(d.typedData);
    q.run(`update works set status = 'approved', issuer = ?, signature = ?, registration_hash = ? where id = ?`,
      approverAccount.address, signature, d.registrationHash, id);
  }
  return [201, workOut(workById(id), ctx.session)];
}

async function workDetail(ctx) {
  const w = workById(ctx.m[1]);
  if (!w || !(await canSee(w, ctx.session))) fail(404, 'not_found', 'This work does not exist.');
  const out = workOut(w, ctx.session);
  if (ctx.session && same(w.creator, ctx.session.address)) {
    if (w.status === 'approved' && out.status === 'approved') {
      const d = typedDataOf(w);
      const params = attested(registrationParams({ creator: w.creator, contentHash: w.content_hash, metadataURI: metadataURI(w.content_hash) }),
        d, w.issuer, w.signature);
      out.publish = jsonSafe({ params, agreementId: (await agreementsOf(w.creator)).sale, price: w.price });
    }
  }
  return [200, out];
}

async function review(ctx) {
  await needReviewer(ctx);
  const rows = q.all(`${WORKS} where w.status = 'pending' order by w.id`);
  return [200, rows.map((w) => ({ ...workOut(w), typedData: jsonSafe(typedDataOf(w).typedData) }))];
}

async function approve(ctx) {
  await needReviewer(ctx);
  const w = workById(ctx.m[1]);
  if (!w) fail(404, 'not_found', 'This work does not exist.');
  if (w.status !== 'pending') fail(409, 'not_pending', 'This work is not waiting for review.');
  const { signature } = ctx.body;
  if (!isHex(signature)) fail(400, 'bad_request', 'Send a signature.');
  const d = typedDataOf(w);
  const ok = await pc.verifyTypedData({ address: ctx.session.address, ...d.typedData, signature }).catch(() => false);
  if (!ok) fail(400, 'bad_signature', 'The signature does not match this work and your address.');
  q.run(`update works set status = 'approved', issuer = ?, signature = ?, registration_hash = ? where id = ?`,
    ctx.session.address, signature, d.registrationHash, w.id);
  return [200, workOut(workById(w.id), ctx.session)];
}

async function reject(ctx) {
  await needReviewer(ctx);
  const w = workById(ctx.m[1]);
  if (!w) fail(404, 'not_found', 'This work does not exist.');
  if (w.status !== 'pending') fail(409, 'not_pending', 'This work is not waiting for review.');
  const reason = String(ctx.body.reason ?? '').trim();
  if (reason.length < 1 || reason.length > 300) fail(400, 'bad_reason', 'Give a reason of 1 to 300 characters.');
  q.run(`update works set status = 'rejected', reject_reason = ? where id = ?`, reason, w.id);
  return [200, workOut(workById(w.id), ctx.session)];
}

// ---------------------------------------------------------------- sales views
const saleOut = (s) => ({
  tx: s.tx, assetId: s.asset_id, workId: s.work_id, title: s.title, buyer: s.buyer, creator: s.creator,
  price: s.price, ipOwnerShare: s.ip_share, creatorShare: s.creator_share, platformShare: s.platform_share, block: s.block,
  createdAt: s.ts * 1000, // block time in milliseconds
});
const SALES = `select s.*, w.id work_id, w.title from sales s left join works w on w.asset_id = s.asset_id`;
const sum = (rows, k) => rows.reduce((t, r) => t + BigInt(r[k]), 0n).toString();

// ---------------------------------------------------------------- routes
const routes = [
  ['GET', /^\/api\/config$/, async () => [200, {
    ...dep, payToken, chainId, rpcUrl, publicUrl, explorerUrl, jpyPerUsd, categories: CATEGORIES,
    autoApproveCategories: AUTO_APPROVE_CATEGORIES, approver: approverAccount?.address ?? null,
    devWallet: chainId === 31337, ipOwner: await market('ipOwner'),
    limits: Object.fromEntries(Object.entries(LIMITS).map(([k, v]) => [k, String(v)])),
  }]],

  ['POST', /^\/api\/sync$/, async () => { await sync(true); return [200, { ok: true }]; }],
  ['POST', /^\/api\/auth\/nonce$/, async () => {
    const nonce = generateSiweNonce();
    q.run('delete from nonces where created < ?', Date.now() - NONCE_MS);
    q.run('insert into nonces values (?,?)', nonce, Date.now());
    return [200, { nonce }];
  }],
  ['POST', /^\/api\/auth\/verify$/, authVerify],
  ['POST', /^\/api\/auth\/logout$/, async (ctx) => {
    const t = /kyoka_session=([0-9a-f]{64})/.exec(ctx.req.headers.cookie ?? '')?.[1];
    if (t) q.run('delete from sessions where hash = ?', sha(t));
    return [200, { ok: true }, { 'set-cookie': cookie('', 0) }];
  }],

  ['GET', /^\/api\/me$/, async (ctx) => {
    if (!ctx.session) return [200, null];
    const { address } = ctx.session;
    const [roles, member, agreements, balance, allowance] = await Promise.all([
      rolesOf(address), isMember(address), agreementsOf(address),
      token('balanceOf', [address]), token('allowance', [address, dep.market]),
    ]);
    const p = q.get('select * from profiles where address = ?', address);
    // Works that wait for an action of this user: approved and not yet published, and the review queue.
    const todo = {
      approved: q.get(`select count(*) n from works w left join listings l on l.asset_id = w.asset_id
        where w.creator = ? and w.status = 'approved' and l.asset_id is null`, address).n,
      pending: roles.reviewer ? q.get(`select count(*) n from works where status = 'pending'`).n : 0,
    };
    return [200, {
      address, profile: p ? { displayName: p.display_name, adult: !!p.adult } : null,
      isIpOwner: roles.isIpOwner, isApprover: roles.isApprover, member, agreements,
      balance: String(balance), allowance: String(allowance), todo,
    }];
  }],
  ['POST', /^\/api\/profile$/, async (ctx) => {
    const { address } = need(ctx);
    // An empty name becomes the short address, so that a buyer need not invent a name.
    const name = String(ctx.body.displayName ?? '').trim() || `${address.slice(0, 6)}…${address.slice(-4)}`;
    if (name.length > 40) fail(400, 'bad_name', 'The display name must have at most 40 characters.');
    // ponytail: age is a self-declaration, and a direct contract call skips it. Upgrade path: an age attestation.
    if (typeof ctx.body.adult !== 'boolean') fail(400, 'bad_request', 'Send "adult" as true or false.');
    q.run('insert or replace into profiles values (?,?,?)', address, name, ctx.body.adult ? 1 : 0);
    return [200, { displayName: name, adult: ctx.body.adult }];
  }],

  ['POST', /^\/api\/works$/, submitWork],
  ['GET', /^\/api\/works$/, async (ctx) => {
    await sync();
    return [200, q.all(`${WORKS} where l.active = 1 order by l.block desc, w.id desc`).map((w) => workOut(w, ctx.session))];
  }],
  ['GET', /^\/api\/works\/mine$/, async (ctx) => {
    await sync();
    return [200, q.all(`${WORKS} where w.creator = ? order by w.id desc`, need(ctx).address).map((w) => workOut(w, ctx.session))];
  }],
  ['GET', /^\/api\/works\/(\d+)$/, async (ctx) => { await sync(); return workDetail(ctx); }],

  ['GET', /^\/api\/review$/, review],
  ['POST', /^\/api\/review\/(\d+)\/approve$/, approve],
  ['POST', /^\/api\/review\/(\d+)\/reject$/, reject],

  ['GET', /^\/api\/library$/, async (ctx) => {
    await sync();
    const rows = q.all(`${WORKS} where w.asset_id in (select asset_id from sales where buyer = ?) order by w.id desc`, need(ctx).address);
    return [200, rows.map((w) => workOut(w, ctx.session))];
  }],
  ['GET', /^\/api\/earnings$/, async (ctx) => {
    await sync();
    const { address } = need(ctx);
    const mine = q.all(`${SALES} where s.creator = ? order by s.block desc`, address).map(saleOut);
    const out = { asCreator: { sales: mine, total: sum(mine, 'creatorShare') }, asIpOwner: null };
    if ((await rolesOf(address)).isIpOwner) {
      const all = q.all(`${SALES} order by s.block desc`).map(saleOut);
      out.asIpOwner = { sales: all, total: sum(all, 'ipOwnerShare') };
    }
    return [200, out];
  }],
  ['GET', /^\/api\/ledger$/, async () => {
    await sync();
    const rows = q.all(`${SALES} order by s.block desc`);
    return [200, {
      sales: rows.map(saleOut),
      totals: { count: rows.length, volume: sum(rows, 'price'), ipOwner: sum(rows, 'ip_share'),
        creator: sum(rows, 'creator_share'), platform: sum(rows, 'platform_share') },
    }];
  }],

  ['GET', /^\/api\/meta\/(0x[0-9a-fA-F]{64})\.json$/, async (ctx) => {
    const w = q.get(`${WORKS} where w.content_hash = ?`, ctx.m[1].toLowerCase());
    if (!w || w.status !== 'approved') fail(404, 'not_found', 'No metadata for this hash.');
    // Only fields that never change. The registry commits to this URI.
    return [200, {
      name: w.title, creator: w.creator, creatorName: w.creator_name, category: w.category,
      contentHash: w.content_hash, preview: `${publicUrl}/files/${w.content_hash}/preview`,
      parent: ipid(chainId, dep.registry, dep.ipAssetId),
    }];
  }],
];

// ---------------------------------------------------------------- files
async function sendFile(ctx, kind) {
  const hash = ctx.m[1].toLowerCase();
  const w = q.get(`${WORKS} where w.content_hash = ?`, hash);
  const s = ctx.session;
  const published = w && statusOf(w) === 'published';
  let allowed = kind === 'preview' && published;
  if (w && s && !allowed) {
    allowed = same(w.creator, s.address) || (await rolesOf(s.address)).reviewer
      || (await market('purchased', [w.asset_id, s.address])); // read live
  }
  if (!w) fail(404, 'not_found', 'No such file.');
  if (!allowed) {
    if (kind === 'original') fail(403, 'forbidden', 'Buy this work to download the original.');
    fail(404, 'not_found', 'No such file.');
  }
  const body = await readFile(join(DATA, 'files', kind === 'preview' ? `${hash}.preview.webp` : hash));
  return [200, body, {
    'content-type': kind === 'preview' ? 'image/webp' : w.mime,
    'x-content-type-options': 'nosniff',
    'cache-control': published && kind === 'preview' ? 'public, max-age=300' : 'private, no-store',
    ...(kind === 'original' && { 'content-disposition': `attachment; filename="kyoka-${hash.slice(2, 10)}.${EXT[w.mime]}"` }),
  }];
}
routes.push(['GET', /^\/files\/(0x[0-9a-fA-F]{64})\/preview$/, (c) => sendFile(c, 'preview')]);
routes.push(['GET', /^\/files\/(0x[0-9a-fA-F]{64})\/original$/, (c) => sendFile(c, 'original')]);

// These files are on chain by hash. Serve the exact bytes.
const FIXED = {
  '/ip/moriusa.json': ['contracts/ip/moriusa.json', 'application/json'],
  '/legal/personal-v1.txt': ['contracts/legal/personal-v1.txt', 'text/plain; charset=utf-8'],
  '/legal/sale-v1.txt': ['contracts/legal/sale-v1.txt', 'text/plain; charset=utf-8'],
};
for (const [path, [file, type]] of Object.entries(FIXED)) {
  const bytes = readFileSync(new URL(file, ROOT));
  routes.push(['GET', new RegExp(`^${path.replace(/\./g, '\\.')}$`), async () => [200, bytes, { 'content-type': type }]]);
}

// ---------------------------------------------------------------- http
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.json': 'application/json' };

async function staticFile(pathname) {
  const index = async () => [200, await readFile(join(PUBLIC, 'index.html')), { 'content-type': TYPES['.html'], 'cache-control': 'no-cache' }];
  let file;
  try { file = resolve(PUBLIC, `.${decodeURIComponent(pathname)}`); } catch { return null; }
  if (file !== PUBLIC && !file.startsWith(PUBLIC + sep)) return null;
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    return [200, await readFile(file), { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }];
  } catch {
    return extname(pathname) ? null : index();
  }
}

function reply(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const data = isBuf ? body : JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', ...headers, 'content-length': Buffer.byteLength(data) });
  res.end(data);
}

async function handle(req, res) {
  const url = new URL(req.url, publicUrl);
  const method = req.method === 'HEAD' ? 'GET' : req.method;
  if (method !== 'GET' && req.headers.origin !== origin) fail(403, 'bad_origin', 'The Origin header is missing or wrong.');
  const ctx = { req, res, url, session: sessionOf(req), body: {}, m: null };
  const route = routes.find(([m, re]) => m === method && re.test(url.pathname));
  if (route) {
    ctx.m = route[1].exec(url.pathname);
    if (method === 'POST' && !/^\/api\/works$/.test(url.pathname)) {
      try { ctx.body = JSON.parse((await readBody(req, 65536)).toString() || '{}'); } catch (e) {
        if (e instanceof ApiError) throw e;
        fail(400, 'bad_json', 'The body is not valid JSON.');
      }
    }
    const [status, body, headers] = await route[2](ctx);
    return reply(res, status, body, headers);
  }
  if (method === 'GET' && !/^\/(api|files|ip|legal)\//.test(url.pathname)) {
    const r = await staticFile(url.pathname);
    if (r) return reply(res, ...r);
  }
  fail(404, 'not_found', 'Not found.');
}

createServer(async (req, res) => {
  try { await handle(req, res); } catch (e) {
    if (e instanceof ApiError) return reply(res, e.status, { error: e.message, code: e.code });
    console.error(e);
    reply(res, 500, { error: 'Server error.', code: 'internal' });
  }
}).listen(port, bindHost, () => console.log(`Kyoka on ${publicUrl} (chain ${chainId}, listening on ${bindHost}:${port})`));
