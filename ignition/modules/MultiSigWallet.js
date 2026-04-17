const { buildModule } = require("@nomicfoundation/hardhat-ignition/modules");

const MultiSigWalletModule = buildModule("MultiSigWalletModule", (m) => {
  const owner1 = m.getParameter("owner1");
  const owner2 = m.getParameter("owner2");
  const owner3 = m.getParameter("owner3");

  const wallet = m.contract("MultiSigWallet", [[owner1, owner2, owner3]]);

  return { wallet };
});

module.exports = MultiSigWalletModule;
