const { expect } = require("chai");
const { ethers } = require("hardhat");
const {
  loadFixture,
} = require("@nomicfoundation/hardhat-network-helpers");

describe("MultiSigWallet", function () {
  async function deployWalletFixture() {
    const [owner1, owner2, owner3, nonOwner, recipient] =
      await ethers.getSigners();

    const MultiSigWallet = await ethers.getContractFactory("MultiSigWallet");
    const wallet = await MultiSigWallet.deploy([
      owner1.address,
      owner2.address,
      owner3.address,
    ]);

    // Fund the wallet with 10 ETH
    await owner1.sendTransaction({
      to: wallet.target,
      value: ethers.parseEther("10"),
    });

    return { wallet, owner1, owner2, owner3, nonOwner, recipient };
  }

  // ─────────────────────── Deployment ───────────────────────

  describe("Deployment", function () {
    it("should set the three owners correctly", async function () {
      const { wallet, owner1, owner2, owner3 } =
        await loadFixture(deployWalletFixture);

      const owners = await wallet.getOwners();
      expect(owners[0]).to.equal(owner1.address);
      expect(owners[1]).to.equal(owner2.address);
      expect(owners[2]).to.equal(owner3.address);
    });

    it("should mark each address as an owner", async function () {
      const { wallet, owner1, owner2, owner3 } =
        await loadFixture(deployWalletFixture);

      expect(await wallet.isOwner(owner1.address)).to.be.true;
      expect(await wallet.isOwner(owner2.address)).to.be.true;
      expect(await wallet.isOwner(owner3.address)).to.be.true;
    });

    it("should not mark non-owners as owners", async function () {
      const { wallet, nonOwner } =
        await loadFixture(deployWalletFixture);

      expect(await wallet.isOwner(nonOwner.address)).to.be.false;
    });

    it("should set constants correctly", async function () {
      const { wallet } = await loadFixture(deployWalletFixture);

      expect(await wallet.REQUIRED_APPROVALS()).to.equal(2n);
      expect(await wallet.OWNER_COUNT()).to.equal(3n);
    });

    it("should accept ETH via receive", async function () {
      const { wallet } = await loadFixture(deployWalletFixture);

      const balance = await ethers.provider.getBalance(wallet.target);
      expect(balance).to.equal(ethers.parseEther("10"));
    });

    it("should revert if a zero address is provided as owner", async function () {
      const [addr1, addr2] = await ethers.getSigners();
      const Factory = await ethers.getContractFactory("MultiSigWallet");

      await expect(
        Factory.deploy([addr1.address, ethers.ZeroAddress, addr2.address])
      ).to.be.revertedWithCustomError(Factory, "InvalidOwners");
    });

    it("should revert if duplicate owners are provided", async function () {
      const [addr1, addr2] = await ethers.getSigners();
      const Factory = await ethers.getContractFactory("MultiSigWallet");

      await expect(
        Factory.deploy([addr1.address, addr1.address, addr2.address])
      ).to.be.revertedWithCustomError(Factory, "DuplicateOwner");
    });
  });

  // ─────────────────────── Propose ───────────────────────

  describe("Propose", function () {
    it("should allow an owner to propose a transaction", async function () {
      const { wallet, owner1, recipient } =
        await loadFixture(deployWalletFixture);

      await expect(
        wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x")
      )
        .to.emit(wallet, "Proposed")
        .withArgs(0, owner1.address, recipient.address, ethers.parseEther("1"), "0x");
    });

    it("should store the transaction details correctly", async function () {
      const { wallet, owner1, recipient } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");

      const tx = await wallet.getTransaction(0);
      expect(tx.to).to.equal(recipient.address);
      expect(tx.value).to.equal(ethers.parseEther("1"));
      expect(tx.data).to.equal("0x");
      expect(tx.executed).to.be.false;
      expect(tx.approvalCount).to.equal(0n);
    });

    it("should increment the transaction count", async function () {
      const { wallet, owner1, recipient } =
        await loadFixture(deployWalletFixture);

      expect(await wallet.getTransactionCount()).to.equal(0n);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");
      expect(await wallet.getTransactionCount()).to.equal(1n);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("2"), "0x");
      expect(await wallet.getTransactionCount()).to.equal(2n);
    });

    it("should revert if a non-owner tries to propose", async function () {
      const { wallet, nonOwner, recipient } =
        await loadFixture(deployWalletFixture);

      await expect(
        wallet.connect(nonOwner).propose(recipient.address, ethers.parseEther("1"), "0x")
      ).to.be.revertedWithCustomError(wallet, "NotOwner");
    });
  });

  // ─────────────────────── Approve ───────────────────────

  describe("Approve", function () {
    it("should allow an owner to approve a pending transaction", async function () {
      const { wallet, owner1, owner2, recipient } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");

      await expect(wallet.connect(owner2).approve(0))
        .to.emit(wallet, "Approved")
        .withArgs(0, owner2.address);
    });

    it("should increment the approval count", async function () {
      const { wallet, owner1, owner2, recipient } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");

      await wallet.connect(owner1).approve(0);
      let tx = await wallet.getTransaction(0);
      expect(tx.approvalCount).to.equal(1n);

      await wallet.connect(owner2).approve(0);
      tx = await wallet.getTransaction(0);
      expect(tx.approvalCount).to.equal(2n);
    });

    it("should track which owner has approved", async function () {
      const { wallet, owner1, owner2, recipient } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");
      await wallet.connect(owner1).approve(0);

      expect(await wallet.hasApproved(0, owner1.address)).to.be.true;
      expect(await wallet.hasApproved(0, owner2.address)).to.be.false;
    });

    it("should revert if an owner tries to approve twice", async function () {
      const { wallet, owner1, recipient } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");
      await wallet.connect(owner1).approve(0);

      await expect(
        wallet.connect(owner1).approve(0)
      ).to.be.revertedWithCustomError(wallet, "AlreadyApproved");
    });

    it("should revert if a non-owner tries to approve", async function () {
      const { wallet, owner1, nonOwner, recipient } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");

      await expect(
        wallet.connect(nonOwner).approve(0)
      ).to.be.revertedWithCustomError(wallet, "NotOwner");
    });

    it("should revert if transaction does not exist", async function () {
      const { wallet, owner1 } = await loadFixture(deployWalletFixture);

      await expect(
        wallet.connect(owner1).approve(999)
      ).to.be.revertedWithCustomError(wallet, "TxDoesNotExist");
    });

    it("should revert if transaction is already executed", async function () {
      const { wallet, owner1, owner2, owner3, recipient } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");
      await wallet.connect(owner1).approve(0);
      await wallet.connect(owner2).approve(0);
      await wallet.connect(owner1).execute(0);

      await expect(
        wallet.connect(owner3).approve(0)
      ).to.be.revertedWithCustomError(wallet, "TxAlreadyExecuted");
    });
  });

  // ─────────────────────── Revoke ───────────────────────

  describe("Revoke", function () {
    it("should allow an owner to revoke their approval", async function () {
      const { wallet, owner1, recipient } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");
      await wallet.connect(owner1).approve(0);

      await expect(wallet.connect(owner1).revoke(0))
        .to.emit(wallet, "Revoked")
        .withArgs(0, owner1.address);
    });

    it("should decrement the approval count", async function () {
      const { wallet, owner1, owner2, recipient } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");
      await wallet.connect(owner1).approve(0);
      await wallet.connect(owner2).approve(0);

      let tx = await wallet.getTransaction(0);
      expect(tx.approvalCount).to.equal(2n);

      await wallet.connect(owner1).revoke(0);
      tx = await wallet.getTransaction(0);
      expect(tx.approvalCount).to.equal(1n);
    });

    it("should clear the approval flag for the revoking owner", async function () {
      const { wallet, owner1, recipient } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");
      await wallet.connect(owner1).approve(0);
      expect(await wallet.hasApproved(0, owner1.address)).to.be.true;

      await wallet.connect(owner1).revoke(0);
      expect(await wallet.hasApproved(0, owner1.address)).to.be.false;
    });

    it("should allow re-approval after revocation", async function () {
      const { wallet, owner1, recipient } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");
      await wallet.connect(owner1).approve(0);
      await wallet.connect(owner1).revoke(0);

      await expect(wallet.connect(owner1).approve(0)).to.not.be.reverted;
      expect(await wallet.hasApproved(0, owner1.address)).to.be.true;
    });

    it("should revert if owner has not approved", async function () {
      const { wallet, owner1, owner2, recipient } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");

      await expect(
        wallet.connect(owner2).revoke(0)
      ).to.be.revertedWithCustomError(wallet, "NotApproved");
    });

    it("should revert if a non-owner tries to revoke", async function () {
      const { wallet, owner1, nonOwner, recipient } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");
      await wallet.connect(owner1).approve(0);

      await expect(
        wallet.connect(nonOwner).revoke(0)
      ).to.be.revertedWithCustomError(wallet, "NotOwner");
    });

    it("should revert if transaction is already executed", async function () {
      const { wallet, owner1, owner2, recipient } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");
      await wallet.connect(owner1).approve(0);
      await wallet.connect(owner2).approve(0);
      await wallet.connect(owner1).execute(0);

      await expect(
        wallet.connect(owner1).revoke(0)
      ).to.be.revertedWithCustomError(wallet, "TxAlreadyExecuted");
    });
  });

  // ─────────────────────── Execute ───────────────────────

  describe("Execute", function () {
    it("should execute a transaction with 2 approvals", async function () {
      const { wallet, owner1, owner2, recipient } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");
      await wallet.connect(owner1).approve(0);
      await wallet.connect(owner2).approve(0);

      const balanceBefore = await ethers.provider.getBalance(recipient.address);

      await expect(wallet.connect(owner1).execute(0))
        .to.emit(wallet, "Executed")
        .withArgs(0, owner1.address);

      const balanceAfter = await ethers.provider.getBalance(recipient.address);
      expect(balanceAfter - balanceBefore).to.equal(ethers.parseEther("1"));
    });

    it("should mark the transaction as executed", async function () {
      const { wallet, owner1, owner2, recipient } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");
      await wallet.connect(owner1).approve(0);
      await wallet.connect(owner2).approve(0);
      await wallet.connect(owner1).execute(0);

      const tx = await wallet.getTransaction(0);
      expect(tx.executed).to.be.true;
    });

    it("should execute with all 3 approvals", async function () {
      const { wallet, owner1, owner2, owner3, recipient } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("2"), "0x");
      await wallet.connect(owner1).approve(0);
      await wallet.connect(owner2).approve(0);
      await wallet.connect(owner3).approve(0);

      const balanceBefore = await ethers.provider.getBalance(recipient.address);
      await wallet.connect(owner3).execute(0);
      const balanceAfter = await ethers.provider.getBalance(recipient.address);

      expect(balanceAfter - balanceBefore).to.equal(ethers.parseEther("2"));
    });

    it("should prevent double-execution", async function () {
      const { wallet, owner1, owner2, recipient } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");
      await wallet.connect(owner1).approve(0);
      await wallet.connect(owner2).approve(0);
      await wallet.connect(owner1).execute(0);

      await expect(
        wallet.connect(owner1).execute(0)
      ).to.be.revertedWithCustomError(wallet, "TxAlreadyExecuted");
    });

    it("should revert if insufficient approvals", async function () {
      const { wallet, owner1, recipient } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");
      await wallet.connect(owner1).approve(0);

      await expect(
        wallet.connect(owner1).execute(0)
      ).to.be.revertedWithCustomError(wallet, "InsufficientApprovals");
    });

    it("should revert with zero approvals", async function () {
      const { wallet, owner1, recipient } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");

      await expect(
        wallet.connect(owner1).execute(0)
      ).to.be.revertedWithCustomError(wallet, "InsufficientApprovals");
    });

    it("should revert if a non-owner tries to execute", async function () {
      const { wallet, owner1, owner2, nonOwner, recipient } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");
      await wallet.connect(owner1).approve(0);
      await wallet.connect(owner2).approve(0);

      await expect(
        wallet.connect(nonOwner).execute(0)
      ).to.be.revertedWithCustomError(wallet, "NotOwner");
    });

    it("should revert if transaction does not exist", async function () {
      const { wallet, owner1 } = await loadFixture(deployWalletFixture);

      await expect(
        wallet.connect(owner1).execute(999)
      ).to.be.revertedWithCustomError(wallet, "TxDoesNotExist");
    });

    it("should revert if the ETH transfer fails", async function () {
      const { wallet, owner1, owner2 } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(owner2.address, ethers.parseEther("999"), "0x");
      await wallet.connect(owner1).approve(0);
      await wallet.connect(owner2).approve(0);

      await expect(
        wallet.connect(owner1).execute(0)
      ).to.be.revertedWithCustomError(wallet, "ExecutionFailed");
    });
  });

  // ─────────────────────── Full Lifecycle ───────────────────────

  describe("Full Lifecycle", function () {
    it("propose -> approve -> revoke -> re-approve -> execute", async function () {
      const { wallet, owner1, owner2, owner3, recipient } =
        await loadFixture(deployWalletFixture);

      // Step 1: Propose
      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("3"), "0x");

      // Step 2: owner1 & owner2 approve
      await wallet.connect(owner1).approve(0);
      await wallet.connect(owner2).approve(0);

      // Step 3: owner2 revokes (now only 1 approval)
      await wallet.connect(owner2).revoke(0);
      let tx = await wallet.getTransaction(0);
      expect(tx.approvalCount).to.equal(1n);

      // Step 4: Cannot execute with 1 approval
      await expect(
        wallet.connect(owner1).execute(0)
      ).to.be.revertedWithCustomError(wallet, "InsufficientApprovals");

      // Step 5: owner3 approves (now 2 approvals again)
      await wallet.connect(owner3).approve(0);
      tx = await wallet.getTransaction(0);
      expect(tx.approvalCount).to.equal(2n);

      // Step 6: Execute succeeds
      const balanceBefore = await ethers.provider.getBalance(recipient.address);
      await wallet.connect(owner1).execute(0);
      const balanceAfter = await ethers.provider.getBalance(recipient.address);

      expect(balanceAfter - balanceBefore).to.equal(ethers.parseEther("3"));
      tx = await wallet.getTransaction(0);
      expect(tx.executed).to.be.true;
    });

    it("should handle multiple independent transactions", async function () {
      const { wallet, owner1, owner2, owner3, recipient } =
        await loadFixture(deployWalletFixture);

      // Propose two transactions
      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");
      await wallet.connect(owner2).propose(recipient.address, ethers.parseEther("2"), "0x");

      // Approve & execute tx 0
      await wallet.connect(owner1).approve(0);
      await wallet.connect(owner2).approve(0);
      await wallet.connect(owner1).execute(0);

      // Approve & execute tx 1
      await wallet.connect(owner2).approve(1);
      await wallet.connect(owner3).approve(1);
      await wallet.connect(owner2).execute(1);

      const tx0 = await wallet.getTransaction(0);
      const tx1 = await wallet.getTransaction(1);
      expect(tx0.executed).to.be.true;
      expect(tx1.executed).to.be.true;

      expect(await wallet.getTransactionCount()).to.equal(2n);
    });

    it("approvals on one tx should not affect another", async function () {
      const { wallet, owner1, owner2, recipient } =
        await loadFixture(deployWalletFixture);

      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("1"), "0x");
      await wallet.connect(owner1).propose(recipient.address, ethers.parseEther("2"), "0x");

      await wallet.connect(owner1).approve(0);
      await wallet.connect(owner2).approve(0);

      const tx1 = await wallet.getTransaction(1);
      expect(tx1.approvalCount).to.equal(0n);
    });
  });
});
