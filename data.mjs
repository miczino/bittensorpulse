export const TAO_API = 'https://api.tao.com/data/v1';
export const CATALOG_API = 'https://api.metagraph.sh/api/v1';
export const CORE_REPO = 'https://github.com/RaoFoundation/subtensor';
const GITHUB_API = 'https://api.github.com/repos/RaoFoundation/subtensor';

const minute = 60_000;
const memory = new Map();

function readCache(key) {
  if (memory.has(key)) return memory.get(key);
  try {
    const raw = localStorage.getItem(`pulse:${key}`);
    if (!raw) return null;
    const value = JSON.parse(raw);
    memory.set(key, value);
    return value;
  } catch { return null; }
}

function writeCache(key, value) {
  memory.set(key, value);
  try { localStorage.setItem(`pulse:${key}`, JSON.stringify(value)); } catch { /* Storage may be disabled. */ }
}

async function requestJson(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: url.includes('api.github.com') ? { Accept: 'application/vnd.github+json' } : {},
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally { clearTimeout(timeout); }
}

export async function getResource(key, url, ttl = 3 * minute, force = false) {
  const cache = readCache(key);
  const age = cache ? Date.now() - cache.fetchedAt : Infinity;
  if (!force && cache && age < ttl) return { ...cache, status: 'recent' };
  try {
    const data = await requestJson(url);
    const value = { data, url, fetchedAt: Date.now() };
    writeCache(key, value);
    return { ...value, status: 'fresh' };
  } catch (error) {
    if (cache) return { ...cache, status: 'stale', error: error.message };
    return { data: null, url, fetchedAt: null, status: 'unavailable', error: error.message };
  }
}

export const endpoints = {
  taoPrice: `${TAO_API}/tao/price/latest`,
  network: `${TAO_API}/network/stats/latest`,
  subnets: `${TAO_API}/subnets/latest`,
  emissions: `${TAO_API}/subnet-emissions/latest`,
  catalog: `${CATALOG_API}/subnets?limit=200`,
  catalogProfile: (netuid) => `${CATALOG_API}/subnets/${netuid}/profile`,
  metagraph: (netuid) => `${TAO_API}/subnets/${netuid}/metagraph`,
  subnet: (netuid) => `${TAO_API}/bittensor/subnets/${netuid}`,
  prices: (netuid) => `${TAO_API}/bittensor/subnets/${netuid}/prices?interval=1h`,
  trades: (netuid) => `${TAO_API}/bittensor/subnets/${netuid}/trades?limit=30`,
  issues: `${GITHUB_API}/issues?state=open&per_page=100`,
  releases: `${GITHUB_API}/releases?per_page=8`,
};

export function asNumber(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function normalizeCatalog(response) {
  const items = response?.data?.subnets;
  if (!Array.isArray(items)) return new Map();
  return new Map(items.filter((entry) => Number.isInteger(entry.netuid) && typeof entry.description === 'string' && entry.description.trim()).map((entry) => [entry.netuid, {
    description: entry.description.trim(),
    curation: entry.curation_level || 'unclassified',
    updatedAt: entry.updated_at || response?.data?.generated_at || null,
  }]));
}

export function normalizeSubnets(subnetResponse, emissionResponse, catalogResponse) {
  const items = subnetResponse?._embedded?.subnets;
  if (!Array.isArray(items)) return [];
  const emissionMap = new Map((emissionResponse?._embedded?.subnet_emissions || []).map((entry) => [entry.netuid, entry]));
  const catalogMap = normalizeCatalog(catalogResponse);
  return items.filter((entry) => Number.isInteger(entry.netuid) && entry.netuid > 0).map((entry) => {
    const emission = emissionMap.get(entry.netuid);
    const catalog = catalogMap.get(entry.netuid);
    return {
      id: entry.netuid,
      name: entry.name || `Subnet ${entry.netuid}`,
      priceTao: asNumber(entry.price_tao),
      change24h: null,
      volume24h: asNumber(entry.volume_24h_tao),
      marketCapTao: asNumber(entry.market_cap_tao),
      emissionsPerDay: asNumber(emission?.emissions_per_day_tao),
      emissionShare: asNumber(emission?.emission_percent),
      purpose: catalog?.description || null,
      purposeCuration: catalog?.curation || null,
      purposeUpdatedAt: catalog?.updatedAt || null,
      updatedAt: entry.updated_at || subnetResponse?.as_of_time || null,
    };
  });
}

export function normalizeMetagraph(response) {
  const neurons = response?._embedded?.neurons;
  if (!Array.isArray(neurons)) return [];
  return neurons.filter((entry) => entry.role === 'validator' && entry.active === true && entry.validator_permit === true).map((entry) => ({
    uid: entry.uid,
    name: entry.name || null,
    hotkey: entry.hotkey,
    stakeWeight: asNumber(entry.stake_weight),
    emissionAlpha: asNumber(entry.emission_alpha),
    updatedBlocksAgo: asNumber(entry.updated_blocks_ago),
    vtrust: asNumber(entry.vtrust),
    axon: entry.axon,
  })).sort((a, b) => (b.stakeWeight || 0) - (a.stakeWeight || 0));
}

export function normalizePrices(response) {
  const prices = response?._embedded?.prices;
  if (!Array.isArray(prices)) return [];
  return prices.map((entry) => ({ time: entry.time, close: asNumber(entry.close_tao) })).filter((entry) => entry.close !== null);
}

export function normalizeReleases(response) {
  if (!Array.isArray(response)) return [];
  return response.filter((item) => !item.draft && item.html_url && item.published_at).map((item) => ({
    title: item.name || item.tag_name,
    tag: item.tag_name,
    url: item.html_url,
    publishedAt: item.published_at,
    prerelease: Boolean(item.prerelease),
  })).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
}

export function normalizeIssues(response) {
  if (!Array.isArray(response)) return [];
  return response.filter((item) => item.state === 'open' && !item.pull_request && !item.assignee && !item.labels?.some((label) => label.name?.toLowerCase() === 'in progress')).map((item) => ({
    title: item.title,
    number: item.number,
    url: item.html_url,
    updatedAt: item.updated_at,
    labels: (item.labels || []).map((label) => label.name),
  })).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}
