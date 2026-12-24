import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";
import * as dotenv from "dotenv";

dotenv.config();

// Robinhood Chain testnet credentials come from the environment ONLY.
// Never hard-code a private key or RPC secret in this repo. See .env.example.
// Official network: chainId 46630, RPC https://rpc.testnet.chain.robinhood.com,
// explorer https://explorer.testnet.chain.robinhood.com,
// gas faucet https://faucet.testnet.chain.robinhood.com (gas token: ETH).
const ROBINHOOD_RPC_URL =
  process.env.ROBINHOOD_RPC_URL ?? "https://rpc.testnet.chain.robinhood.com";
const DEPLOYER_PRIVATE_KEY = process.env.DEPLOYER_PRIVATE_KEY ?? "";

// Only pass an account to Hardhat when the key looks well-formed, so local
// compile/test runs work with no .env file at all.
const robinhoodAccounts = /^0x[0-9a-fA-F]{64}$/.test(DEPLOYER_PRIVATE_KEY)
  ? [DEPLOYER_PRIVATE_KEY]
  : [];

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: { enabled: true, runs: 200 },
    },
  },
  networks: {
    hardhat: {
      chainId: 31337,
    },
    localhost: {
      url: "http://127.0.0.1:8545",
      chainId: 31337,
    },
    robinhoodTestnet: {
      // Robinhood Chain testnet. The deploy script asserts chainId
      // 46630 and refuses to run on any other live network.
      url: ROBINHOOD_RPC_URL,
      chainId: 46630,
      accounts: robinhoodAccounts,
    },
  },
  paths: {
    sources: "./contracts",
    tests: "./test",
    cache: "./cache",
    artifacts: "./artifacts",
  },
};

export default config;
