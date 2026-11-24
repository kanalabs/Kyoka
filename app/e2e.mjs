// End-to-end check. It drives the real client.js with dev wallets against a server that ./dev.sh started.
// It runs on a fresh ./dev.sh only: the chain and the database must be new. A second run fails.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, custom, http, keccak256 } from 'viem';
import { createSiweMessage } from 'viem/siwe';
import sharp from 'sharp';
import { createClient, createDevWalletProvider } from './web/client.js';
import { derivation, attested, paramsFromJson, registrationParams } from './web/shared.js';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const RPC = process.env.RPC_URL || 'http://127.0.0.1:8545';
const out = (f) => JSON.parse(readFileSync(new URL(`../contracts/out/${f}.sol/${f}.json`, import.meta.url), 'utf8')).abi;
const REGISTRY = out('IPAssetRegistry');
const MARKET = out('KyokaMarket');
const TOKEN = out('MockUSDSC');
const ERR_ABI = [...MARKET, ...REGISTRY.filter((x) => x.type === 'error')];

const ok = (msg) => console.log(`ok  ${msg}`);
const refused = async (p, code) => {
  try { await p; } catch (e) { assert.equal(e.code, code, `expected ${code}, got ${e.code}: ${e.message}`); return e; }
  assert.fail(`expected ${code}, but the call worked`);
};

// anvil accounts: 0 platform, 1 IP owner, 2 approver, 3 creator, 4 stranger, 5 buyer
const accounts = await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_accounts', params: [] }) })).json().then((j) => j.result);

function user(i) {
  const provider = createDevWalletProvider(RPC, accounts[i]);
  const jar = { cookie: '' }; // lets this test send its own raw requests with the session
  const jarFetch = async (u, o) => {
    const r = await fetch(u, o);
    const c = r.headers.getSetCookie().find((x) => x.startsWith('kyoka_session='));
    if (c) jar.cookie = c.split(';')[0];
    return r;
  };
  const client = createClient({ baseUrl: BASE, provider, fetch: jarFetch });
  const raw = (path, { method = 'GET', headers = {}, body } = {}) => fetch(BASE + path, {
    method, body, duplex: 'half',
    headers: { origin: BASE, ...(jar.cookie && { cookie: jar.cookie }), ...headers },
  });
  return { i, provider, client, raw, address: accounts[i] };
}
const [treasury, owner, approver, creator, stranger, buyer] = [0, 1, 2, 3, 4, 5].map(user);

const pub = createPublicClient({ transport: http(RPC) });
const cfg = await creator.client.config();
const balanceOf = (a) => pub.readContract({ address: cfg.payToken.address, abi: TOKEN, functionName: 'balanceOf', args: [a] });
const reg = (functionName, args) => pub.readContract({ address: cfg.registry, abi: REGISTRY, functionName, args });

// Images. Different colors give different hashes.
const png = (r, g, b, w = 512, h = 512) => sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } }).png().toBuffer();
const jpeg = (r, g, b) => sharp({ create: { width: 400, height: 400, channels: 3, background: { r, g, b } } }).jpeg().toBuffer();
const form = (buf, f = {}) => {
  const d = new FormData();
  d.set('file', new Blob([buf], { type: 'image/png' }), 'work.png');
  const v = { title: 'Moriusa sticker', category: 'sticker', price: '5000000', humanMade: 'true', ...f };
  for (const [k, x] of Object.entries(v)) if (x !== undefined) d.set(k, x);
  return d;
};

// ---- sign-in, replay, origin
await creator.client.connect();
assert.equal(await creator.client.me(), null);
const me = await creator.client.signIn();
assert.equal(me.address.toLowerCase(), creator.address.toLowerCase());
assert.equal(me.member, false);
assert.equal((await owner.client.signIn()).isIpOwner, true);
assert.equal((await buyer.client.signIn()).isIpOwner, false);
await stranger.client.signIn();
ok('SIWE sign-in for creator, IP owner, buyer');

