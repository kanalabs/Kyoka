// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";
import {IPAssetRegistry} from "erc-8432/IPAssetRegistry.sol";
import {
    AssetTokenization,
    Author,
    DerivationAttestation,
    ParentRef,
    RegistrationParams,
    LicenseTerms,
    RightsSummary,
    Ternary,
    FeeModel,
    ASSET_TYPE_IMAGE,
    TERMS_TYPE_GENERIC_V1
} from "erc-8432/interfaces/IPAssetTypes.sol";
import {KyokaMembership} from "../src/KyokaMembership.sol";
import {KyokaMarket} from "../src/KyokaMarket.sol";
import {MockUSDSC} from "../src/MockUSDSC.sol";

/// @notice Deploys the registry, membership, pay token, IP asset, terms, and market.
/// Env: DEPLOYER_KEY (required), IP_OWNER_KEY, PAY_TOKEN, PUBLIC_URL, APPROVER, IP_OWNER_BPS, PLATFORM_BPS.
contract Deploy is Script {
    struct GenericRights {
        bool commercialUse;
        bool derivativesAllowed;
        bool attributionRequired;
        string attributionTemplate;
    }

    struct Out {
        IPAssetRegistry registry;
        KyokaMembership membership;
        address payToken;
        bytes32 ipAssetId;
        bytes32 personalTermsId;
        bytes32 saleTermsId;
        address ipOwner;
        address treasury;
        uint16 ipOwnerBps;
        uint16 platformBps;
        KyokaMarket market;
        uint256 deployBlock;
    }

    function run() external {
        uint256 deployerKey = vm.envUint("DEPLOYER_KEY");
        uint256 ipOwnerKey = vm.envOr("IP_OWNER_KEY", deployerKey);
        address payTokenEnv = vm.envOr("PAY_TOKEN", address(0));
        string memory url = vm.envOr("PUBLIC_URL", string("http://127.0.0.1:3000"));
        address approver = vm.envOr("APPROVER", address(0));

        Out memory o;
        o.treasury = vm.addr(deployerKey);
        o.ipOwner = vm.addr(ipOwnerKey);
        o.ipOwnerBps = uint16(vm.envOr("IP_OWNER_BPS", uint256(2000)));
        o.platformBps = uint16(vm.envOr("PLATFORM_BPS", uint256(1000)));
        o.deployBlock = block.number; // block before the first transaction: a safe start for log scans

        vm.startBroadcast(deployerKey);
        o.registry = new IPAssetRegistry();
        o.membership = new KyokaMembership();
        o.payToken = payTokenEnv == address(0) ? address(new MockUSDSC()) : payTokenEnv;
        vm.stopBroadcast();

        vm.startBroadcast(ipOwnerKey);
        o.ipAssetId = _registerIp(o, url);
        o.personalTermsId = _registerTerms(o, url, "/legal/personal-v1.txt", "legal/personal-v1.txt", false);
        o.saleTermsId = _registerTerms(o, url, "/legal/sale-v1.txt", "legal/sale-v1.txt", true);
        o.registry.attachTerms(o.ipAssetId, o.personalTermsId, "");
        o.registry.attachTerms(o.ipAssetId, o.saleTermsId, "");
        o.market = new KyokaMarket(
            address(o.registry),
            address(o.membership),
            o.payToken,
            o.ipAssetId,
            o.saleTermsId,
            o.treasury,
            o.ipOwnerBps,
            o.platformBps
        );
        if (approver != address(0)) o.market.setApprover(approver, true);
        vm.stopBroadcast();

        _write(o);
    }

    function _registerIp(Out memory o, string memory url) private returns (bytes32) {
        Author[] memory authors = new Author[](1);
        authors[0] = Author(o.ipOwner, 1);
        RegistrationParams memory p = RegistrationParams({
            salt: keccak256("kyoka:moriusa"),
            owner: o.ipOwner,
            authors: authors,
            sharesDenominator: 1,
            assetType: ASSET_TYPE_IMAGE,
            tokenization: AssetTokenization.NONE,
            tokenCollection: address(0),
            tokenId: 0,
            metadataURI: string.concat(url, "/ip/moriusa.json"),
            contentHash: keccak256(bytes(vm.readFile("ip/moriusa.json"))),
            derivationAttestation: DerivationAttestation(new ParentRef[](0), address(0), "", "", bytes32(0))
        });
        return o.registry.register(p);
    }

    function _registerTerms(
        Out memory o,
        string memory url,
        string memory uriPath,
        string memory filePath,
        bool sale
    ) private returns (bytes32) {
        LicenseTerms memory t = LicenseTerms({
            expiry: 0,
            duration: 365 days,
            transferable: false,
            revocable: true,
            sublicensable: false,
            exclusive: false,
            jurisdictionScope: keccak256("JP"),
            rights: RightsSummary(
                sale ? Ternary.YES : Ternary.NO,
                Ternary.YES,
                Ternary.YES,
                sale ? FeeModel.USAGE_BASED : FeeModel.FREE
            ),
            uri: string.concat(url, uriPath),
            contentHash: keccak256(bytes(vm.readFile(filePath))),
            termsType: TERMS_TYPE_GENERIC_V1,
            rightsData: abi.encode(GenericRights(sale, true, true, "{authorName}, fan work of Moriusa ({licenseName})"))
        });
        return o.registry.registerTerms(t);
    }

    function _write(Out memory o) private {
        string memory k = "deploy";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeAddress(k, "registry", address(o.registry));
        vm.serializeAddress(k, "membership", address(o.membership));
        vm.serializeAddress(k, "payToken", o.payToken);
        vm.serializeAddress(k, "market", address(o.market));
        vm.serializeBytes32(k, "ipAssetId", o.ipAssetId);
        vm.serializeBytes32(k, "personalTermsId", o.personalTermsId);
        vm.serializeBytes32(k, "saleTermsId", o.saleTermsId);
        vm.serializeAddress(k, "ipOwner", o.ipOwner);
        vm.serializeAddress(k, "treasury", o.treasury);
        vm.serializeUint(k, "ipOwnerBps", o.ipOwnerBps);
        vm.serializeUint(k, "platformBps", o.platformBps);
        string memory json = vm.serializeUint(k, "deployBlock", o.deployBlock);
        vm.writeJson(json, string.concat("deployments/", vm.toString(block.chainid), ".json"));
    }
}
