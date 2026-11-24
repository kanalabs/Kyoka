// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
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
    ASSET_TYPE_IMAGE
} from "erc-8432/interfaces/IPAssetTypes.sol";
import {KyokaMembership} from "../src/KyokaMembership.sol";
import {KyokaMarket} from "../src/KyokaMarket.sol";
import {MockUSDSC} from "../src/MockUSDSC.sol";

contract KyokaTest is Test {
    IPAssetRegistry reg;
    KyokaMembership mem;
    MockUSDSC usd;
    KyokaMarket market;

    uint256 constant IP_PK = 0xA11CE;
    uint256 constant APPROVER_PK = 0xA99;
    uint256 constant STRANGER_PK = 0xBAD;
    address ipOwner = vm.addr(IP_PK);
    address approver = vm.addr(APPROVER_PK);
    address creator = address(0xC1);
    address buyer = address(0xB1);
    address treasury = address(0x7EA);
    address stranger = address(0x5744);

    bytes32 ipId;
    bytes32 personalTerms;
    bytes32 saleTerms;
    bytes32 constant SALT = keccak256("work-1");
    bytes32 constant CONTENT = keccak256("work-1 bytes");
    bytes32 constant DOMAIN_TYPEHASH =
        keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 constant PARENTREF_TYPEHASH = keccak256("ParentRef(uint256 chainId,address registry,bytes32 assetId)");
    bytes32 constant AUTHOR_TYPEHASH = keccak256("Author(address author,uint256 shareNumerator)");
    bytes32 constant ASSET_DATA_TYPEHASH = keccak256(
        "AssetData(bytes32 assetType,uint8 tokenization,address tokenCollection,uint256 tokenId,bytes32 contentHash)"
    );
    bytes32 constant REGISTRATION_TYPEHASH = keccak256(
        "Registration(bytes32 salt,address registrant,address owner,bytes32 authorsHash,uint256 sharesDenominator,bytes32 assetDataHash,bytes32 metadataURIHash)"
    );
    bytes32 constant DERIVATION_TYPEHASH = keccak256(
        "Derivation(uint256 chainId,address registry,bytes32 assetId,bytes32 registrationHash,bytes32 parentsHash,bytes32 metadataHash)"
    );

    function setUp() public {
        reg = new IPAssetRegistry();
        mem = new KyokaMembership();
        usd = new MockUSDSC();

        vm.startPrank(ipOwner);
        Author[] memory a = new Author[](1);
        a[0] = Author(ipOwner, 1);
        ipId = reg.register(
            RegistrationParams({
                salt: keccak256("kyoka:moriusa"),
                owner: ipOwner,
                authors: a,
                sharesDenominator: 1,
                assetType: ASSET_TYPE_IMAGE,
                tokenization: AssetTokenization.NONE,
                tokenCollection: address(0),
                tokenId: 0,
                metadataURI: "http://x/ip.json",
                contentHash: keccak256("ip"),
                derivationAttestation: DerivationAttestation(new ParentRef[](0), address(0), "", "", bytes32(0))
            })
        );
        personalTerms = reg.registerTerms(_terms(false));
        saleTerms = reg.registerTerms(_terms(true));
        reg.attachTerms(ipId, personalTerms, "");
        reg.attachTerms(ipId, saleTerms, "");
        market = new KyokaMarket(address(reg), address(mem), address(usd), ipId, saleTerms, treasury, 2000, 1000);
        market.setApprover(approver, true);
        vm.stopPrank();

        usd.mint(buyer, 1_000_000_000);
        vm.prank(buyer);
        usd.approve(address(market), type(uint256).max);
    }

    // ---------------------------------------------------------------- helpers

    function _terms(bool sale) internal pure returns (LicenseTerms memory) {
        return LicenseTerms({
            expiry: 0,
            duration: 365 days,
            transferable: false,
            revocable: true,
            sublicensable: false,
            exclusive: false,
            jurisdictionScope: keccak256("JP"),
            rights: RightsSummary(
                sale ? Ternary.YES : Ternary.NO, Ternary.YES, Ternary.YES, sale ? FeeModel.USAGE_BASED : FeeModel.FREE
            ),
            uri: "",
            contentHash: bytes32(0),
            termsType: bytes32(0),
            rightsData: ""
        });
    }

    function _join(address who) internal {
        vm.prank(who);
        mem.join();
    }

    function _acquire(address who, bytes32 termsId) internal returns (bytes32 id) {
        vm.prank(who);
        id = reg.acquireAgreement(ipId, termsId, "", bytes32(0));
    }

    function _ready() internal returns (bytes32 agreementId) {
        _join(creator);
        agreementId = _acquire(creator, saleTerms);
    }

    function _params(address who, bytes32 salt, bytes32 content) internal pure returns (RegistrationParams memory p) {
        p.salt = salt;
        p.owner = who;
        p.authors = new Author[](1);
        p.authors[0] = Author(who, 1);
        p.sharesDenominator = 1;
        p.assetType = ASSET_TYPE_IMAGE;
        p.tokenization = AssetTokenization.NONE;
        p.metadataURI = "http://x/work.json";
        p.contentHash = content;
    }

    function _parent() internal view returns (ParentRef[] memory ps) {
        ps = new ParentRef[](1);
        ps[0] = ParentRef(block.chainid, address(reg), ipId);
    }

    /// Builds the EIP-712 digest exactly as the registry does. The registrant is the market.
    function _digest(RegistrationParams memory p, ParentRef[] memory parents, bytes memory metadata)
        internal
        view
        returns (bytes32 digest, bytes32 regHash)
    {
        bytes32[] memory ah = new bytes32[](p.authors.length);
        for (uint256 i; i < ah.length; ++i) {
            ah[i] = keccak256(abi.encode(AUTHOR_TYPEHASH, p.authors[i].author, p.authors[i].shareNumerator));
        }
        bytes32 assetData = keccak256(
            abi.encode(ASSET_DATA_TYPEHASH, p.assetType, uint8(p.tokenization), p.tokenCollection, p.tokenId, p.contentHash)
        );
        regHash = keccak256(
            abi.encode(
                REGISTRATION_TYPEHASH,
                p.salt,
                address(market),
                p.owner,
                keccak256(abi.encodePacked(ah)),
                p.sharesDenominator,
                assetData,
                keccak256(bytes(p.metadataURI))
            )
        );
        bytes32[] memory ph = new bytes32[](parents.length);
        for (uint256 i; i < ph.length; ++i) {
            ph[i] = keccak256(abi.encode(PARENTREF_TYPEHASH, parents[i].chainId, parents[i].registry, parents[i].assetId));
        }
        bytes32 assetId = keccak256(abi.encode(block.chainid, address(reg), address(market), p.salt));
        bytes32 structHash = keccak256(
            abi.encode(
                DERIVATION_TYPEHASH,
                block.chainid,
                address(reg),
                assetId,
                regHash,
                keccak256(abi.encodePacked(ph)),
                keccak256(metadata)
            )
        );
        bytes32 domain = keccak256(
            abi.encode(
                DOMAIN_TYPEHASH, keccak256("IPAssetRegistry"), keccak256("1"), block.chainid, address(reg)
            )
        );
        digest = keccak256(abi.encodePacked("\x19\x01", domain, structHash));
    }

    function _attest(uint256 pk, RegistrationParams memory p, ParentRef[] memory parents) internal view {
        (bytes32 digest, bytes32 regHash) = _digest(p, parents, "");
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        p.derivationAttestation = DerivationAttestation(parents, vm.addr(pk), abi.encodePacked(r, s, v), "", regHash);
    }

    function _signed(uint256 pk, address who) internal view returns (RegistrationParams memory p) {
        p = _params(who, SALT, CONTENT);
        _attest(pk, p, _parent());
    }

    function _publish(address who, RegistrationParams memory p, bytes32 agreementId, uint256 price)
        internal
        returns (bytes32)
    {
        vm.prank(who);
        return market.publish(p, agreementId, price);
    }

    function _listed(uint256 price) internal returns (bytes32 assetId, bytes32 agreementId) {
        agreementId = _ready();
        assetId = _publish(creator, _signed(IP_PK, creator), agreementId, price);
    }

    // ------------------------------------------------------------- happy path

    function test_HappyPath() public {
        _join(stranger);
        vm.prank(stranger);
        vm.expectRevert(KyokaMembership.AlreadyMember.selector);
        mem.join();

        bytes32 agreementId = _ready();
        bytes32 assetId = _publish(creator, _signed(IP_PK, creator), agreementId, 1000);
        assertEq(assetId, keccak256(abi.encode(block.chainid, address(reg), address(market), SALT)));

        (address c, uint256 price, bytes32 ag, bool active) = market.listings(assetId);
        assertEq(c, creator);
        assertEq(price, 1000);
        assertEq(ag, agreementId);
        assertTrue(active);

        assertEq(reg.ownerOf(assetId), creator);
        DerivationAttestation memory att = reg.derivationAttestationOf(assetId);
        assertEq(att.issuer, ipOwner);
        assertEq(att.parents.length, 1);
        assertEq(att.parents[0].assetId, ipId);
        assertEq(att.parents[0].registry, address(reg));
        assertEq(att.registrationHash != bytes32(0), true);
        (Author[] memory authors,) = reg.authorsOf(assetId);
        assertEq(authors[0].author, creator);

        vm.prank(buyer);
        market.buy(assetId, type(uint256).max);
        assertEq(usd.balanceOf(ipOwner), 200);
        assertEq(usd.balanceOf(creator), 700);
        assertEq(usd.balanceOf(treasury), 100);
        assertEq(usd.balanceOf(address(market)), 0);
        assertTrue(market.purchased(assetId, buyer));
    }

    function test_PublishWithApproverSignature() public {
        bytes32 agreementId = _ready();
        vm.expectEmit(true, true, true, true, address(market));
        emit KyokaMarket.Published(
            keccak256(abi.encode(block.chainid, address(reg), address(market), SALT)), creator, approver, 5, agreementId
        );
        _publish(creator, _signed(APPROVER_PK, creator), agreementId, 5);
    }

    function test_ApproverRemovedCannotApprove() public {
        bytes32 agreementId = _ready();
        vm.prank(ipOwner);
        market.setApprover(approver, false);
        RegistrationParams memory p = _signed(APPROVER_PK, creator);
        vm.expectRevert(KyokaMarket.NotApproved.selector);
        _publish(creator, p, agreementId, 5);
    }

    // ---------------------------------------------------------- publish rules

    function test_Publish_OwnerNotCaller() public {
        bytes32 ag = _ready();
        RegistrationParams memory p = _signed(IP_PK, stranger);
        vm.expectRevert(KyokaMarket.OwnerNotCaller.selector);
        _publish(creator, p, ag, 5);
    }

    function test_Publish_TokenizationNotNone() public {
        bytes32 ag = _ready();
        RegistrationParams memory p = _params(creator, SALT, CONTENT);
        p.tokenization = AssetTokenization.ERC721;
        _attest(IP_PK, p, _parent());
        vm.expectRevert(KyokaMarket.TokenizationNotNone.selector);
        _publish(creator, p, ag, 5);
    }

    function test_Publish_BadAuthors() public {
        bytes32 ag = _ready();
        RegistrationParams memory p = _params(creator, SALT, CONTENT);
        p.authors = new Author[](0);
        _attest(IP_PK, p, _parent());
        vm.expectRevert(KyokaMarket.BadAuthors.selector);
        _publish(creator, p, ag, 5);

        p = _params(creator, SALT, CONTENT);
        p.authors = new Author[](2);
        p.authors[0] = Author(creator, 1);
        p.authors[1] = Author(stranger, 1);
        p.sharesDenominator = 2;
        _attest(IP_PK, p, _parent());
        vm.expectRevert(KyokaMarket.BadAuthors.selector);
        _publish(creator, p, ag, 5);

        p = _params(creator, SALT, CONTENT);
        p.authors[0] = Author(stranger, 1);
        _attest(IP_PK, p, _parent());
        vm.expectRevert(KyokaMarket.BadAuthors.selector);
        _publish(creator, p, ag, 5);

        p = _params(creator, SALT, CONTENT);
        p.authors[0] = Author(creator, 2);
        p.sharesDenominator = 2;
        _attest(IP_PK, p, _parent());
        vm.expectRevert(KyokaMarket.BadAuthors.selector);
        _publish(creator, p, ag, 5);
    }

    function test_Publish_SignerNotApproved() public {
        bytes32 ag = _ready();
        RegistrationParams memory p = _signed(STRANGER_PK, creator);
        vm.expectRevert(KyokaMarket.NotApproved.selector);
        _publish(creator, p, ag, 5);
    }

    function test_Publish_NoAttestation() public {
        bytes32 ag = _ready();
        RegistrationParams memory p = _params(creator, SALT, CONTENT);
        vm.expectRevert(KyokaMarket.NotApproved.selector);
        _publish(creator, p, ag, 5);
    }

    function test_Publish_BadParent() public {
        bytes32 ag = _ready();
        ParentRef[] memory none = new ParentRef[](0);
        ParentRef[] memory two = new ParentRef[](2);
        two[0] = _parent()[0];
        two[1] = _parent()[0];
        ParentRef[] memory otherAsset = _parent();
        otherAsset[0].assetId = keccak256("other");
        ParentRef[] memory otherReg = _parent();
        otherReg[0].registry = address(0x1234);
        ParentRef[] memory otherChain = _parent();
        otherChain[0].chainId = 1;
        ParentRef[][5] memory cases = [none, two, otherAsset, otherReg, otherChain];
        for (uint256 i; i < cases.length; ++i) {
            RegistrationParams memory p = _params(creator, SALT, CONTENT);
            _attest(IP_PK, p, cases[i]);
            vm.expectRevert(KyokaMarket.BadParent.selector);
            _publish(creator, p, ag, 5);
        }
    }

    function test_Publish_NotMember() public {
        bytes32 ag = _acquire(creator, saleTerms);
        RegistrationParams memory p = _signed(IP_PK, creator);
        vm.expectRevert(KyokaMarket.NotMember.selector);
        _publish(creator, p, ag, 5);
    }

    function test_Publish_NoActiveLicense() public {
        _join(creator);
        RegistrationParams memory p = _signed(IP_PK, creator);
        vm.expectRevert(KyokaMarket.NoActiveLicense.selector);
        _publish(creator, p, keccak256("none"), 5);

        // The agreement belongs to another party.
        bytes32 ag = _acquire(stranger, saleTerms);
        vm.expectRevert(KyokaMarket.NoActiveLicense.selector);
        _publish(creator, p, ag, 5);

        // The IP owner revoked the agreement.
        bytes32 ag2 = _acquire(creator, saleTerms);
        vm.prank(ipOwner);
        reg.revokeAgreement(ag2, "x");
        vm.expectRevert(KyokaMarket.NoActiveLicense.selector);
        _publish(creator, p, ag2, 5);
    }

    function test_Publish_PersonalTermsRejected() public {
        _join(creator);
        bytes32 ag = _acquire(creator, personalTerms);
        RegistrationParams memory p = _signed(IP_PK, creator);
        vm.expectRevert(KyokaMarket.WrongTerms.selector);
        _publish(creator, p, ag, 5);
    }

    function test_Publish_ZeroPrice() public {
        bytes32 ag = _ready();
        RegistrationParams memory p = _signed(IP_PK, creator);
        vm.expectRevert(KyokaMarket.ZeroPrice.selector);
        _publish(creator, p, ag, 0);
    }

    function test_Publish_SignatureForOtherCreatorFails() public {
        _join(stranger);
        bytes32 ag2 = _acquire(stranger, saleTerms);
        // The IP owner approved this work for `creator`. `stranger` reuses the signature with own owner and author.
        RegistrationParams memory p = _signed(IP_PK, creator);
        p.owner = stranger;
        p.authors[0] = Author(stranger, 1);
        vm.expectRevert(IPAssetRegistry.BadDerivationSignature.selector);
        _publish(stranger, p, ag2, 5);
    }

    function test_Publish_SignatureForOtherContentFails() public {
        bytes32 ag = _ready();
        RegistrationParams memory p = _signed(IP_PK, creator);
        p.contentHash = keccak256("other bytes");
        vm.expectRevert(IPAssetRegistry.BadDerivationSignature.selector);
        _publish(creator, p, ag, 5);
    }

    function test_Publish_ForgedIssuerFails() public {
        bytes32 ag = _ready();
        RegistrationParams memory p = _signed(STRANGER_PK, creator);
        p.derivationAttestation.issuer = ipOwner; // claims the IP owner, signed by a stranger
        vm.expectRevert(IPAssetRegistry.BadDerivationSignature.selector);
        _publish(creator, p, ag, 5);
    }

    function test_Publish_SameWorkTwiceFails() public {
        (, bytes32 ag) = _listed(5);
        RegistrationParams memory p = _signed(IP_PK, creator);
        vm.expectRevert(IPAssetRegistry.AlreadyExists.selector);
        _publish(creator, p, ag, 5);
    }

    // -------------------------------------------------------------------- buy

    function test_Buy_NotListed() public {
        vm.prank(buyer);
        vm.expectRevert(KyokaMarket.NotActive.selector);
        market.buy(keccak256("none"), type(uint256).max);
    }

    function test_Buy_Delisted() public {
        (bytes32 id,) = _listed(100);
        vm.prank(creator);
        market.delist(id);
        vm.prank(buyer);
        vm.expectRevert(KyokaMarket.NotActive.selector);
        market.buy(id, type(uint256).max);
    }

    function test_Buy_AlreadyPurchased() public {
        (bytes32 id,) = _listed(100);
        vm.startPrank(buyer);
        market.buy(id, type(uint256).max);
        vm.expectRevert(KyokaMarket.AlreadyPurchased.selector);
        market.buy(id, type(uint256).max);
        vm.stopPrank();
    }

    function test_Buy_NoAllowance() public {
        (bytes32 id,) = _listed(100);
        vm.prank(buyer);
        usd.approve(address(market), 0);
        vm.prank(buyer);
        vm.expectRevert();
        market.buy(id, type(uint256).max);
        assertFalse(market.purchased(id, buyer));
    }

    function test_Buy_AfterLicenseRevoked() public {
        (bytes32 id, bytes32 ag) = _listed(100);
        vm.prank(ipOwner);
        reg.revokeAgreement(ag, "policy");
        vm.prank(buyer);
        vm.expectRevert(KyokaMarket.LicenseInactive.selector);
        market.buy(id, type(uint256).max);
    }

    function test_Buy_PriceAboveMax() public {
        (bytes32 id,) = _listed(100);
        vm.prank(creator);
        market.setPrice(id, 101);
        vm.prank(buyer);
        vm.expectRevert(KyokaMarket.PriceAboveMax.selector);
        market.buy(id, 100);
    }

    function test_SetAgreement_RestoresSalesAfterRevoke() public {
        (bytes32 id, bytes32 ag) = _listed(100);
        vm.prank(ipOwner);
        reg.revokeAgreement(ag, "policy");
        vm.prank(creator);
        vm.expectRevert(KyokaMarket.NoActiveLicense.selector);
        market.setAgreement(id, ag);
        bytes32 fresh = _acquire(creator, saleTerms);
        vm.prank(stranger);
        vm.expectRevert(KyokaMarket.NotCreator.selector);
        market.setAgreement(id, fresh);
        vm.prank(creator);
        market.setAgreement(id, fresh);
        vm.prank(buyer);
        market.buy(id, 100);
        assertTrue(market.purchased(id, buyer));
    }

    function test_SetPrice() public {
        (bytes32 id,) = _listed(100);
        vm.prank(stranger);
        vm.expectRevert(KyokaMarket.NotCreator.selector);
        market.setPrice(id, 7);
        vm.startPrank(creator);
        vm.expectRevert(KyokaMarket.ZeroPrice.selector);
        market.setPrice(id, 0);
        market.setPrice(id, 7);
        market.delist(id);
        vm.expectRevert(KyokaMarket.NotActive.selector);
        market.setPrice(id, 8);
        vm.stopPrank();
        (, uint256 price,,) = market.listings(id);
        assertEq(price, 7);
    }

    // ----------------------------------------------------------------- delist

    function _delistBy(address who) internal {
        (bytes32 id,) = _listed(100);
        vm.prank(who);
        market.delist(id);
        (,,, bool active) = market.listings(id);
        assertFalse(active);
        vm.prank(creator);
        vm.expectRevert(KyokaMarket.NotActive.selector);
        market.delist(id);
    }

    function test_Delist_ByCreator() public {
        _delistBy(creator);
    }

    function test_Delist_ByIpOwner() public {
        _delistBy(ipOwner);
    }

    function test_Delist_ByApprover() public {
        _delistBy(approver);
    }

    function test_Delist_Stranger() public {
        (bytes32 id,) = _listed(100);
        vm.prank(stranger);
        vm.expectRevert(KyokaMarket.NotAllowed.selector);
        market.delist(id);
    }

    // ------------------------------------------------------------ setApprover

    function test_SetApprover_Stranger() public {
        vm.prank(stranger);
        vm.expectRevert(KyokaMarket.NotIpOwner.selector);
        market.setApprover(stranger, true);
    }

    function test_SetApprover_ZeroAddress() public {
        vm.prank(ipOwner);
        vm.expectRevert(KyokaMarket.ZeroAddress.selector);
        market.setApprover(address(0), true);
    }

    // ------------------------------------------------------------ constructor

    function test_Constructor_Reverts() public {
        address r = address(reg);
        vm.expectRevert(KyokaMarket.ZeroAddress.selector);
        new KyokaMarket(address(0), address(mem), address(usd), ipId, saleTerms, treasury, 1, 1);
        vm.expectRevert(KyokaMarket.ZeroAddress.selector);
        new KyokaMarket(r, address(0), address(usd), ipId, saleTerms, treasury, 1, 1);
        vm.expectRevert(KyokaMarket.ZeroAddress.selector);
        new KyokaMarket(r, address(mem), address(0), ipId, saleTerms, treasury, 1, 1);
        vm.expectRevert(KyokaMarket.ZeroAddress.selector);
        new KyokaMarket(r, address(mem), address(usd), ipId, saleTerms, address(0), 1, 1);
        vm.expectRevert(KyokaMarket.BadBps.selector);
        new KyokaMarket(r, address(mem), address(usd), ipId, saleTerms, treasury, 9000, 1001);
        vm.expectRevert(KyokaMarket.NoIpOwner.selector);
        new KyokaMarket(r, address(mem), address(usd), keccak256("unknown"), saleTerms, treasury, 1, 1);
    }

    function test_IpOwnerIsReadLive() public {
        (bytes32 id,) = _listed(100);
        vm.prank(ipOwner);
        reg.transferOwnership(ipId, stranger);
        assertEq(market.ipOwner(), stranger);
        vm.prank(buyer);
        market.buy(id, type(uint256).max);
        assertEq(usd.balanceOf(stranger), 20);
        assertEq(usd.balanceOf(ipOwner), 0);
    }

    // ------------------------------------------------------------------- fuzz

    function testFuzz_SplitSumsToPrice(uint256 price) public {
        price = bound(price, 1, type(uint128).max);
        (bytes32 id,) = _listed(price);
        usd.mint(buyer, price);
        uint256 before = usd.balanceOf(buyer);
        vm.prank(buyer);
        market.buy(id, type(uint256).max);
        uint256 total = usd.balanceOf(ipOwner) + usd.balanceOf(creator) + usd.balanceOf(treasury);
        assertEq(total, price);
        assertEq(before - usd.balanceOf(buyer), price);
        assertEq(usd.balanceOf(address(market)), 0);
    }
}
