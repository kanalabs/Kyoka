// The one module that the UI calls. No DOM, no Preact. It runs in the browser and in Node 24.
// Every action here uses the wallet of the user. The server never holds a key for a user action.
import { createPublicClient, createWalletClient, custom, http, keccak256, parseAbi, toHex } from 'viem';
import { createSiweMessage } from 'viem/siwe';
import { chainOf, paramsFromJson } from './shared.js';

// Only the parts of the ABIs that this file uses.
const STRUCTS = [
  'struct Author {address author; uint256 shareNumerator;}',
  'struct ParentRef {uint256 chainId; address registry; bytes32 assetId;}',
  'struct DerivationAttestation {ParentRef[] parents; address issuer; bytes signature; bytes metadata; bytes32 registrationHash;}',
  `struct RegistrationParams {bytes32 salt; address owner; Author[] authors; uint256 sharesDenominator; bytes32 assetType;
    uint8 tokenization; address tokenCollection; uint256 tokenId; string metadataURI; bytes32 contentHash;
    DerivationAttestation derivationAttestation;}`,
  'struct RightsSummary {uint8 commercialUse; uint8 derivativesAllowed; uint8 attributionRequired; uint8 feeModel;}',
  `struct LicenseTerms {uint64 expiry; uint64 duration; bool transferable; bool revocable; bool sublicensable; bool exclusive;
    bytes32 jurisdictionScope; RightsSummary rights; string uri; bytes32 contentHash; bytes32 termsType; bytes rightsData;}`,
].map((s) => s.replace(/\s+/g, ' '));
const ERRORS = parseAbi([
  'error NotMember()', 'error NoActiveLicense()', 'error PriceAboveMax()', 'error AlreadyPurchased()', 'error LicenseInactive()',
  'error NotActive()', 'error NotApproved()', 'error NotIpOwner()', 'error NotCreator()', 'error NotAllowed()', 'error WrongTerms()',
  'error ZeroPrice()', 'error BadParent()', 'error BadAuthors()', 'error OwnerNotCaller()', 'error TokenizationNotNone()',
  'error TransferFailed()', 'error AlreadyMember()',
  'error NotOwner()', 'error NotAdmin()', 'error NotLicensee()', 'error AssetUnknown()', 'error AgreementUnknown()',
  'error TermsUnknown()', 'error AlreadyExists()', 'error BadAuthorsShares()', 'error ContentHashRequired()',
  'error OwnerRequired()', 'error TermsNotAttached()', 'error AssetFrozenErr()', 'error BadDerivationSignature()',
  'error BadSignatureLength()', 'error HookDenied(bytes32 reason)', 'error MalformedDerivationAttestation()',
  'error AgreementIdCollision(bytes32 agreementId)', 'error TermsAlreadyExpired(bytes32 termsId, uint64 effectiveExpiry)',
]);
const REGISTRY = parseAbi([
  ...STRUCTS,
  'function acquireAgreement(bytes32 assetId, bytes32 termsId, bytes licenseParams, bytes32 acceptanceHash) returns (bytes32)',
  'function getTerms(bytes32 termsId) view returns (LicenseTerms)',
  'function ownerOf(bytes32 assetId) view returns (address)',
]);
const MARKET = parseAbi([
  ...STRUCTS,
  'function publish(RegistrationParams params, bytes32 agreementId, uint256 price) returns (bytes32)',
  'function buy(bytes32 assetId, uint256 maxPrice)',
  'function delist(bytes32 assetId)',
  'function setPrice(bytes32 assetId, uint256 price)',
  'function setApprover(address approver, bool allowed)',
  'function isApprover(address approver) view returns (bool)',
  'function purchased(bytes32 assetId, address buyer) view returns (bool)',
  'function listings(bytes32 assetId) view returns (address creator, uint256 price, bytes32 agreementId, bool active)',
]);
const MEMBERSHIP = parseAbi(['function join()']);
const TOKEN = parseAbi([
  'function allowance(address owner, address spender) view returns (uint256)',
  'function balanceOf(address owner) view returns (uint256)',
  'function approve(address spender, uint256 value) returns (bool)',
  'function mint(address to, uint256 value)',
]);

