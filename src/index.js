/**
 * Lightweight event indexer.
 *
 * For each entry in CONFIGS:
 *   1. Backfill historical logs from the last-indexed block (or startBlock).
 *   2. Subscribe to new logs via WebSocket and persist as they arrive.
 *
 * Idempotent — re-running picks up where it left off (tracked in
 * the indexer_state table).
 */
import { createPublicClient, http as httpTransport, webSocket, parseAbiItem } from "viem";
import { CONFIGS } from "./config.js";
import { openDb, insertEvent, upsertState, getState } from "./db.js";

const BACKFILL_BATCH = 5000n;  // blocks per getLogs call

function serializeArgs(args) {
  return JSON.stringify(args, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
}

async function backfill(client, cfg, event, db) {
  const ins = insertEvent(db);
  const upst = upsertState(db);
  const getSt = getState(db);

  const tip = await client.getBlockNumber();
  const row = getSt.get(cfg.name);
  let from = row?.last_block != null ? BigInt(row.last_block) + 1n : (cfg.startBlock ?? (tip - 5000n));
  if (from > tip) {
    console.log(`  [${cfg.name}] already at tip (block ${tip})`);
    return;
  }
  console.log(`  [${cfg.name}] backfilling blocks ${from} -> ${tip} ...`);

  let total = 0;
  while (from <= tip) {
    const to = from + BACKFILL_BATCH - 1n > tip ? tip : from + BACKFILL_BATCH - 1n;
    try {
      const logs = await client.getLogs({
        address: cfg.contract,
        event,
        fromBlock: from,
        toBlock: to,
      });
      const tx = db.transaction((items) => {
        for (const log of items) {
          ins.run(
            cfg.name,
            cfg.chain.slug,
            Number(log.blockNumber),
            log.blockHash,
            log.transactionHash,
            log.logIndex,
            event.name,
            serializeArgs(log.args)
          );
        }
        upst.run(cfg.name, Number(to));
      });
      tx(logs);
      total += logs.length;
      process.stdout.write(`\r  [${cfg.name}] backfilled ${total} events through block ${to}     `);
    } catch (err) {
      console.error(`\n  [${cfg.name}] backfill error at ${from}-${to}: ${err.message}. Retrying in 5s...`);
      await new Promise((r) => setTimeout(r, 5000));
      continue;
    }
    from = to + 1n;
  }
  console.log(`\n  [${cfg.name}] backfill complete: ${total} events`);
}

async function startStream(cfg, event, db) {
  const ins = insertEvent(db);
  const upst = upsertState(db);
  const wsClient = createPublicClient({ transport: webSocket(cfg.chain.ws) });
  wsClient.watchEvent({
    address: cfg.contract,
    event,
    onLogs: (logs) => {
      const tx = db.transaction(() => {
        for (const log of logs) {
          ins.run(
            cfg.name,
            cfg.chain.slug,
            Number(log.blockNumber),
            log.blockHash,
            log.transactionHash,
            log.logIndex,
            event.name,
            serializeArgs(log.args)
          );
        }
        const maxBlock = logs.reduce((m, l) => (l.blockNumber > m ? l.blockNumber : m), 0n);
        if (maxBlock > 0n) upst.run(cfg.name, Number(maxBlock));
      });
      tx();
      const ts = new Date().toISOString();
      console.log(`  [${cfg.name}] ${ts}  +${logs.length} event(s) (block ${logs[0]?.blockNumber})`);
    },
  });
}

async function main() {
  const db = openDb();
  console.log(`Event indexer`);
  console.log(`  DB:         ${process.env.INDEXER_DB || "./indexer.db"}`);
  console.log(`  Configs:    ${CONFIGS.length}`);
  console.log();

  for (const cfg of CONFIGS) {
    console.log(`> ${cfg.name} on ${cfg.chain.name}`);
    console.log(`    contract:  ${cfg.contract}`);
    const event = parseAbiItem(cfg.event);

    const httpClient = createPublicClient({ transport: httpTransport(cfg.chain.http) });
    await backfill(httpClient, cfg, event, db);
    await startStream(cfg, event, db);
    console.log(`  [${cfg.name}] streaming live`);
    console.log();
  }

  console.log(`All indexers running. Ctrl-C to stop.`);
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
