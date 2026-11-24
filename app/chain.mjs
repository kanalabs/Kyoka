// Config, chain clients, and live chain reads.
import { readFileSync } from 'node:fs';
import { createPublicClient, http, getAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { chainOf, EXPLORERS } from './web/shared.js';

const root = new URL('../', import.meta.url);
const readJson = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const abiOf = (n) => readJson(`contracts/out/${n}.sol/${n}.json`).abi;

const env = process.env;
export const chainId = Number(env.CHAIN_ID ?? 31337);
export const publicUrl = (env.PUBLIC_URL ?? 'http://127.0.0.1:3000').replace(/\/$/, '');
export const origin = new URL(publicUrl).origin;
export const host = new URL(publicUrl).host;
export const rpcUrl = env.RPC_URL ?? 'http://127.0.0.1:8545';
export const port = Number(env.PORT ?? 3000);
export const bindHost = env.HOST ?? '127.0.0.1';
export const jpyPerUsd = Number(env.JPY_PER_USD ?? 150);
export const approverAccount = env.APPROVER_KEY ? privateKeyToAccount(env.APPROVER_KEY) : null;
export const explorerUrl = EXPLORERS[chainId] ?? null;

// DEPLOYMENT_FILE lets a second copy of the app use its own deployment (see dev.sh).
export const dep = env.DEPLOYMENT_FILE ? JSON.parse(readFileSync(env.DEPLOYMENT_FILE, 'utf8')) : readJson(`contracts/deployments/${chainId}.json`);
export const abis = {
  registry: abiOf('IPAssetRegistry'),
  market: abiOf('KyokaMarket'),
  membership: abiOf('KyokaMembership'),
  token: abiOf('MockUSDSC'),
};

export const chain = chainOf({ chainId, rpcUrl, explorerUrl });
export const pc = createPublicClient({ chain, transport: http(rpcUrl) });

const reader = (address, abi) => (functionName, args = []) => pc.readContract({ address, abi, functionName, args });
export const registry = reader(dep.registry, abis.registry);
export const market = reader(dep.market, abis.market);
export const membership = reader(dep.membership, abis.membership);
export const token = reader(dep.payToken, abis.token);

export const payToken = {
  address: dep.payToken,
  symbol: await token('symbol'),
  decimals: Number(await token('decimals')),
  mintable: (await token('name').catch(() => '')) === 'Mock USDSC',
};

export const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** Roles are read live. The IP asset can change owner. */
export async function rolesOf(address) {
  const [owner, isApprover] = await Promise.all([market('ipOwner'), market('isApprover', [address])]);
  const isIpOwner = same(owner, address);
  return { isIpOwner, isApprover, reviewer: isIpOwner || isApprover };
}

export const isMember = async (address) => (await membership('balanceOf', [address])) > 0n;

// ponytail: this pages through every agreement of the IP asset. It is slow after many thousand licenses.
// Upgrade path: an indexer that keeps the agreements of each holder.
/** The active license agreement ids of `address`: `{ personal, sale }`. */
export async function agreementsOf(address) {
  const out = { personal: null, sale: null };
  const total = await registry('agreementCountOf', [dep.ipAssetId]);
  for (let cursor = 0n; cursor < total;) {
    const [ids, next] = await registry('activeAgreementsOf', [dep.ipAssetId, address, cursor, 200n]);
    for (const id of ids) {
      if (!(await registry('isActiveAgreementHolder', [id, dep.ipAssetId, address]))) continue;
      const [, termsId] = await registry('agreementOf', [id]);
      if (same(termsId, dep.personalTermsId)) out.personal ??= id;
      if (same(termsId, dep.saleTermsId)) out.sale ??= id;
    }
    cursor = next;
  }
  return out;
}

export { getAddress };
