import { asNumber } from './data.mjs';

const rao = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount / 1e9 : null;
};

export function normalizeTrades(response) {
  const rows = response?._embedded?.trades;
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => ({
    id: String(row.event_id || `${row.block_number}:${row.extrinsic_index}:${row.event_index}`),
    action: ['buy', 'sell', 'transfer'].includes(row.action) ? row.action : 'other',
    type: row.type || 'unknown',
    time: row.timestamp || null,
    block: asNumber(row.block_number),
    tao: rao(row.tokens?.tao_amount_rao) ?? asNumber(row.value_tao),
    alpha: rao(row.tokens?.alpha_amount_rao),
    wallet: row.wallet || null,
    counterparty: row.counterparty || null,
    hash: row.hash || null,
  })).filter((row) => row.time && Number.isFinite(Date.parse(row.time)));
}

export function summarizeTrades(trades) {
  const totals = { buy: 0, sell: 0, transfer: 0, tao: 0, alpha: 0 };
  for (const trade of trades) {
    if (trade.action in totals) totals[trade.action] += 1;
    if (trade.tao !== null) totals.tao += trade.tao;
    if (trade.alpha !== null) totals.alpha += trade.alpha;
  }
  return totals;
}

export function compareValidatorSnapshots(previous, next) {
  if (!previous || !next || !Number.isInteger(previous.block) || !Number.isInteger(next.block) || next.block <= previous.block) return null;
  const old = new Map(previous.validators.map((item) => [item.hotkey, item]));
  const now = new Map(next.validators.map((item) => [item.hotkey, item]));
  const joined = next.validators.filter((item) => !old.has(item.hotkey));
  const left = previous.validators.filter((item) => !now.has(item.hotkey));
  const stakeChanges = next.validators.map((item) => ({ item, delta: item.stakeWeight - old.get(item.hotkey)?.stakeWeight }))
    .filter(({ item, delta }) => old.has(item.hotkey) && item.stakeWeight !== null && old.get(item.hotkey).stakeWeight !== null && Number.isFinite(delta) && Math.abs(delta) >= 0.01)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 4);
  return { fromBlock: previous.block, toBlock: next.block, joined, left, stakeChanges };
}

export function compareEmissions(previous, next) {
  if (!previous || !next || !Number.isInteger(previous.block) || !Number.isInteger(next.block) || next.block <= previous.block) return null;
  const old = new Map(previous.rows.map((row) => [row.id, row.rate]));
  return { fromBlock: previous.block, toBlock: next.block, changes: next.rows.filter((row) => old.has(row.id))
    .map((row) => ({ id: row.id, delta: row.rate - old.get(row.id) }))
    .filter((row) => Math.abs(row.delta) >= 0.001)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 5) };
}
