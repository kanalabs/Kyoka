// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IIPAssetRegistry} from "erc-8432/interfaces/IIPAssetRegistry.sol";
import {
    RegistrationParams,
    AssetTokenization,
    ParentRef
} from "erc-8432/interfaces/IPAssetTypes.sol";

interface IBalanceOf {
    function balanceOf(address account) external view returns (uint256);
}

interface IERC20Min {
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

/// @notice Membership gate, approval check, sale, and royalty split for fan works.
/// The ERC-8432 registry holds the IP records. This contract holds no funds.
contract KyokaMarket {
    struct Listing {
        address creator;
        uint256 price;
        bytes32 agreementId;
        bool active;
    }

    IIPAssetRegistry public immutable registry;
    address public immutable membership;
    address public immutable payToken;
    bytes32 public immutable ipAssetId;
    bytes32 public immutable saleTermsId;
    address public immutable treasury;
    uint16 public immutable ipOwnerBps;
    uint16 public immutable platformBps;

    mapping(address => bool) public isApprover;
    mapping(bytes32 => Listing) public listings;
    mapping(bytes32 => mapping(address => bool)) public purchased;

    event ApproverSet(address indexed approver, bool allowed);
    event Published(
        bytes32 indexed assetId,
        address indexed creator,
        address indexed approvedBy,
        uint256 price,
        bytes32 agreementId
    );
    event PriceSet(bytes32 indexed assetId, uint256 price);
    event AgreementSet(bytes32 indexed assetId, bytes32 agreementId);
    event Delisted(bytes32 indexed assetId, address indexed by);
    event Sold(
        bytes32 indexed assetId,
        address indexed buyer,
        address indexed creator,
        uint256 price,
        uint256 ipOwnerShare,
        uint256 creatorShare,
        uint256 platformShare
    );

    error ZeroAddress();
    error BadBps();
    error NoIpOwner();
    error NotIpOwner();
    error OwnerNotCaller();
    error TokenizationNotNone();
    error BadAuthors();
    error NotApproved();
    error BadParent();
    error NotMember();
    error NoActiveLicense();
    error WrongTerms();
    error ZeroPrice();
    error NotCreator();
    error NotAllowed();
    error NotActive();
    error AlreadyPurchased();
    error LicenseInactive();
    error TransferFailed();
    error PriceAboveMax();

    constructor(
        address registry_,
        address membership_,
        address payToken_,
        bytes32 ipAssetId_,
        bytes32 saleTermsId_,
        address treasury_,
        uint16 ipOwnerBps_,
        uint16 platformBps_
    ) {
        if (
            registry_ == address(0) || membership_ == address(0) || payToken_ == address(0)
                || treasury_ == address(0)
        ) revert ZeroAddress();
        if (uint256(ipOwnerBps_) + platformBps_ > 10000) revert BadBps();
        if (IIPAssetRegistry(registry_).ownerOf(ipAssetId_) == address(0)) revert NoIpOwner();
        registry = IIPAssetRegistry(registry_);
        membership = membership_;
        payToken = payToken_;
        ipAssetId = ipAssetId_;
        saleTermsId = saleTermsId_;
        treasury = treasury_;
        ipOwnerBps = ipOwnerBps_;
        platformBps = platformBps_;
    }

    /// @dev Read live. If the IP owner transfers the IP asset, the new owner gets the share.
    function ipOwner() public view returns (address) {
        return registry.ownerOf(ipAssetId);
    }

    function setApprover(address approver, bool allowed) external {
        if (msg.sender != ipOwner()) revert NotIpOwner();
        if (approver == address(0)) revert ZeroAddress(); // address(0) as issuer means "no attestation"
        isApprover[approver] = allowed;
        emit ApproverSet(approver, allowed);
    }

    // ponytail: the price is not part of the approval signature. Upgrade path: put the price in the attestation `metadata` and check it here.
    function publish(RegistrationParams calldata params, bytes32 agreementId, uint256 price)
        external
        returns (bytes32 assetId)
    {
        if (params.owner != msg.sender) revert OwnerNotCaller();
        if (params.tokenization != AssetTokenization.NONE) revert TokenizationNotNone();
        if (
            params.authors.length != 1 || params.authors[0].author != msg.sender
                || params.authors[0].shareNumerator != 1 || params.sharesDenominator != 1
        ) revert BadAuthors();

        address issuer = params.derivationAttestation.issuer;
        if (issuer != ipOwner() && !isApprover[issuer]) revert NotApproved();

        ParentRef[] calldata parents = params.derivationAttestation.parents;
        if (
            parents.length != 1 || parents[0].chainId != block.chainid
                || parents[0].registry != address(registry) || parents[0].assetId != ipAssetId
        ) revert BadParent();

        if (IBalanceOf(membership).balanceOf(msg.sender) == 0) revert NotMember();
        _requireSaleLicense(agreementId);
        if (price == 0) revert ZeroPrice();

        assetId = registry.register(params); // the registry verifies the signature
        listings[assetId] = Listing(msg.sender, price, agreementId, true);
        emit Published(assetId, msg.sender, issuer, price, agreementId);
    }

    function setPrice(bytes32 assetId, uint256 price) external {
        Listing storage l = listings[assetId];
        if (msg.sender != l.creator) revert NotCreator();
        if (!l.active) revert NotActive();
        if (price == 0) revert ZeroPrice();
        l.price = price;
        emit PriceSet(assetId, price);
    }

    /// @notice Points a listing at a new license. Use it after a license expires and the creator gets a new one.
    function setAgreement(bytes32 assetId, bytes32 agreementId) external {
        Listing storage l = listings[assetId];
        if (msg.sender != l.creator) revert NotCreator();
        if (!l.active) revert NotActive();
        _requireSaleLicense(agreementId);
        l.agreementId = agreementId;
        emit AgreementSet(assetId, agreementId);
    }

    function _requireSaleLicense(bytes32 agreementId) private view {
        if (!registry.isActiveAgreementHolder(agreementId, ipAssetId, msg.sender)) {
            revert NoActiveLicense();
        }
        (, bytes32 termsId,,,,,,,,) = registry.agreementOf(agreementId);
        if (termsId != saleTermsId) revert WrongTerms();
    }

    // ponytail: delist is final. Upgrade path: a relist call that needs a new approval.
    function delist(bytes32 assetId) external {
        Listing storage l = listings[assetId];
        if (!l.active) revert NotActive();
        if (msg.sender != l.creator && msg.sender != ipOwner() && !isApprover[msg.sender]) {
            revert NotAllowed();
        }
        l.active = false;
        emit Delisted(assetId, msg.sender);
    }

    // ponytail: payees get a push payment. A payee that the token blocks (for example a blocklisted address) stops the sale. Upgrade path: pull payments.
    // ponytail: the token must return true. Upgrade path: a safeTransferFrom helper for tokens that return nothing.
    // ponytail: a creator who transfers the asset in the registry is still the payee. Upgrade path: pay the live registry owner.
    /// @param maxPrice The highest price that the buyer accepts. It protects the buyer from a price change before the transaction lands.
    function buy(bytes32 assetId, uint256 maxPrice) external {
        Listing memory l = listings[assetId];
        if (!l.active) revert NotActive();
        if (l.price > maxPrice) revert PriceAboveMax();
        if (purchased[assetId][msg.sender]) revert AlreadyPurchased();
        if (!registry.isActiveAgreementHolder(l.agreementId, ipAssetId, l.creator)) {
            revert LicenseInactive();
        }
        purchased[assetId][msg.sender] = true;

        uint256 ipOwnerShare = l.price * ipOwnerBps / 10000;
        uint256 platformShare = l.price * platformBps / 10000;
        uint256 creatorShare = l.price - ipOwnerShare - platformShare;
        _pay(msg.sender, ipOwner(), ipOwnerShare);
        _pay(msg.sender, l.creator, creatorShare);
        _pay(msg.sender, treasury, platformShare);
        emit Sold(assetId, msg.sender, l.creator, l.price, ipOwnerShare, creatorShare, platformShare);
    }

    function _pay(address from, address to, uint256 value) private {
        if (!IERC20Min(payToken).transferFrom(from, to, value)) revert TransferFailed();
    }
}