{
  const { nonce } = await (await creator.raw('/api/auth/nonce', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
  const w = createWalletClient({ account: treasury.address, transport: custom(treasury.provider) });
  const u = new URL(BASE);
  const message = createSiweMessage({ address: treasury.address, chainId: cfg.chainId, domain: u.host, uri: u.origin, nonce, version: '1' });
  const body = JSON.stringify({ message, signature: await w.signMessage({ message }) });
  const post = () => creator.raw('/api/auth/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  assert.equal((await post()).status, 200);
  const replay = await post();
  assert.equal(replay.status, 401);
  assert.equal((await replay.json()).code, 'bad_nonce');
  ok('a replayed SIWE nonce is refused');
}
{
  const bad = await fetch(`${BASE}/api/auth/nonce`, { method: 'POST', headers: { origin: 'http://evil.example' } });
  assert.equal(bad.status, 403);
  assert.equal((await bad.json()).code, 'bad_origin');
  assert.equal((await fetch(`${BASE}/api/auth/nonce`, { method: 'POST' })).status, 403);
  ok('a POST with a wrong or missing Origin is refused');
}

// ---- submit gates
const A = await png(200, 30, 30);
await refused(creator.client.submitWork(form(A)), 'not_adult');
await stranger.client.saveProfile({ displayName: 'Stranger', adult: false });
await refused(stranger.client.submitWork(form(A)), 'not_adult');
await creator.client.saveProfile({ displayName: 'Creator', adult: true });
await refused(creator.client.saveProfile({ displayName: 'x'.repeat(41), adult: true }), 'bad_name');
await refused(creator.client.submitWork(form(A)), 'not_member');
await creator.client.join();
await refused(creator.client.submitWork(form(A)), 'no_sale_license');
ok('submit refused without adult, without membership, without license');

await creator.client.acquireLicense('personal');
await creator.client.acquireLicense('sale');
const cme = await creator.client.me();
assert.equal(cme.member, true);
assert.ok(cme.agreements.sale && cme.agreements.personal);
ok('join and acquire licenses (acceptance hash equals the on-chain terms hash)');

// ---- filters
await refused(creator.client.submitWork(form(Buffer.from('not an image at all'))), 'bad_file_type');
await refused(creator.client.submitWork(form(Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('garbage')]))), 'bad_image');
await refused(creator.client.submitWork(form(await png(1, 2, 3, 100, 100))), 'bad_dimensions');
await refused(creator.client.submitWork(form(A, { humanMade: undefined })), 'not_human_made');
await refused(creator.client.submitWork(form(A, { category: 'poster' })), 'bad_category');
await refused(creator.client.submitWork(form(A, { price: '99999' })), 'bad_price');
await refused(creator.client.submitWork(form(A, { price: '1.5' })), 'bad_price');
await refused(creator.client.submitWork(form(A, { title: '' })), 'bad_title');
await refused(creator.client.submitWork(form(A, { title: 'free NSFW pack' })), 'title_blocked');
{
  const r = await creator.raw('/api/works', { method: 'POST', headers: { 'content-type': 'application/octet-stream' },
    body: new ReadableStream({ start(c) { c.enqueue(new Uint8Array(10)); c.close(); } }) });
  assert.equal(r.status, 411);
  assert.equal((await r.json()).code, 'length_required');
  const big = await creator.raw('/api/works', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: Buffer.alloc(11 * 1024 * 1024) });
  assert.equal((await big.json()).code, 'file_too_large');
}
ok('filters: fake file, undecodable image, small image, humanMade, category, price, title, chunked body, big body');

// ---- submit, privacy, review
const a = await creator.client.submitWork(form(A));
assert.equal(a.status, 'pending');
assert.match(a.assetId, /^0x[0-9a-f]{64}$/);
await refused(creator.client.submitWork(form(A)), 'duplicate');
for (const path of [`/api/works/${a.id}`, `/files/${a.contentHash}/preview`, `/files/${a.contentHash}/original`, `/api/meta/${a.contentHash}.json`]) {
  assert.ok([403, 404].includes((await stranger.raw(path)).status), path);
  assert.ok([403, 404].includes((await fetch(BASE + path)).status), path);
}
assert.equal((await creator.raw(`/files/${a.contentHash}/preview`)).status, 200);
assert.equal((await owner.raw(`/files/${a.contentHash}/original`)).status, 200);
ok('a stranger cannot read the pending work, its files, or its metadata');