const FAUCET_AMOUNT = 100_000_000n; // 100 USDSC with 6 decimals
const browser = typeof document !== 'undefined';

/** An error with a stable machine `code`, for example `not_member`. The UI maps codes to text. */
class KyokaError extends Error {
  constructor(code, message, extra) { super(message); this.code = code; Object.assign(this, extra); }
}

const snake = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

function toError(e) {
  if (e instanceof KyokaError) return e;
  const name = e?.walk?.((x) => x?.data?.errorName)?.data?.errorName;
  if (name === 'Panic') return new KyokaError('token_transfer_failed', 'The token transfer failed. Check the balance and the allowance.');
  if (name) return new KyokaError(snake(name), `The contract refused the call: ${name}.`);
  if (e?.walk?.((x) => x?.code === 4001)) return new KyokaError('user_rejected', 'You rejected the request in the wallet.');
  return new KyokaError('tx_failed', e?.shortMessage ?? e?.message ?? 'The transaction failed.');
}

/** An EIP-1193 provider for a local anvil node. Only for chain 31337. Anvil keeps the accounts unlocked. */
export function createDevWalletProvider(rpcUrl, address) {
  return {
    async request({ method, params = [] }) {
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [address];
      if (method === 'wallet_switchEthereumChain') return null;
      const res = await fetch(rpcUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      const j = await res.json();
      if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code, data: j.error.data });
      return j.result;
    },
    on() {},
    removeListener() {},
  };
}

/** Finds injected wallets with EIP-6963. Browser only. Returns `[{ info, provider }]`. */
export function discoverWallets(waitMs = 300) {
  return new Promise((resolve) => {
    const found = [];
    const onAnnounce = (e) => found.push(e.detail);
    window.addEventListener('eip6963:announceProvider', onAnnounce);
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    setTimeout(() => { window.removeEventListener('eip6963:announceProvider', onAnnounce); resolve(found); }, waitMs);
  });
}

/**
 * @param {object} o
 * @param {string} o.baseUrl  Server URL. Use '' in the browser.
 * @param {object} o.provider EIP-1193 provider.
 * @param {typeof fetch} [o.fetch]
 */
