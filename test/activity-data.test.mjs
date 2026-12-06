import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTrades, summarizeTrades, compareValidatorSnapshots, compareEmissions } from '../activity-data.mjs';

test('normalizes source trade base units and separates buy, sell, and transfer', () => {
  const trades = normalizeTrades({ _embedded: { trades: [
    { event_id: '1:2:3', action: 'buy', type: 'stake', timestamp: '2026-12-06T17:00:00Z', block_number: 1, tokens: { tao_amount_rao: '1500000000', alpha_amount_rao: '2000000000' } },
    { event_id: '1:2:4', action: 'sell', type: 'unstake', timestamp: '2026-12-06T17:00:01Z', block_number: 1, tokens: { tao_amount_rao: '250000000', alpha_amount_rao: '400000000' } },
    { event_id: '1:2:5', action: 'transfer', type: 'transfer', timestamp: '2026-12-06T17:00:02Z', block_number: 1, tokens: { tao_amount_rao: null, alpha_amount_rao: '100000000' } },
  ] } });
  assert.deepEqual(trades.map((item) => [item.action, item.tao, item.alpha]), [
    ['buy', 1.5, 2], ['sell', 0.25, 0.4], ['transfer', null, 0.1],
  ]);
  assert.deepEqual(summarizeTrades(trades), { buy: 1, sell: 1, transfer: 1, tao: 1.75, alpha: 2.5 });
});

test('compares only newer validator and emission snapshots', () => {
  const previous = { block: 10, validators: [{ hotkey: 'old', stakeWeight: 2 }, { hotkey: 'same', stakeWeight: 3 }] };
  const next = { block: 11, validators: [{ hotkey: 'same', stakeWeight: 4 }, { hotkey: 'new', stakeWeight: 1 }] };
  const movement = compareValidatorSnapshots(previous, next);
  assert.deepEqual(movement.joined.map((item) => item.hotkey), ['new']);
  assert.deepEqual(movement.left.map((item) => item.hotkey), ['old']);
  assert.equal(movement.stakeChanges[0].delta, 1);
  assert.equal(compareValidatorSnapshots(previous, previous), null);
  assert.deepEqual(compareEmissions({ block: 10, rows: [{ id: 24, rate: 1 }] }, { block: 11, rows: [{ id: 24, rate: 1.5 }] }).changes, [{ id: 24, delta: 0.5 }]);
});
