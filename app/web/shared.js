// Pure code. The server and the browser client both import this file.
// It builds the ERC-8432 derivation attestation that the IP owner or an approver signs.
import { keccak256, encodeAbiParameters, concat, stringToHex, zeroAddress, defineChain } from 'viem';

const enc = (types, values) => encodeAbiParameters(types.map((type) => ({ type })), values);
const th = (s) => keccak256(stringToHex(s));
const AUTHOR = th('Author(address author,uint256 shareNumerator)');
const ASSET_DATA = th('AssetData(bytes32 assetType,uint8 tokenization,address tokenCollection,uint256 tokenId,bytes32 contentHash)');
const REGISTRATION = th('Registration(bytes32 salt,address registrant,address owner,bytes32 authorsHash,uint256 sharesDenominator,bytes32 assetDataHash,bytes32 metadataURIHash)');
const PARENT_REF = th('ParentRef(uint256 chainId,address registry,bytes32 assetId)');
export const ASSET_TYPE_IMAGE = th('image');

export const CATEGORIES = ['fan_art', 'sticker', 'wallpaper', 'icon'];
export const LIMITS = { maxBytes: 10 * 1024 * 1024, minPx: 256, maxPx: 8192, minPrice: 100000n, maxPrice: 1000000000n };

export const EXPLORERS = { 1946: 'https://soneium-minato.blockscout.com' };

export function chainOf({ chainId, rpcUrl, explorerUrl }) {
  return defineChain({
    id: chainId,
    name: chainId === 31337 ? 'Local' : chainId === 1946 ? 'Soneium Minato' : `Chain ${chainId}`,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
    ...(explorerUrl && { blockExplorers: { default: { name: 'Explorer', url: explorerUrl } } }),
  });
}

/** Canonical ERC-8432 reference string for an asset. Same form as IpRef.encodeAsset in Solidity. */
export const ipid = (chainId, registry, assetId) =>
  `ipid:${chainId}:${registry.toLowerCase()}/${assetId.toLowerCase()}`;

export const assetIdOf = ({ chainId, registry, market, salt }) =>
  keccak256(enc(['uint256', 'address', 'address', 'bytes32'], [BigInt(chainId), registry, market, salt]));

/** The `RegistrationParams` without the attestation. The salt is the content hash. */
export function registrationParams({ creator, contentHash, metadataURI }) {
  return {
    salt: contentHash,
    owner: creator,
    authors: [{ author: creator, shareNumerator: 1n }],
    sharesDenominator: 1n,
    assetType: ASSET_TYPE_IMAGE,
    tokenization: 0,
    tokenCollection: zeroAddress,
    tokenId: 0n,
    metadataURI,
    contentHash,
  };
}

/** Typed data (EIP-712) for the approver to sign, plus the hash that the attestation carries. */
export function derivation({ chainId, registry, market, ipAssetId, params }) {
  const authorsHash = keccak256(concat(params.authors.map((a) =>
    keccak256(enc(['bytes32', 'address', 'uint256'], [AUTHOR, a.author, a.shareNumerator])))));
  const assetDataHash = keccak256(enc(
    ['bytes32', 'bytes32', 'uint8', 'address', 'uint256', 'bytes32'],
    [ASSET_DATA, params.assetType, params.tokenization, params.tokenCollection, params.tokenId, params.contentHash]));
  const registrationHash = keccak256(enc(
    ['bytes32', 'bytes32', 'address', 'address', 'bytes32', 'uint256', 'bytes32', 'bytes32'],
    [REGISTRATION, params.salt, market, params.owner, authorsHash, params.sharesDenominator, assetDataHash,
      keccak256(stringToHex(params.metadataURI))]));
  const parent = { chainId: BigInt(chainId), registry, assetId: ipAssetId };
  const parentsHash = keccak256(concat([keccak256(enc(['bytes32', 'uint256', 'address', 'bytes32'],
    [PARENT_REF, parent.chainId, parent.registry, parent.assetId]))]));
  return {
    registrationHash,
    parent,
    typedData: {
      domain: { name: 'IPAssetRegistry', version: '1', chainId: Number(chainId), verifyingContract: registry },
      types: {
        Derivation: [
          { name: 'chainId', type: 'uint256' },
          { name: 'registry', type: 'address' },
          { name: 'assetId', type: 'bytes32' },
          { name: 'registrationHash', type: 'bytes32' },
          { name: 'parentsHash', type: 'bytes32' },
          { name: 'metadataHash', type: 'bytes32' },
        ],
      },
      primaryType: 'Derivation',
      message: {
        chainId: BigInt(chainId),
        registry,
        assetId: assetIdOf({ chainId, registry, market, salt: params.salt }),
        registrationHash,
        parentsHash,
        metadataHash: keccak256('0x'), // empty metadata
      },
    },
  };
}

export const attested = (params, { parent, registrationHash }, issuer, signature) => ({
  ...params,
  derivationAttestation: { parents: [parent], issuer, signature, metadata: '0x', registrationHash },
});

/** bigint to string, so that JSON can carry the value. */
export const jsonSafe = (v) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x)));

/** The reverse of `jsonSafe` for `RegistrationParams`. */
export function paramsFromJson(p) {
  const a = p.derivationAttestation;
  return {
    ...p,
    authors: p.authors.map((x) => ({ author: x.author, shareNumerator: BigInt(x.shareNumerator) })),
    sharesDenominator: BigInt(p.sharesDenominator),
    tokenId: BigInt(p.tokenId),
    derivationAttestation: { ...a, parents: a.parents.map((x) => ({ ...x, chainId: BigInt(x.chainId) })) },
  };
}