export function createClient({ baseUrl = '', provider, fetch: fetchImpl = globalThis.fetch }) {
  let cfg, pub, wallet, address, session = ''; // `session` is the cookie value. Only Node uses it.

  async function api(path, { method = 'GET', json, form } = {}) {
    const headers = {};
    if (json !== undefined) headers['content-type'] = 'application/json';
    if (!browser) {
      headers.origin = new URL(baseUrl).origin; // a browser sets this itself
      if (session) headers.cookie = `kyoka_session=${session}`;
    }
    const res = await fetchImpl(baseUrl + path, { method, headers, body: form ?? (json !== undefined ? JSON.stringify(json) : undefined) });
    if (!browser) {
      const set = res.headers.getSetCookie?.().find((c) => c.startsWith('kyoka_session='));
      if (set) session = set.split(';')[0].slice('kyoka_session='.length);
    }
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new KyokaError(body?.code ?? 'http_error', body?.error ?? `HTTP ${res.status}`, { status: res.status });
    return body;
  }

  const sync = () => api('/api/sync', { method: 'POST', json: {} });

  async function config() {
    if (!cfg) {
      cfg = await api('/api/config');
      pub = createPublicClient({ chain: chainOf(cfg), transport: http(cfg.rpcUrl), pollingInterval: 300 });
    }
    return cfg;
  }

  // A client without a wallet can read. It refuses an action that signs.
  const needWallet = () => { if (!provider) throw new KyokaError('no_wallet', 'There is no wallet. Connect the wallet again.'); };

  async function connect() {
    needWallet();
    await config();
    [address] = await provider.request({ method: 'eth_requestAccounts' });
    if (Number(await provider.request({ method: 'eth_chainId' })) !== cfg.chainId) {
      const chainIdHex = toHex(cfg.chainId);
      try {
        await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: chainIdHex }] });
      } catch (e) {
        if (e?.code !== 4902 && e?.code !== -32603) throw toError(e);
        await provider.request({ method: 'wallet_addEthereumChain', params: [{
          chainId: chainIdHex, chainName: chainOf(cfg).name, rpcUrls: [cfg.rpcUrl],
          nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
          ...(cfg.explorerUrl && { blockExplorerUrls: [cfg.explorerUrl] }),
        }] });
      }
    }
    wallet = createWalletClient({ account: address, chain: pub.chain, transport: custom(provider) });
    // ponytail: local test chain only. A wallet that is new to this chain has no ETH for gas,
    // so the local node gives it 10 ETH. On Soneium the user gets ETH from a faucet or a paymaster pays.
    if (cfg.devWallet && (await pub.getBalance({ address })) === 0n) {
      await pub.request({ method: 'anvil_setBalance', params: [address, toHex(10n ** 19n)] });
    }
    return address;
  }

  /** Sends one transaction. It simulates first, so that a revert gives a decoded error. */
  async function write(contract, abi, functionName, args) {
    needWallet();
    try {
      const { request } = await pub.simulateContract({ account: address, address: contract, abi: [...abi, ...ERRORS], functionName, args });
      const hash = await wallet.writeContract(request);
      const receipt = await pub.waitForTransactionReceipt({ hash });
      if (receipt.status !== 'success') throw new KyokaError('tx_reverted', 'The transaction reverted.');
      return receipt;
    } catch (e) { throw toError(e); }
  }
  const step = (onStep, name) => onStep?.(name);
  const writeAndSync = async (...a) => { const r = await write(...a); await sync(); return r; };

  async function signIn() {
    if (!wallet) await connect();
    const { nonce } = await api('/api/auth/nonce', { method: 'POST', json: {} });
    const u = new URL(cfg.publicUrl);
    const message = createSiweMessage({
      address, chainId: cfg.chainId, domain: u.host, uri: u.origin, nonce, version: '1', statement: 'Sign in to Kyoka.',
    });
    try {
      const signature = await wallet.signMessage({ message });
      await api('/api/auth/verify', { method: 'POST', json: { message, signature } });
    } catch (e) { throw toError(e); }
    return me();
  }

  const me = () => api('/api/me');

  return {
    config, connect, signIn, me, provider,
    address: () => address,
    async signOut() { await api('/api/auth/logout', { method: 'POST', json: {} }); session = ''; },
    saveProfile: ({ displayName, adult }) => api('/api/profile', { method: 'POST', json: { displayName, adult } }),

    async join({ onStep } = {}) {
      step(onStep, 'join');
      return write(cfg.membership, MEMBERSHIP, 'join', []);
    },

    /** `tier` is "personal" or "sale". The user accepts exactly the terms that the registry holds. */
    async acquireLicense(tier, { onStep } = {}) {
      const [termsId, path] = tier === 'sale' ? [cfg.saleTermsId, '/legal/sale-v1.txt'] : [cfg.personalTermsId, '/legal/personal-v1.txt'];
      step(onStep, 'check_terms');
      const text = new Uint8Array(await (await fetchImpl(baseUrl + path)).arrayBuffer());
      const acceptanceHash = keccak256(text);
      const terms = await pub.readContract({ address: cfg.registry, abi: REGISTRY, functionName: 'getTerms', args: [termsId] });
      if (terms.contentHash !== acceptanceHash) throw new KyokaError('terms_mismatch', 'The license text does not match the terms on chain.');
      step(onStep, 'acquire');
      return write(cfg.registry, REGISTRY, 'acquireAgreement', [cfg.ipAssetId, termsId, '0x', acceptanceHash]);
    },

    submitWork: (formData) => api('/api/works', { method: 'POST', form: formData }),
    myWorks: () => api('/api/works/mine'),
    work: (id) => api(`/api/works/${id}`),
    shop: () => api('/api/works'),

    /** Registers the approved work in the registry and lists it, in one transaction. */
    async publishWork(id, { onStep } = {}) {
      step(onStep, 'load');
      const w = await api(`/api/works/${id}`);
      if (!w.publish) throw new KyokaError('not_approved', 'This work is not approved, or it is already published.');
      if (!w.publish.agreementId) throw new KyokaError('no_sale_license', 'You have no active sale license.');
      step(onStep, 'publish');
      await writeAndSync(cfg.market, MARKET, 'publish', [paramsFromJson(w.publish.params), w.publish.agreementId, BigInt(w.publish.price)]);
      return api(`/api/works/${id}`);
    },
    async setPrice(assetId, price) { return writeAndSync(cfg.market, MARKET, 'setPrice', [assetId, BigInt(price)]); },
    async delist(assetId) { return writeAndSync(cfg.market, MARKET, 'delist', [assetId]); },
    async setApprover(who, allowed) { return write(cfg.market, MARKET, 'setApprover', [who, allowed]); },
    isApprover: (who) => pub.readContract({ address: cfg.market, abi: MARKET, functionName: 'isApprover', args: [who] }),

    reviewQueue: () => api('/api/review'),
    /** Signs the typed data from the server with the wallet of the approver. */
    async approve(id) {
      needWallet();
      const w = (await api('/api/review')).find((x) => x.id === Number(id));
      if (!w) throw new KyokaError('not_pending', 'This work is not waiting for review.');
      const { domain, types, primaryType, message } = w.typedData;
      const data = JSON.stringify({
        domain, primaryType, message,
        types: { EIP712Domain: [
          { name: 'name', type: 'string' }, { name: 'version', type: 'string' },
          { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' },
        ], ...types },
      });
      let signature;
      try { signature = await provider.request({ method: 'eth_signTypedData_v4', params: [address, data] }); } catch (e) { throw toError(e); }
      return api(`/api/review/${id}/approve`, { method: 'POST', json: { signature } });
    },
    reject: (id, reason) => api(`/api/review/${id}/reject`, { method: 'POST', json: { reason } }),

    /** Pays from the wallet of the buyer. The allowance is the exact price, not unlimited. */
    async buy(id, { onStep } = {}) {
      needWallet();
      step(onStep, 'check');
      // The server hides a work that is not listed. A hidden work is not for sale.
      const w = await api(`/api/works/${id}`).catch((e) => { throw e.code === 'not_found' ? new KyokaError('not_active', 'This work is not for sale.') : e; });
      const [, price, , active] = await pub.readContract({ address: cfg.market, abi: MARKET, functionName: 'listings', args: [w.assetId] });
      if (!active) throw new KyokaError('not_active', 'This work is not for sale.');
      if (await pub.readContract({ address: cfg.market, abi: MARKET, functionName: 'purchased', args: [w.assetId, address] })) {
        throw new KyokaError('already_purchased', 'You already bought this work.');
      }
      const [balance, allowance] = await Promise.all([
        pub.readContract({ address: cfg.payToken.address, abi: TOKEN, functionName: 'balanceOf', args: [address] }),
        pub.readContract({ address: cfg.payToken.address, abi: TOKEN, functionName: 'allowance', args: [address, cfg.market] }),
      ]);
      if (balance < price) throw new KyokaError('insufficient_balance', 'You do not have enough USDSC.');
      if (allowance < price) {
        step(onStep, 'approve');
        await write(cfg.payToken.address, TOKEN, 'approve', [cfg.market, price]);
      }
      step(onStep, 'buy');
      await writeAndSync(cfg.market, MARKET, 'buy', [w.assetId, price]);
      return api(`/api/works/${id}`);
    },
    library: () => api('/api/library'),
    earnings: () => api('/api/earnings'),
    ledger: () => api('/api/ledger'),

    /** Mints 100 test USDSC to the user. Only when the token is the mock token. */
    async faucet() {
      if (!cfg.payToken.mintable) throw new KyokaError('not_mintable', 'This token has no faucet.');
      return write(cfg.payToken.address, TOKEN, 'mint', [address, FAUCET_AMOUNT]);
    },
  };
}
