/**
 * Indexer config — edit this to point at the contracts and events you want
 * to track.
 *
 * Each entry indexes one event signature on one contract on one chain.
 * The indexer will:
 *   1. Backfill historical logs from `startBlock` (or recent past if omitted).
 *   2. Subscribe to new logs via WebSocket.
 *   3. Persist all matching events to SQLite.
 */
import "dotenv/config";

const KEY = process.env.SWIFTNODES_API_KEY || "YOUR_KEY";
const http = (slug) => `https://rpc.swiftnodes.io/rpc/${slug}?key=${KEY}`;
const ws   = (slug) => `wss://rpc.swiftnodes.io/ws/${slug}?key=${KEY}`;

export const CONFIGS = [
  // Example 1: USDC transfers on Ethereum mainnet (high volume — be ready for ~M events)
  {
    name: "USDC-eth-transfers",
    chain: { slug: "eth", name: "Ethereum", http: http("eth"), ws: ws("eth") },
    contract: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    event: "event Transfer(address indexed from, address indexed to, uint256 value)",
    // Set startBlock to backfill history; omit to start from latest.
    // startBlock: 22500000n,
  },

  // Example 2: Uniswap V3 pool swap events on a specific pool
  {
    name: "UNI-V3-USDC-WETH-swaps",
    chain: { slug: "eth", name: "Ethereum", http: http("eth"), ws: ws("eth") },
    contract: "0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640",  // USDC/WETH 0.05% pool
    event: "event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick)",
  },
];

export const DB_PATH = process.env.INDEXER_DB || "./indexer.db";
