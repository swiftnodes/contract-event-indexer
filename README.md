# Contract Event Indexer

Lightweight, single-binary EVM event indexer. SQLite-backed. Backfills historical logs, then streams new ones via WebSocket. **No Subgraph, no Goldsky, no external indexing service** — just Node.js and a `.db` file.

```bash
git clone https://github.com/swiftnodes/contract-event-indexer
cd contract-event-indexer
cp .env.example .env             # add your SwiftNodes API key
npm install
# edit src/config.js to point at your contracts + events
npm start
```

Use cases:

- **Indexing your own contract** for a dashboard or API without standing up The Graph
- **Tracking events on third-party contracts** (USDC transfers, Uniswap swaps, NFT mints, governance votes)
- **Historical analytics** with full backfill — query in SQL afterwards
- **Replacement for a Subgraph** when you just need indexed events without GraphQL complexity
- **Trivially deployable** to a Raspberry Pi, a $5 VPS, or as a sidecar in your existing stack

## Features

- ✅ **Backfill + live streaming** in one process
- ✅ **Idempotent** — restart and pick up exactly where you left off
- ✅ **SQLite storage** — query with any SQL tool you already know
- ✅ **WebSocket streaming** for sub-second latency on new events
- ✅ **Per-batch transactions** — atomic, crash-safe writes
- ✅ **Unique constraint** on (tx_hash, log_index) — no duplicates even if you re-index
- ✅ **Multi-contract / multi-chain** — define as many configs as you want
- ✅ **Single file deploy** — copy the binary + DB, you're running

## Quickstart

### 1. Configure what to index

Edit `src/config.js`:

```js
export const CONFIGS = [
  {
    name: "USDC-eth-transfers",
    chain: { slug: "eth", name: "Ethereum", http: http("eth"), ws: ws("eth") },
    contract: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    event: "event Transfer(address indexed from, address indexed to, uint256 value)",
    startBlock: 22500000n,  // optional — omit to start from recent
  },
  // Add as many configs as you want...
];
```

### 2. Set up environment

```bash
cp .env.example .env
# edit: SWIFTNODES_API_KEY=sn_...
```

### 3. Run

```bash
npm install
npm start
```

You'll see:

```
> USDC-eth-transfers on Ethereum
    contract:  0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48
  [USDC-eth-transfers] backfilling blocks 22500000 -> 22512303 ...
  [USDC-eth-transfers] backfilled 184,221 events through block 22512303
  [USDC-eth-transfers] streaming live

> UNI-V3-USDC-WETH-swaps on Ethereum
  ...

All indexers running. Ctrl-C to stop.

  [USDC-eth-transfers] 2026-05-13T16:31:18.452Z  +12 event(s) (block 22512304)
```

## Querying the data

Built-in query CLI:

```bash
# Count events per config
node src/query.js --count
# USDC-eth-transfers: 184,233 events (blocks 22500000 - 22512304)

# Most recent N events for a config
node src/query.js --config USDC-eth-transfers --limit 5

# Filter by block range
node src/query.js --since-block 22510000 --limit 50
```

Or just open the DB directly with any SQLite client:

```bash
sqlite3 indexer.db
sqlite> SELECT block_number, event_name, args_json FROM events WHERE config_name = 'USDC-eth-transfers' ORDER BY block_number DESC LIMIT 10;
```

The `args_json` column is JSON of the parsed event arguments. Use SQLite's JSON functions:

```sql
SELECT
  block_number,
  json_extract(args_json, '$.from') AS from_addr,
  json_extract(args_json, '$.to') AS to_addr,
  CAST(json_extract(args_json, '$.value') AS REAL) / 1e6 AS amount_usdc
FROM events
WHERE config_name = 'USDC-eth-transfers'
  AND CAST(json_extract(args_json, '$.value') AS REAL) > 1e9   -- > $1000
ORDER BY block_number DESC
LIMIT 20;
```

## Schema

```sql
CREATE TABLE events (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  config_name   TEXT NOT NULL,         -- which config produced this event
  chain         TEXT NOT NULL,         -- e.g. "eth", "base"
  block_number  INTEGER NOT NULL,
  block_hash    TEXT NOT NULL,
  tx_hash       TEXT NOT NULL,
  log_index     INTEGER NOT NULL,
  event_name    TEXT NOT NULL,         -- e.g. "Transfer", "Swap"
  args_json     TEXT NOT NULL,         -- decoded event args as JSON
  indexed_at    INTEGER DEFAULT (unixepoch())
);

CREATE TABLE indexer_state (
  config_name      TEXT PRIMARY KEY,
  last_block       INTEGER NOT NULL,
  last_synced_at   INTEGER DEFAULT (unixepoch())
);
```

## Indexing multiple contracts/chains

Just add more entries to `CONFIGS`:

```js
export const CONFIGS = [
  {
    name: "USDC-eth-transfers",
    chain: { slug: "eth", name: "Ethereum", http: http("eth"), ws: ws("eth") },
    contract: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    event: "event Transfer(address indexed from, address indexed to, uint256 value)",
  },
  {
    name: "USDC-base-transfers",
    chain: { slug: "base", name: "Base", http: http("base"), ws: ws("base") },
    contract: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    event: "event Transfer(address indexed from, address indexed to, uint256 value)",
  },
  {
    name: "Uniswap-V3-pool-Swaps",
    chain: { slug: "eth", name: "Ethereum", http: http("eth"), ws: ws("eth") },
    contract: "0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640",
    event: "event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick)",
  },
];
```

All run in parallel, all write to the same DB.

## When to use this vs The Graph

| Use this when... | Use The Graph when... |
|---|---|
| You need <100 indexed events | You need joined / derived entities |
| You're happy with raw event rows | You need GraphQL API surface |
| You want zero infrastructure dependencies | You want a hosted query layer |
| You want SQL access | You want decentralized hosting |
| You want $0 ongoing cost | You don't mind ~$50-200/mo on Subgraph hosting |

This indexer is intentionally simple — it stores raw event logs and that's it. For sophisticated derivations (LP balances over time, leaderboards, etc.) you'd either:

1. Write SQL views on top of the raw events
2. Add a post-processing layer (separate script that reads events and computes derived state)
3. Use a heavier indexing solution

## Production notes

- **WAL mode is enabled** — concurrent readers + 1 writer works fine
- **For high-volume contracts** (USDC mainnet transfers ~10K/day), expect a few GB of DB per year
- **For multi-machine setup**, run separate processes per config and have them point at the same DB (works because of the unique-key dedup)
- **Reorg handling** is naive — if a chain reorgs and a block changes, the old events stay. For perfect correctness you'd track block hashes and re-fetch on reorg. Open issue if you need this.

## Why SwiftNodes for this

This indexer does two things RPC providers either don't expose or gate behind premium tiers:

1. **Historical `getLogs`** — needs an archive node (or recent-state node going back enough blocks for your `startBlock`). SwiftNodes serves recent-block log queries on every plan and archive queries on Pro.
2. **Long-lived WebSocket subscriptions** — for streaming. SwiftNodes' health-checked failover means your WS stays alive even when upstream nodes restart.

Free tier covers any indexing project up to ~100k events / day. Above that, the Starter or Growth tier handles it comfortably.

## License

MIT — fork, ship, run on any cheap VPS.
