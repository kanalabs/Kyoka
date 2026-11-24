// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Non-transferable membership. One token per address. No operator.
// ponytail: free self-mint. Upgrade path: a paid mint, or the IP's own token (the market takes any `balanceOf` contract).
contract KyokaMembership {
    mapping(address => uint256) public balanceOf; // 0 or 1

    event Joined(address indexed member);

    error AlreadyMember();

    function join() external {
        if (balanceOf[msg.sender] != 0) revert AlreadyMember();
        balanceOf[msg.sender] = 1;
        emit Joined(msg.sender);
    }
}
