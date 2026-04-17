// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/**
 * @title MultiSigWallet
 * @notice A 2-of-3 multi-signature wallet supporting proposal, approval,
 *         revocation, and execution of ETH transactions.
 */
contract MultiSigWallet {
    // ──────────────────────────── Types ────────────────────────────────
    struct Transaction {
        address to;
        uint256 value;
        bytes data;
        bool executed;
        uint256 approvalCount;
    }

    // ──────────────────────────── Constants ────────────────────────────
    uint256 public constant REQUIRED_APPROVALS = 2;
    uint256 public constant OWNER_COUNT = 3;

    // ──────────────────────────── State ────────────────────────────────
    address[3] public owners;
    mapping(address => bool) public isOwner;

    Transaction[] public transactions;
    // txIndex => owner => hasApproved
    mapping(uint256 => mapping(address => bool)) public hasApproved;

    // ──────────────────────────── Events ───────────────────────────────
    event Proposed(
        uint256 indexed txIndex,
        address indexed proposer,
        address indexed to,
        uint256 value,
        bytes data
    );
    event Approved(uint256 indexed txIndex, address indexed owner);
    event Revoked(uint256 indexed txIndex, address indexed owner);
    event Executed(uint256 indexed txIndex, address indexed executor);

    // ──────────────────────────── Errors ───────────────────────────────
    error NotOwner();
    error TxDoesNotExist(uint256 txIndex);
    error TxAlreadyExecuted(uint256 txIndex);
    error AlreadyApproved(uint256 txIndex);
    error NotApproved(uint256 txIndex);
    error InsufficientApprovals(uint256 txIndex, uint256 current, uint256 required);
    error ExecutionFailed(uint256 txIndex);
    error InvalidOwners();
    error DuplicateOwner(address owner);

    // ──────────────────────────── Modifiers ────────────────────────────
    modifier onlyOwner() {
        if (!isOwner[msg.sender]) revert NotOwner();
        _;
    }

    modifier txExists(uint256 _txIndex) {
        if (_txIndex >= transactions.length) revert TxDoesNotExist(_txIndex);
        _;
    }

    modifier notExecuted(uint256 _txIndex) {
        if (transactions[_txIndex].executed) revert TxAlreadyExecuted(_txIndex);
        _;
    }

    // ──────────────────────────── Constructor ──────────────────────────
    constructor(address[3] memory _owners) {
        for (uint256 i = 0; i < OWNER_COUNT; i++) {
            address owner = _owners[i];
            if (owner == address(0)) revert InvalidOwners();

            if (isOwner[owner]) revert DuplicateOwner(owner);

            isOwner[owner] = true;
            owners[i] = owner;
        }
    }

    // ──────────────────────────── Receive ──────────────────────────────
    receive() external payable {}

    // ──────────────────────────── External ─────────────────────────────

    /**
     * @notice Propose a new transaction for multi-sig approval.
     * @param _to   Destination address.
     * @param _value Amount of ETH (in wei) to send.
     * @param _data  Calldata for the transaction.
     * @return txIndex The index of the newly created transaction.
     */
    function propose(
        address _to,
        uint256 _value,
        bytes calldata _data
    ) external onlyOwner returns (uint256 txIndex) {
        txIndex = transactions.length;

        transactions.push(
            Transaction({
                to: _to,
                value: _value,
                data: _data,
                executed: false,
                approvalCount: 0
            })
        );

        emit Proposed(txIndex, msg.sender, _to, _value, _data);
    }

    /**
     * @notice Approve a pending transaction.
     * @param _txIndex Index of the transaction to approve.
     */
    function approve(uint256 _txIndex)
        external
        onlyOwner
        txExists(_txIndex)
        notExecuted(_txIndex)
    {
        if (hasApproved[_txIndex][msg.sender]) revert AlreadyApproved(_txIndex);

        hasApproved[_txIndex][msg.sender] = true;
        transactions[_txIndex].approvalCount += 1;

        emit Approved(_txIndex, msg.sender);
    }

    /**
     * @notice Revoke a previously given approval.
     * @param _txIndex Index of the transaction to revoke approval from.
     */
    function revoke(uint256 _txIndex)
        external
        onlyOwner
        txExists(_txIndex)
        notExecuted(_txIndex)
    {
        if (!hasApproved[_txIndex][msg.sender]) revert NotApproved(_txIndex);

        hasApproved[_txIndex][msg.sender] = false;
        transactions[_txIndex].approvalCount -= 1;

        emit Revoked(_txIndex, msg.sender);
    }

    /**
     * @notice Execute a transaction once it has the required approvals.
     * @param _txIndex Index of the transaction to execute.
     */
    function execute(uint256 _txIndex)
        external
        onlyOwner
        txExists(_txIndex)
        notExecuted(_txIndex)
    {
        Transaction storage txn = transactions[_txIndex];

        if (txn.approvalCount < REQUIRED_APPROVALS) {
            revert InsufficientApprovals(_txIndex, txn.approvalCount, REQUIRED_APPROVALS);
        }

        txn.executed = true;

        (bool success, ) = txn.to.call{value: txn.value}(txn.data);
        if (!success) revert ExecutionFailed(_txIndex);

        emit Executed(_txIndex, msg.sender);
    }

    // ──────────────────────────── View ─────────────────────────────────

    /**
     * @notice Returns the total number of transactions proposed.
     */
    function getTransactionCount() external view returns (uint256) {
        return transactions.length;
    }

    /**
     * @notice Returns full details of a transaction.
     */
    function getTransaction(uint256 _txIndex)
        external
        view
        txExists(_txIndex)
        returns (
            address to,
            uint256 value,
            bytes memory data,
            bool executed,
            uint256 approvalCount
        )
    {
        Transaction storage txn = transactions[_txIndex];
        return (txn.to, txn.value, txn.data, txn.executed, txn.approvalCount);
    }

    /**
     * @notice Returns the list of owners.
     */
    function getOwners() external view returns (address[3] memory) {
        return owners;
    }
}
