// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Test stablecoin for the local chain. Anyone can mint.
// ponytail: this replaces USDSC. Upgrade path: pass the real USDSC address to KyokaRegistry.
contract MockUSDSC {
    string public constant name = "Mock USDSC";
    string public constant symbol = "USDSC";
    uint8 public constant decimals = 6;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    function mint(address to, uint256 value) external {
        balanceOf[to] += value;
        emit Transfer(address(0), to, value);
    }

    function approve(address spender, uint256 value) external returns (bool) {
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function transfer(address to, uint256 value) external returns (bool) {
        return _move(msg.sender, to, value);
    }

    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        allowance[from][msg.sender] -= value; // underflow reverts
        return _move(from, to, value);
    }

    function _move(address from, address to, uint256 value) private returns (bool) {
        balanceOf[from] -= value; // underflow reverts
        balanceOf[to] += value;
        emit Transfer(from, to, value);
        return true;
    }
}
