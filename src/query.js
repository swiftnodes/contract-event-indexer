#!/usr/bin/env node
/**
 * Quick query helper for the indexer DB.
 *
 * Examples:
 *   node src/query.js --count
 *   node src/query.js --config USDC-eth-transfers --limit 10
 *   node src/query.js --since-block 19000000
 */
import { openDb } from "./db.js";

const args = process.argv.slice(2);
const flag = (name, def) => {
  const i = args.indexOf("--" + name);
  if (i === -1) return def;
  const v = args[i + 1];
  return v && !v.startsWith("--") ? v : true;
};

const db = openDb();

if (args.includes("--count")) {
  const rows = db.prepare(
    `SELECT config_name, COUNT(*) AS n, MIN(block_number) AS min_b, MAX(block_number) AS max_b
     FROM events GROUP BY config_name`
  ).all();
  for (const r of rows) {
    console.log(`${r.config_name}: ${r.n} events (blocks ${r.min_b} - ${r.max_b})`);
  }
  process.exit(0);
}

const configName = flag("config", null);
const sinceBlock = parseInt(flag("since-block", 0));
const limit = parseInt(flag("limit", 20));

let query = `SELECT * FROM events`;
const conds = [];
const params = [];
if (configName) { conds.push(`config_name = ?`); params.push(configName); }
if (sinceBlock > 0) { conds.push(`block_number >= ?`); params.push(sinceBlock); }
if (conds.length) query += ` WHERE ` + conds.join(" AND ");
query += ` ORDER BY block_number DESC, log_index DESC LIMIT ?`;
params.push(limit);

const rows = db.prepare(query).all(...params);
for (const r of rows) {
  console.log(`${r.block_number} ${r.config_name} ${r.event_name} tx=${r.tx_hash} args=${r.args_json}`);
}
console.log(`\n(${rows.length} rows)`);