await refused(buyer.client.reviewQueue(), 'not_reviewer');
await refused(buyer.client.approve(a.id), 'not_reviewer');
assert.equal((await buyer.raw(`/api/review/${a.id}/approve`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"signature":"0x00"}' })).status, 403);
ok('the buyer cannot approve');

{
  // The owner is the reviewer. The queue count and the original file serve the review desk.
  assert.equal((await owner.client.me()).todo.pending, 1);
  assert.equal((await creator.client.me()).todo.pending, 0);
  const o = await owner.raw(`/files/${a.contentHash}/original`);
  assert.ok(Buffer.from(await o.arrayBuffer()).equals(A), 'the reviewer gets the exact original');
  assert.equal(o.headers.get('content-type'), 'image/png');
}
const r = await creator.client.submitWork(form(await png(10, 200, 10), { title: 'Rejected one', category: 'wallpaper' }));
assert.ok((await owner.client.reviewQueue()).some((x) => x.id === r.id && x.typedData.primaryType === 'Derivation'));
assert.equal((await owner.client.me()).todo.pending, 2);
assert.equal((await owner.client.reject(r.id, 'Not Moriusa')).status, 'rejected');
assert.equal((await creator.client.work(r.id)).rejectReason, 'Not Moriusa');
assert.equal((await fetch(`${BASE}/api/meta/${r.contentHash}.json`)).status, 404);

assert.equal((await owner.client.approve(a.id)).status, 'approved');
await refused(owner.client.approve(a.id), 'not_pending');
assert.equal((await owner.client.me()).todo.pending, 0);
assert.equal((await creator.client.me()).todo.approved, 1); // an approved work waits for its creator
ok('the IP owner approves by signature and rejects with a reason; the counts in /api/me follow');

// ---- publish
const steps = [];
const pubd = await creator.client.publishWork(a.id, { onStep: (s) => steps.push(s) });
assert.equal(pubd.status, 'published');
assert.equal((await creator.client.me()).todo.approved, 0);
assert.deepEqual(steps, ['load', 'publish']);
const shop = await createClient({ baseUrl: BASE, provider: creator.provider }).shop(); // public: no session
const item = shop.find((x) => x.id === a.id);
assert.ok(item);
assert.equal(item.ipid, `ipid:${cfg.chainId}:${cfg.registry.toLowerCase()}/${a.assetId.toLowerCase()}`);
assert.match(item.ipid, /^ipid:\d+:0x[0-9a-f]{40}\/0x[0-9a-f]{64}$/);
assert.match(item.publishTx, /^0x[0-9a-f]{64}$/);
assert.equal(item.creatorName, 'Creator');
assert.equal(item.sales, 0);
assert.equal(item.price, '5000000');
{
  // createdAt is the submission time. publishedAt is the block time of the publish transaction.
  assert.equal(item.createdAt, item.created);
  assert.ok(Math.abs(Date.now() - item.createdAt) < 10 * 60 * 1000);
  const block = await pub.getBlock({ blockNumber: (await pub.getTransactionReceipt({ hash: item.publishTx })).blockNumber });
  assert.equal(item.publishedAt, Number(block.timestamp) * 1000);
  assert.equal((await creator.client.work(r.id)).publishedAt, null);
}
{
  assert.equal((await reg('ownerOf', [a.assetId])).toLowerCase(), creator.address.toLowerCase());
  const att = await reg('derivationAttestationOf', [a.assetId]);
  assert.equal(att.parents.length, 1);
  assert.equal(att.parents[0].assetId, cfg.ipAssetId);
  assert.equal(att.issuer.toLowerCase(), owner.address.toLowerCase());
  const [uri, contentHash] = await reg('metadataOf', [a.assetId]);
  assert.equal(contentHash, a.contentHash);
  const meta = await fetch(uri);
  assert.equal(meta.status, 200);
  const bytes1 = Buffer.from(await meta.arrayBuffer());
  const bytes2 = Buffer.from(await (await fetch(uri)).arrayBuffer());
  assert.ok(bytes1.equals(bytes2));
  assert.equal(JSON.parse(bytes1).parent, item.ipid.replace(/\/0x.*/, `/${cfg.ipAssetId.toLowerCase()}`));
}
ok('published: in the shop with an ipid; the registry shows a derivative of the IP asset with the creator as owner');

// ---- files before purchase
{
  const pr = await fetch(`${BASE}/files/${a.contentHash}/preview`);
  assert.equal(pr.status, 200);
  assert.equal(pr.headers.get('content-type'), 'image/webp');
  const m = await sharp(Buffer.from(await pr.arrayBuffer())).metadata();
  assert.equal(m.format, 'webp');
  assert.ok(Math.max(m.width, m.height) <= 640);
  assert.equal((await fetch(`${BASE}/files/${a.contentHash}/original`)).status, 403);
  assert.equal((await buyer.raw(`/files/${a.contentHash}/original`)).status, 403);
  assert.equal((await fetch(`${BASE}/files/0xnothex/original`)).status, 404);
  ok('the preview is public; the original is refused (403) for a non-buyer');
}

// ---- buy and split
await buyer.client.connect();
{
  // A buyer need not give a name. The server uses the short address.
  const p = await buyer.client.saveProfile({ displayName: '', adult: true });
  assert.equal(p.displayName.toLowerCase(), `${buyer.address.slice(0, 6)}…${buyer.address.slice(-4)}`.toLowerCase());
  assert.deepEqual((await buyer.client.me()).profile, { displayName: p.displayName, adult: true });
  await refused(buyer.client.saveProfile({ displayName: '   ', adult: 'yes' }), 'bad_request');
}
await refused(buyer.client.buy(a.id), 'insufficient_balance');
await buyer.client.faucet();
assert.equal((await buyer.client.me()).balance, '100000000');
const before = await Promise.all([creator, owner, treasury].map((u) => balanceOf(u.address)));
const buySteps = [];
const bought = await buyer.client.buy(a.id, { onStep: (s) => buySteps.push(s) });
assert.deepEqual(buySteps, ['check', 'approve', 'buy']);
assert.equal(bought.purchased, true);
const after = await Promise.all([creator, owner, treasury].map((u) => balanceOf(u.address)));
assert.deepEqual(after.map((x, i) => x - before[i]), [3500000n, 1000000n, 500000n]);
const bme = await buyer.client.me();
assert.equal(bme.balance, '95000000');
assert.equal(bme.allowance, '0'); // the allowance was the exact price
ok('buy: creator +3.5, IP owner +1.0, treasury +0.5 USDSC; the allowance is used up');

{
  const o = await buyer.raw(`/files/${a.contentHash}/original`);
  assert.equal(o.status, 200);
  assert.match(o.headers.get('content-disposition'), /^attachment; filename="kyoka-[0-9a-f]{8}\.png"$/);
  assert.equal(o.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(o.headers.get('content-type'), 'image/png');
  const bytes = Buffer.from(await o.arrayBuffer());
  const [, onchain] = await reg('metadataOf', [a.assetId]);
  assert.equal(keccak256(bytes), onchain);
  assert.ok(bytes.equals(A));
  assert.equal((await stranger.raw(`/files/${a.contentHash}/original`)).status, 403);
  ok('the original download works for the buyer; its keccak256 equals the on-chain contentHash');
}

{
  const lib = await buyer.client.library();
  assert.deepEqual(lib.map((x) => x.id), [a.id]);
  const ce = await creator.client.earnings();
  assert.equal(ce.asCreator.total, '3500000');
  assert.equal(ce.asCreator.sales.length, 1);
  assert.equal(ce.asIpOwner, null);
  const oe = await owner.client.earnings();
  assert.equal(oe.asIpOwner.total, '1000000');
  const led = await buyer.client.ledger();
  assert.equal(led.sales.length, 1);
  const s = led.sales[0];
  assert.deepEqual([s.price, s.creatorShare, s.ipOwnerShare, s.platformShare], ['5000000', '3500000', '1000000', '500000']);
  assert.match(s.tx, /^0x[0-9a-f]{64}$/);
  assert.deepEqual(led.totals, { count: 1, volume: '5000000', ipOwner: '1000000', creator: '3500000', platform: '500000' });
  assert.equal((await creator.client.shop()).find((x) => x.id === a.id).sales, 1);
  // Each sale has the block time.
  const block = await pub.getBlock({ blockNumber: BigInt(s.block) });
  assert.equal(s.createdAt, Number(block.timestamp) * 1000);
  assert.equal(ce.asCreator.sales[0].createdAt, s.createdAt);
  assert.equal(oe.asIpOwner.sales[0].createdAt, s.createdAt);
  assert.equal(lib[0].purchased, true);
  ok('library, earnings, and ledger show the sale');
}
await refused(buyer.client.buy(a.id), 'already_purchased');
await assert.rejects(pub.simulateContract({ account: buyer.address, address: cfg.market, abi: ERR_ABI, functionName: 'buy', args: [a.assetId, 5000000n] }),
  (e) => e.walk((x) => x.data?.errorName)?.data.errorName === 'AlreadyPurchased'); // the contract refuses too
await refused(creator.client.join(), 'already_member'); // a revert reaches the client as a decoded code
ok('a second buy is refused with already_purchased');

// ---- auto-approve for icons
const ic = await creator.client.submitWork(form(await jpeg(20, 20, 220), { title: 'Moriusa icon', category: 'icon', price: '1000000' }));
assert.equal(ic.status, 'approved');
assert.equal(ic.approver.toLowerCase(), approver.address.toLowerCase());
const icp = await creator.client.publishWork(ic.id);
assert.equal(icp.status, 'published');
assert.equal(icp.approver.toLowerCase(), approver.address.toLowerCase());
assert.equal(icp.mime, 'image/jpeg');
ok('an icon is auto-approved by the server approver and publishes');

// ---- delist
const c = await creator.client.submitWork(form(await png(220, 220, 20), { title: 'To delist', category: 'wallpaper', price: '2000000' }));
await owner.client.approve(c.id);
await creator.client.publishWork(c.id);
assert.ok((await buyer.client.shop()).some((x) => x.id === c.id));
await owner.client.delist(c.assetId);
assert.ok(!(await buyer.client.shop()).some((x) => x.id === c.id));
assert.equal((await creator.client.work(c.id)).status, 'delisted');
await refused(buyer.client.buy(c.id), 'not_active');
assert.equal((await buyer.raw(`/files/${c.contentHash}/preview`)).status, 404);
{
  // The contract refuses too, not only the client.
  await assert.rejects(pub.simulateContract({ account: buyer.address, address: cfg.market, abi: ERR_ABI, functionName: 'buy', args: [c.assetId, 2000000n] }),
    (e) => e.walk((x) => x.data?.errorName)?.data.errorName === 'NotActive');
}
ok('the IP owner delists a work: it leaves the shop and a buy is refused');

// ---- a signature binds one work
const d = await creator.client.submitWork(form(await png(120, 60, 200), { title: 'Signed work', category: 'sticker' }));
await owner.client.approve(d.id);
const dw = await creator.client.work(d.id);
{
  const good = paramsFromJson(dw.publish.params);
  const other = keccak256(await png(1, 1, 1));
  const base = { chainId: cfg.chainId, registry: cfg.registry, market: cfg.market, ipAssetId: cfg.ipAssetId };
  const tries = {
    'other content hash': { ...good, contentHash: other },
    'other metadata URI': { ...good, metadataURI: `${good.metadataURI}?x=1` },
  };
  { // the attacker also recomputes the registration hash, but keeps the old signature
    const p = { ...good, contentHash: other };
    const dd = derivation({ ...base, params: registrationParams({ creator: p.owner, contentHash: other, metadataURI: p.metadataURI }) });
    tries['new registration hash, old signature'] = attested({ ...p, salt: good.salt }, dd, good.derivationAttestation.issuer, good.derivationAttestation.signature);
  }
  for (const [name, params] of Object.entries(tries)) {
    await assert.rejects(
      pub.simulateContract({ account: creator.address, address: cfg.market, abi: ERR_ABI, functionName: 'publish', args: [params, dw.publish.agreementId, 1000000n] }),
      (e) => e.walk((x) => x.data?.errorName)?.data.errorName === 'BadDerivationSignature', name);
  }
  assert.equal((await creator.client.publishWork(d.id)).status, 'published');
  ok('a signature made for one work cannot publish different content (3 tamper cases)');
}

// ---- serving
{
  const html = await (await fetch(`${BASE}/some/page`)).text();
  assert.match(html, /<div id="app">/);
  assert.equal((await fetch(`${BASE}/app.js`)).status, 200);
  assert.equal((await fetch(`${BASE}/api/nope`)).status, 404);
  assert.equal((await fetch(`${BASE}/nofile.css`)).status, 404);
  for (const [path, termsId] of [['/legal/sale-v1.txt', cfg.saleTermsId], ['/legal/personal-v1.txt', cfg.personalTermsId]]) {
    const bytes = Buffer.from(await (await fetch(BASE + path)).arrayBuffer());
    assert.equal(keccak256(bytes), (await reg('getTerms', [termsId])).contentHash);
  }
  const ip = Buffer.from(await (await fetch(`${BASE}/ip/moriusa.json`)).arrayBuffer());
  assert.equal(keccak256(ip), (await reg('metadataOf', [cfg.ipAssetId]))[1]);
  assert.equal(cfg.devWallet, true);
  assert.equal(cfg.payToken.mintable, true);
  ok('static files, SPA fallback, and the on-chain legal and IP files');
}

await creator.client.signOut();
assert.equal(await creator.client.me(), null);
ok('sign-out');
console.log('\ne2e passed');
