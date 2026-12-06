import test from 'node:test';
import assert from 'node:assert/strict';

test('renders the sourced TAO price and selected subnet activity', async () => {
  const storage = new Map();
  const handlers = new Map();
  const main = { innerHTML: '', insertAdjacentHTML(_position, html) { this.innerHTML += html; } };
  const header = { textContent: '', className: '' };
  const refresh = { classList: { toggle() {} }, disabled: false, addEventListener() {} };
  const theme = { textContent: '', setAttribute() {} };
  const currency = { textContent: '', disabled: false };
  globalThis.localStorage = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
  globalThis.location = { hash: '#activity' };
  globalThis.document = {
    documentElement: { dataset: {} }, title: '',
    querySelector: (selector) => ({ '#main': main, '#header-status': header, '#refresh-button': refresh, '#theme-toggle': theme, '#currency-toggle': currency })[selector] ?? null,
    querySelectorAll: () => [],
    addEventListener: (event, handler) => handlers.set(`document:${event}`, handler),
  };
  globalThis.window = { addEventListener: (event, handler) => handlers.set(`window:${event}`, handler), scrollTo() {} };
  globalThis.setInterval = () => 0;
  globalThis.fetch = async (url) => {
    const data = url.includes('/tao/price/latest') ? { price_usd: '156.866', price_change_percent_24h: '2.5', updated_at: '2026-12-06T17:00:00Z' }
      : url.includes('/network/stats/latest') ? { total_subnets: 1, current_block: 20, staked_tao: '100', total_volume_24h_tao: '12', as_of_time: '2026-12-06T17:00:00Z' }
      : url.includes('/subnet-emissions/latest') ? { as_of_block: 20, _embedded: { subnet_emissions: [{ netuid: 24, emissions_per_day_tao: '3', emission_percent: '10' }] } }
      : url.includes('/subnets/latest') ? { _embedded: { subnets: [{ netuid: 24, name: 'Test subnet', price_tao: '0.01' }] } }
      : url.includes('/metagraph') ? { as_of_block: 20, _embedded: { neurons: [{ role: 'validator', active: true, validator_permit: true, hotkey: 'abc', stake_weight: '10', uid: 1 }] } }
      : url.includes('/trades') ? { _embedded: { trades: [{ event_id: '20:1:1', action: 'buy', type: 'stake', timestamp: '2026-12-06T17:00:00Z', block_number: 20, tokens: { tao_amount_rao: '1000000000', alpha_amount_rao: '2000000000' } }] } }
      : url.includes('coingecko') ? { bittensor: { usd: 156, last_updated_at: 1796576400 } }
      : url.includes('metagraph.sh') ? { data: { subnets: [] } } : [];
    return { ok: true, json: async () => data };
  };
  await import('../app.mjs');
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.match(main.innerHTML, /Stake, unstake &amp; alpha movement/);
  assert.match(main.innerHTML, /Buy \/ stake/);
  assert.match(main.innerHTML, /SN24/);
  location.hash = '#overview';
  handlers.get('window:hashchange')();
  assert.match(main.innerHTML, /TAO price/);
  assert.match(main.innerHTML, /\$156\.87/);
});
