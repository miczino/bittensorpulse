import { TAO_API, CORE_REPO, endpoints, getResource, normalizeSubnets, normalizeMetagraph, normalizePrices, normalizeReleases, normalizeIssues, asNumber } from './data.mjs';
import { participationPaths } from './opportunities.mjs';
import { curatedListings } from './curated.mjs';
import { normalizeTrades, summarizeTrades, compareValidatorSnapshots, compareEmissions } from './activity-data.mjs';

const main = document.querySelector('#main');
const headerStatus = document.querySelector('#header-status');
const refreshButton = document.querySelector('#refresh-button');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const state = {
  resources: {}, subnets: [], releases: [], issues: [], loaded: false, refreshing: false,
  subnetQuery: '', subnetSort: 'emissions', watchOnly: false,
  validatorNetuid: null, validatorQuery: '', metagraph: null, metagraphLoading: false, metagraphPendingId: null, metagraphRequest: 0,
  detail: null, detailLoading: false, detailPendingId: null, detailRequest: 0, opportunityFilter: 'All',
  activityNetuid: null, activityTrades: null, activityTradeLoading: false, activityTradeRequest: 0, activityFilter: 'all',
  validatorMovement: null, emissionMovement: null,
  watchlist: readWatchlist(), theme: localStorage.getItem('pulse:theme') || 'light', currency: localStorage.getItem('pulse:currency') || 'TAO',
};

function readWatchlist() {
  try { return new Set((JSON.parse(localStorage.getItem('pulse:watchlist')) || []).filter(Number.isInteger)); }
  catch { return new Set(); }
}
function saveWatchlist() { try { localStorage.setItem('pulse:watchlist', JSON.stringify([...state.watchlist])); } catch { /* Optional preference. */ } }
function esc(value) { return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]); }
function safeUrl(value) { try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.href : '#'; } catch { return '#'; } }
function number(value, digits = 1) { const n = asNumber(value); return n === null ? '—' : new Intl.NumberFormat('en-US', { maximumFractionDigits: digits }).format(n); }
function taoUsd() { return asNumber(state.resources.fx?.data?.bittensor?.usd); }
function money(value, digits = 1, suffix = '') { const n = asNumber(value); return n === null ? '—' : state.currency === 'USD' && taoUsd() ? `$${number(n * taoUsd(), digits)}${suffix}` : `${number(n, digits)} τ${suffix}`; }
function subnetOptions() { return `<datalist id="subnet-options">${state.subnets.map((s) => `<option value="SN${s.id}">${esc(s.name)}</option><option value="${esc(s.name)}">SN${s.id}</option>`).join('')}</datalist>`; }
function shortMoney(value, suffix='') { const n=asNumber(value); return n===null?'—':state.currency==='USD'&&taoUsd()?'$'+compact.format(n*taoUsd())+suffix:compact.format(n)+' τ'+suffix; }
function short(value) { const n = asNumber(value); return n === null ? '—' : compact.format(n); }
function percent(value, digits = 1, signed = false) { const n = asNumber(value); return n === null ? '—' : `${signed && n > 0 ? '+' : ''}${new Intl.NumberFormat('en-US', { maximumFractionDigits: digits }).format(n)}%`; }
function shortKey(key) { return key ? `${String(key).slice(0, 7)}…${String(key).slice(-6)}` : 'Unknown hotkey'; }
function timeLabel(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Time unavailable';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(value));
}
function relativeTime(value) {
  if (!value) return 'time unavailable';
  const age = Math.max(0, Date.now() - new Date(value).getTime());
  if (!Number.isFinite(age)) return 'time unavailable';
  if (age < 60_000) return 'just now';
  if (age < 3_600_000) return `${Math.floor(age / 60_000)}m ago`;
  if (age < 86_400_000) return `${Math.floor(age / 3_600_000)}h ago`;
  return `${Math.floor(age / 86_400_000)}d ago`;
}
function resourceTime(resource) { return resource?.data?.as_of_time || resource?.data?.updated_at || resource?.data?.generated_at || resource?.data?.freshness?.as_of_time || (resource?.data?.bittensor?.last_updated_at ? new Date(resource.data.bittensor.last_updated_at * 1000).toISOString() : null) || (resource?.fetchedAt ? new Date(resource.fetchedAt).toISOString() : null); }
function resourceBadge(resource) {
  const status = resource?.status || 'unavailable';
  const label = status === 'fresh' ? 'Just refreshed' : status === 'recent' ? 'Recent cache' : status === 'stale' ? 'Stale cache' : 'Unavailable';
  return `<span class="status-chip ${status === 'stale' ? 'stale' : status === 'unavailable' ? 'unavailable' : ''}">${label}</span>`;
}
function sourceLine(resource, name, url = resource?.url) {
  const sourceTime = resource?.data?.as_of_time || resource?.data?.updated_at || resource?.data?.generated_at || resource?.data?.freshness?.as_of_time || (resource?.data?.bittensor?.last_updated_at ? new Date(resource.data.bittensor.last_updated_at * 1000).toISOString() : null);
  const label = sourceTime ? 'Source as of' : resource?.fetchedAt ? 'Fetched' : 'No timestamp';
  return `<div class="source-line">${resourceBadge(resource)}<span>${esc(name)} · ${label} ${esc(timeLabel(sourceTime || resourceTime(resource)))}</span>${url ? `<a href="${esc(safeUrl(url))}" target="_blank" rel="noopener noreferrer">View source ↗</a>` : ''}</div>`;
}
function loadingCard() { return '<div class="loading-card" aria-label="Loading data"><div class="skeleton short"></div><div class="skeleton tall"></div><div class="skeleton"></div></div>'; }
function emptyState(title, description) { return `<div class="empty-state"><strong>${esc(title)}</strong>${esc(description)}</div>`; }
function metric(label, value, unit, foot) { return `<article class="metric-card"><div class="metric-label">${esc(label)}</div><div class="metric-value">${esc(value)}${unit ? ` <small>${esc(unit)}</small>` : ''}</div><div class="metric-foot">${esc(foot)}</div></article>`; }
function pageIntro(kicker, title, subtitle, aside = '') { return `<section class="page-intro"><div><div class="eyebrow">${esc(kicker)}</div><h1 class="page-title">${esc(title)}</h1><p class="page-subtitle">${esc(subtitle)}</p></div>${aside ? `<div class="page-aside">${aside}</div>` : ''}</section>`; }
function topSubnets() { return [...state.subnets].filter((item) => item.emissionsPerDay !== null).sort((a, b) => (b.emissionsPerDay || 0) - (a.emissionsPerDay || 0)); }
function totalEmission() { const rows = state.resources.emissions?.data?._embedded?.subnet_emissions; return Array.isArray(rows) ? rows.reduce((sum, row) => sum + (asNumber(row.emissions_per_day_tao) || 0), 0) : null; }
function readSnapshot(key) { try { return JSON.parse(localStorage.getItem(`pulse:${key}`) || 'null'); } catch { return null; } }
function saveSnapshot(key, value) { try { localStorage.setItem(`pulse:${key}`, JSON.stringify(value)); } catch { /* Optional comparison history. */ } }
function emissionSnapshot(resource) {
  const data = resource?.data;
  const block = asNumber(data?.as_of_block);
  const rows = data?._embedded?.subnet_emissions;
  return resource?.status === 'fresh' && Number.isInteger(block) && Array.isArray(rows) ? {
    block, rows: rows.map((item) => ({ id: item.netuid, rate: asNumber(item.emissions_per_day_tao) })).filter((item) => Number.isInteger(item.id) && item.rate !== null),
  } : null;
}
function currentRoute() {
  const hash = decodeURIComponent(location.hash.slice(1));
  const match = /^subnet\/(\d+)$/.exec(hash);
  if (match) return { page: 'detail', id: Number(match[1]) };
  return { page: ['overview', 'subnets', 'validators', 'opportunities', 'activity', 'sources'].includes(hash) ? hash : 'overview' };
}
function renderHeader() {
  const core = state.resources.network;
  if (state.refreshing) { headerStatus.textContent = 'Refreshing sources…'; headerStatus.className = 'header-status'; }
  else if (!core || core.status === 'unavailable') { headerStatus.textContent = 'Network source unavailable'; headerStatus.className = 'header-status is-unavailable'; }
  else if (core.status === 'stale') { headerStatus.textContent = `Cached ${relativeTime(core.fetchedAt)}`; headerStatus.className = 'header-status is-stale'; }
  else { headerStatus.textContent = `Updated ${relativeTime(resourceTime(core))}`; headerStatus.className = 'header-status'; }
  refreshButton.classList.toggle('is-spinning', state.refreshing);
  refreshButton.disabled = state.refreshing;
  document.documentElement.dataset.theme = state.theme;
  document.querySelector('#theme-toggle').textContent = state.theme === 'dark' ? '☀' : '◐';
  document.querySelector('#theme-toggle').setAttribute('aria-label', state.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
  document.querySelector('#currency-toggle').textContent = state.currency;
  document.querySelector('#currency-toggle').disabled = !taoUsd();
}

function emissionPanel() {
  const top = topSubnets().slice(0, 5);
  const source = state.resources.emissions;
  if (!top.length) return `<div class="hero-panel"><div class="hero-panel-head"><span>Emission flow</span></div><h2>Waiting for the network</h2><p class="panel-kicker">The live emissions feed is not available yet.</p></div>`;
  const maximum = top[0].emissionsPerDay || 1;
  return `<div class="hero-panel"><div class="hero-panel-head"><span>Emission flow</span><strong>${esc(timeLabel(resourceTime(source)))}</strong></div><h2>Where TAO flows today.</h2><p class="panel-kicker">Current per-day rate by subnet · not an earnings forecast</p><div class="emission-list">${top.map((item) => `<div class="emission-row"><span class="number">${item.id.toString().padStart(2, '0')}</span><span class="name">${esc(item.name)}</span><span class="amount">${money(item.emissionsPerDay, 1, '/day')}</span><div class="emission-track"><span style="width:${Math.max(4, Math.min(100, (item.emissionsPerDay || 0) / maximum * 100))}%"></span></div></div>`).join('')}</div><div class="hero-panel-foot">Source: TAO.com Data API · ${esc(source?.status === 'stale' ? 'cached, may be out of date' : 'refreshes about every 3 minutes')}</div>${state.currency === 'USD' ? `<div class="hero-fx-note">USD uses the current TAO/USD rate; historical charts are indicative conversions. <span>CoinGecko · ${esc(timeLabel(resourceTime(state.resources.fx)))}</span> <a href="https://www.coingecko.com/en/coins/bittensor" target="_blank" rel="noopener noreferrer">Source ↗</a></div>` : ''}</div>`;
}

function briefingCards() {
  const network = state.resources.network?.data;
  const volumeChange = asNumber(network?.total_volume_24h_change_percent_tao);
  const leader = topSubnets()[0];
  const release = state.releases[0];
  return `<div class="change-grid">
    <article class="change-card"><div class="kicker">24-hour change</div><strong class="${volumeChange === null ? '' : volumeChange >= 0 ? 'positive' : 'negative'}">${percent(volumeChange, 1, true)}</strong><p>Change in TAO-denominated subnet volume versus the previous 24-hour window.</p>${sourceLine(state.resources.network, 'TAO.com network stats', endpoints.network)}</article>
    <article class="change-card"><div class="kicker">Emission leader</div><strong>${leader ? `SN${leader.id} · ${esc(leader.name)}` : 'Unavailable'}</strong><p>${leader ? `${money(leader.emissionsPerDay, 1, '/day')} at the current rate; ${percent(leader.emissionShare)} of the reported subnet total.` : 'Waiting for the subnet emissions feed.'}</p><a class="text-link" href="${leader ? `#subnet/${leader.id}` : '#subnets'}">Explore subnet →</a></article>
    <article class="change-card"><div class="kicker">Latest core release</div><strong>${release ? esc(release.title) : 'Unavailable'}</strong><p>${release ? `${release.prerelease ? 'Pre-release' : 'Release'} · ${esc(timeLabel(release.publishedAt))}` : 'The official release feed is currently unavailable.'}</p>${release ? `<a class="text-link" href="${esc(safeUrl(release.url))}" target="_blank" rel="noopener noreferrer">Read release ↗</a>` : ''}</article>
  </div>`;
}

function overviewPage() {
  const network = state.resources.network?.data;
  const top = topSubnets().slice(0, 6);
  const watched = state.subnets.filter((item) => state.watchlist.has(item.id)).slice(0, 4);
  const focus = state.subnets.find((item) => item.id === state.validatorNetuid);
  const active = state.metagraph?.id === state.validatorNetuid ? state.metagraph.validators : [];
  return `<section class="hero"><div class="hero-copy"><div class="eyebrow">A clearer view of Bittensor</div><h1>The network,<br><em>in focus.</em></h1><p>Follow subnet emissions, inspect active validators, and find ways to contribute—each signal linked to its source.</p><div class="hero-actions"><a class="button button-primary" href="#subnets">Explore subnets <span aria-hidden="true">→</span></a><a class="button" href="#opportunities">Find your way in <span aria-hidden="true">↗</span></a></div><form id="quick-search" class="search-field hero-search" role="search"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" stroke="currentColor" stroke-width="1.7"/><path d="m16 16 5 5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg><input name="query" aria-label="Search subnets" placeholder="Search subnets by name or number" autocomplete="off" /></form></div>${emissionPanel()}</section>
  <section class="metric-grid" aria-label="Network metrics">${metric('TAO price', state.resources.taoPrice?.data?.price_usd ? `$${number(state.resources.taoPrice.data.price_usd, 2)}` : '—', '', `${percent(state.resources.taoPrice?.data?.price_change_percent_24h, 2, true)} over 24h · USD per TAO`)}${metric('Subnets tracked', number(network?.total_subnets, 0), '', 'TAO.com network snapshot')}${metric('Subnet emission rate', shortMoney(totalEmission(), '/day'), '', 'Current rate; not earnings')}${metric('TAO staked', shortMoney(network?.staked_tao), '', 'Network-wide')}${metric('24h subnet volume', shortMoney(network?.total_volume_24h_tao), '', state.currency === 'USD' ? 'Converted at current TAO/USD' : 'TAO-denominated')}</section><div class="metric-sources">${sourceLine(state.resources.taoPrice, 'TAO.com TAO/USD price', endpoints.taoPrice)}${sourceLine(state.resources.network, 'TAO.com network stats', endpoints.network)}${sourceLine(state.resources.emissions, 'TAO.com subnet emissions', endpoints.emissions)}</div>
  <section class="section"><div class="section-heading"><div><h2 class="section-title">The network briefing</h2><p class="section-copy">A few sourced signals worth looking at now.</p></div><a class="text-link" href="#activity">All activity →</a></div>${briefingCards()}</section>
  <section class="section"><div class="section-heading"><div><h2 class="section-title">Subnets at a glance</h2><p class="section-copy">Ranked by current TAO emissions per day.</p></div><a class="text-link" href="#subnets">Compare all subnets →</a></div><div class="content-grid"><div class="panel"><div class="panel-head"><div><h3>Top emission rates</h3><p>Live source data, excluding root subnet</p></div>${resourceBadge(state.resources.emissions)}</div><div class="panel-body">${top.length ? top.map((item, index) => `<a class="mini-row" href="#subnet/${item.id}"><span class="rank">${String(index + 1).padStart(2, '0')}</span><span><span class="name">${esc(item.name)}</span><span class="sub">SN${item.id}</span></span><span class="value">${money(item.emissionsPerDay, 1, '/day')}</span><span class="share">${percent(item.emissionShare)}</span></a>`).join('') : emptyState('Subnets unavailable', 'The source could not be loaded. Refresh to try again.')}</div></div><div class="stack"><div class="panel"><div class="panel-head"><div><h3>Active validators ${focus ? `· SN${focus.id}` : ''}</h3><p>Active flag and validator permit required</p></div><a class="text-link" href="#validators">View all →</a></div><div class="panel-body">${state.metagraphLoading ? loadingCard() : active.length ? active.slice(0, 3).map((item) => `<div class="snapshot-line"><span>${esc(item.name || shortKey(item.hotkey))}</span><strong>${number(item.stakeWeight, 0)} τ weight</strong></div>`).join('') : emptyState('No active snapshot', 'Choose a subnet in the validators view.')}</div></div><div class="feature-note"><span class="note-kicker">Your watchlist</span><h4>${watched.length ? `${watched.length} subnet${watched.length === 1 ? '' : 's'} saved` : 'Keep your own shortlist.'}</h4><p>${watched.length ? watched.map((item) => `SN${item.id} ${item.name}`).join(' · ') : 'Star any subnet to find it quickly later. Your list stays in this browser.'}</p><a class="text-link" href="#subnets">${watched.length ? 'Open watchlist' : 'Browse subnets'} →</a></div></div></div><div style="margin-top:12px">${sourceLine(state.resources.subnets, 'TAO.com subnet snapshots', endpoints.subnets)}</div></section>
  <section class="section"><div class="section-heading"><div><h2 class="section-title">Start contributing</h2><p class="section-copy">Documented paths, clear requirements, no promised payout.</p></div><a class="text-link" href="#opportunities">See all paths →</a></div><div class="change-grid">${participationPaths.slice(0, 3).map((item) => `<article class="change-card"><div class="kicker">${esc(item.type)}</div><strong>${esc(item.title)}</strong><p>${esc(item.summary)}</p><a class="text-link" href="#opportunities">How to participate →</a></article>`).join('')}</div></section>`;
}

function sortedSubnets() {
  const q = state.subnetQuery.trim().toLowerCase();
  const filtered = state.subnets.filter((item) => (!state.watchOnly || state.watchlist.has(item.id)) && (!q || String(item.id).includes(q.replace(/^sn/, '')) || item.name.toLowerCase().includes(q)));
  const compare = {
    emissions: (a, b) => (b.emissionsPerDay ?? -1) - (a.emissionsPerDay ?? -1),
    volume: (a, b) => (b.volume24h ?? -1) - (a.volume24h ?? -1),
    share: (a, b) => (b.emissionShare ?? -1) - (a.emissionShare ?? -1),
    name: (a, b) => a.name.localeCompare(b.name),
    id: (a, b) => a.id - b.id,
  }[state.subnetSort] || ((a, b) => a.id - b.id);
  return filtered.sort(compare);
}
function watchButton(id) { const active = state.watchlist.has(id); return `<button class="watch-button ${active ? 'active' : ''}" type="button" data-watch="${id}" aria-label="${active ? 'Remove' : 'Add'} SN${id} ${active ? 'from' : 'to'} watchlist" title="${active ? 'Remove from' : 'Add to'} watchlist">${active ? '★' : '☆'}</button>`; }
function purposePreview(value, limit = 130) {
  if (!value) return 'Purpose not documented in the catalog.';
  return value.length > limit ? `${value.slice(0, limit).trimEnd()}…` : value;
}
function subnetResults() {
  const items = sortedSubnets();
  if (!items.length) return `<p class="result-count">0 subnets</p>${emptyState('No matching subnets', state.watchOnly ? 'Try clearing the watchlist filter or star a subnet.' : 'Try another name or subnet number.')}`;
  return `<p class="result-count">${items.length} subnet${items.length === 1 ? '' : 's'} · metrics from TAO.com; descriptions from Metagraphed</p>
    <table class="data-table"><thead><tr><th scope="col">Subnet & purpose</th><th scope="col" class="numeric">Emissions / day</th><th scope="col" class="numeric">Emission share</th><th scope="col" class="numeric">24h volume</th><th scope="col" class="numeric">Alpha price</th><th scope="col"><span class="sr-only">Watchlist</span></th></tr></thead><tbody>${items.map((item) => `<tr><td class="name-cell"><a href="#subnet/${item.id}">${esc(item.name)}</a><small>SN${item.id} · <a href="#subnet/${item.id}">View details</a></small><small class="purpose-preview">${esc(purposePreview(item.purpose, 105))}</small></td><td class="numeric">${money(item.emissionsPerDay, 1)}</td><td class="numeric">${percent(item.emissionShare, 2)}</td><td class="numeric">${money(item.volume24h, 1)}</td><td class="numeric">${money(item.priceTao, state.currency === 'USD' ? 3 : 5)}</td><td>${watchButton(item.id)}</td></tr>`).join('')}</tbody></table>
    <div class="subnet-mobile-cards">${items.map((item) => `<article class="subnet-card"><div class="subnet-card-head"><div><h3><a href="#subnet/${item.id}">${esc(item.name)} ↗</a></h3><div class="id">SN${item.id}</div></div>${watchButton(item.id)}</div><p class="purpose-preview">${esc(purposePreview(item.purpose))}</p><div class="subnet-card-stats"><div><div class="stat-label">Emissions / day</div><div class="stat-value">${money(item.emissionsPerDay, 1)}</div></div><div><div class="stat-label">Emission share</div><div class="stat-value">${percent(item.emissionShare, 2)}</div></div><div><div class="stat-label">24h volume</div><div class="stat-value">${money(item.volume24h, 1)}</div></div><div><div class="stat-label">Alpha price</div><div class="stat-value">${money(item.priceTao, state.currency === 'USD' ? 3 : 5)}</div></div></div></article>`).join('')}</div>`;
}
function subnetsPage() {
  return `${pageIntro('Discover the network', 'Explore subnets.', 'Compare current emissions, volume, and price. Purpose summaries come from a separately maintained public catalog.', sourceLine(state.resources.subnets, 'TAO.com', endpoints.subnets))}
    <div class="toolbar"><label class="search-field"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" stroke="currentColor" stroke-width="1.7"/><path d="m16 16 5 5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg><input id="subnet-search" type="search" value="${esc(state.subnetQuery)}" placeholder="Search by name or SN number" aria-label="Search subnets" autocomplete="off" list="subnet-options" />${subnetOptions()}</label><select class="select-field" id="subnet-sort" aria-label="Sort subnets"><option value="emissions" ${state.subnetSort === 'emissions' ? 'selected' : ''}>Highest emissions</option><option value="share" ${state.subnetSort === 'share' ? 'selected' : ''}>Largest share</option><option value="volume" ${state.subnetSort === 'volume' ? 'selected' : ''}>Most volume</option><option value="name" ${state.subnetSort === 'name' ? 'selected' : ''}>Name A–Z</option><option value="id" ${state.subnetSort === 'id' ? 'selected' : ''}>Subnet number</option></select><button type="button" id="watch-filter" class="toggle-button ${state.watchOnly ? 'active' : ''}" aria-pressed="${state.watchOnly}">★ Watchlist ${state.watchlist.size ? `(${state.watchlist.size})` : ''}</button></div>
    <div class="info-banner"><strong>About purpose:</strong> Descriptions are maintained by Metagraphed, an independent subnet catalog. They may be incomplete or outdated; open the source to verify a project’s current work.</div>
    <div id="subnet-results">${state.loaded ? subnetResults() : loadingCard()}</div>
    <div class="subnet-sources">${sourceLine(state.resources.emissions, 'TAO.com subnet emissions', endpoints.emissions)}${sourceLine(state.resources.catalog, 'Metagraphed descriptions', endpoints.catalog)}</div>`;
}

function validatorResults() {
  const resource = state.metagraph?.id === state.validatorNetuid ? state.metagraph.resource : null;
  if (state.metagraphLoading && !resource) return loadingCard();
  if (!resource?.data) return emptyState('Metagraph unavailable', 'The selected subnet did not return a validator snapshot. Try another subnet or refresh.');
  const query = state.validatorQuery.trim().toLowerCase();
  const items = (state.metagraph?.validators || []).filter((item) => !query || (item.name || '').toLowerCase().includes(query) || item.hotkey?.toLowerCase().includes(query) || String(item.uid).includes(query));
  if (!items.length) return emptyState('No matching active validators', 'Try another name, UID, or hotkey.');
  return `<p class="result-count">${items.length} shown · ${state.metagraph.validators.length} active with permit at block ${number(resource.data.as_of_block, 0)}</p><div class="validator-grid">${items.map((item) => `<article class="validator-card"><div class="validator-card-top"><div><h3>${esc(item.name || `Validator UID ${item.uid}`)}</h3><div class="key" title="${esc(item.hotkey)}">${esc(shortKey(item.hotkey))}</div></div><span class="uid">UID ${item.uid}</span></div><div class="validator-stats"><div><span class="stat-label">Stake weight</span><strong>${number(item.stakeWeight, 1)} τ</strong></div><div><span class="stat-label">Blocks since update</span><strong>${number(item.updatedBlocksAgo, 0)}</strong></div><div><span class="stat-label">Validator trust</span><strong>${number(item.vtrust, 4)}</strong></div><div><span class="stat-label">Status</span><strong class="positive">Active + permit</strong></div></div><a class="validator-source" href="${esc(safeUrl(endpoints.metagraph(state.validatorNetuid)))}" target="_blank" rel="noopener noreferrer">View source snapshot ↗</a></article>`).join('')}</div>`;
}
function validatorsPage() {
  const selected = state.validatorNetuid ?? topSubnets()[0]?.id;
  const subnet = state.subnets.find((item) => item.id === selected);
  const resource = state.metagraph?.id === selected ? state.metagraph.resource : null;
  const options = [...state.subnets].sort((a, b) => a.id - b.id);
  return `${pageIntro('On-chain participants', 'Active validators.', 'Choose a subnet to inspect its metagraph. “Active” means the neuron is marked active, has a validator permit, and has the validator role in that snapshot.', sourceLine(resource, 'TAO.com metagraph', selected ? endpoints.metagraph(selected) : null))}<div class="selector-row"><label for="validator-subnet">Subnet</label><select class="select-field" id="validator-subnet" aria-label="Choose subnet for validators">${options.map((item) => `<option value="${item.id}" ${item.id === selected ? 'selected' : ''}>SN${item.id} · ${esc(item.name)}</option>`).join('')}</select><label class="search-field"><input id="validator-search" type="search" value="${esc(state.validatorQuery)}" placeholder="Search names, UID or hotkey" aria-label="Search active validators" autocomplete="off" /></label></div><div class="info-banner"><strong>How this list works:</strong> This is a snapshot for ${subnet ? `SN${subnet.id} ${esc(subnet.name)}` : 'the selected subnet'}, not a network-wide ranking. “Blocks since update” is the metagraph field and is not a guarantee that a validator is currently serving requests.</div><div id="validator-results">${state.loaded ? validatorResults() : loadingCard()}</div>`;
}

function opportunityCard(item) {
  return `<article class="opportunity-card"><div class="opportunity-card-top"><span class="tag">${esc(item.type)}</span><span class="tag ghost">${esc(item.status)}</span></div><div><h3>${esc(item.title)}</h3><span class="scope">${esc(item.scope)}</span></div><p>${esc(item.summary)}</p><dl class="meta-list"><div><dt>Useful skills</dt><dd>${esc(item.skills)}</dd></div><div><dt>Reward</dt><dd>${esc(item.reward)}</dd></div><div><dt>Entry cost</dt><dd>${esc(item.cost)}</dd></div><div><dt>Source checked</dt><dd>${esc(item.verified)}</dd></div></dl><div class="steps"><strong>How to begin</strong><p>${esc(item.steps)}</p></div><div class="opportunity-card-footer"><span>Verify current conditions before joining</span><a class="text-link" href="${esc(safeUrl(item.source))}" target="_blank" rel="noopener noreferrer">Official guide ↗</a></div></article>`;
}
function curatedCard(item) {
  const closed = item.deadlineAt ? new Date(item.deadlineAt).getTime() < Date.now() : item.deadline && new Date(`${item.deadline}T23:59:59Z`).getTime() < Date.now();
  const statusLabel = closed ? 'Past deadline' : item.status || (item.verified ? 'Source page checked' : 'Lead · verify terms');
  return `<article class="opportunity-card"><div class="opportunity-card-top"><span class="tag">${esc(item.group)}</span><span class="tag ghost">${esc(statusLabel)}</span></div><div><h3>${esc(item.title)}</h3><span class="scope">${esc(item.scope)}</span></div><p>${esc(item.summary)}</p><dl class="meta-list"><div><dt>Reward or credit</dt><dd>${esc(item.reward)}</dd></div><div><dt>Entry cost</dt><dd>${esc(item.cost)}</dd></div><div><dt>Deadline</dt><dd>${esc(item.deadline || 'Check source')}</dd></div><div><dt>Reviewed</dt><dd>${esc(item.verifiedOn || '2026-12-05')}</dd></div></dl><div class="opportunity-card-footer"><span>Check current eligibility and terms</span><a class="text-link" href="${esc(safeUrl(item.source))}" target="_blank" rel="noopener noreferrer">Check source ↗</a></div></article>`;
}
function curatedSections() {
  return ['Contests', 'Contribute', 'Referrals & credits'].map((group) => `<section class="section"><div class="section-heading"><div><h2 class="section-title">${esc(group)}</h2><p class="section-copy">Curated leads reviewed Dec 5. Terms can change; verify at the linked source.</p></div></div><div class="opportunity-grid">${curatedListings.filter((item) => item.group === group).map(curatedCard).join('')}</div></section>`).join('');
}
function opportunitiesPage() {
  const filters = ['All', 'Mining', 'Development', 'Validation', 'Build'];
  const items = participationPaths.filter((item) => state.opportunityFilter === 'All' || item.type === state.opportunityFilter);
  const issues = state.issues.slice(0, 6);
  return `${pageIntro('Find your way in', 'Ways to contribute.', 'Documented paths, sourced leads, and current unassigned core issues. Reward details need source verification.', '<span class="status-chip neutral">No earnings guarantees</span>')}<div class="info-banner"><strong>Know the difference:</strong> Ongoing paths are documented guides. Curated leads can change or close. Open GitHub issues are not advertised bounties.</div>${curatedSections()}<section class="section"><h2 class="section-title">Ongoing participation paths</h2><div class="filter-tabs" role="group" aria-label="Filter opportunities">${filters.map((filter) => `<button type="button" data-op-filter="${esc(filter)}" class="${state.opportunityFilter === filter ? 'active' : ''}" aria-pressed="${state.opportunityFilter === filter}">${esc(filter)}</button>`).join('')}</div><div class="opportunity-grid">${items.map(opportunityCard).join('')}</div></section>${['All', 'Development'].includes(state.opportunityFilter) ? `<section class="section"><div class="section-heading"><div><h2 class="section-title">Open core issues</h2><p class="section-copy">Unassigned issues in the official subtensor repository. Discuss scope with maintainers before starting.</p></div>${sourceLine(state.resources.issues, 'GitHub issues', endpoints.issues)}</div>${issues.length ? `<div class="issue-list">${issues.map((issue) => `<article class="issue-card"><div><h3><a href="${esc(safeUrl(issue.url))}" target="_blank" rel="noopener noreferrer">#${issue.number} · ${esc(issue.title)} ↗</a></h3><small>Open · unassigned · updated ${esc(relativeTime(issue.updatedAt))} · reward not specified</small></div><span class="tag ghost">Development</span></article>`).join('')}</div>` : emptyState('No verified open issues to show', state.resources.issues?.status === 'unavailable' ? 'GitHub is unavailable right now. The contribution guide above is still available.' : 'No unassigned issues currently match our filter.')}</section>` : ''}`;
}

function activityPage() {
  const selected = state.activityNetuid ?? topSubnets()[0]?.id;
  const subnet = state.subnets.find((item) => item.id === selected);
  const options = [...state.subnets].sort((a, b) => a.id - b.id);
  const tradeSet = state.activityTrades?.id === selected ? state.activityTrades : null;
  const trades = tradeSet?.trades || [];
  const totals = summarizeTrades(trades);
  const shown = trades.filter((item) => state.activityFilter === 'all' || item.action === state.activityFilter);
  const metagraph = state.metagraph?.id === selected ? state.metagraph : null;
  const movement = state.validatorMovement && state.validatorMovement.id === selected ? state.validatorMovement.data : null;
  const emissionChanges = new Map((state.emissionMovement?.changes || []).map((item) => [item.id, item.delta]));
  const network = state.resources.network?.data;
  return `${pageIntro('Signals, not noise', 'Network activity.', 'Current network snapshots and recent finalized activity for one subnet. Each section states its source and coverage.')}
    <div class="activity-selector"><label for="activity-subnet">Inspect subnet activity</label><select id="activity-subnet" class="select-field" aria-label="Choose subnet for activity">${options.map((item) => `<option value="${item.id}" ${item.id === selected ? 'selected' : ''}>SN${item.id} · ${esc(item.name)}</option>`).join('')}</select><span>Trades and validator movements below are for the selected subnet.</span></div>
    <section class="section activity-section"><div class="section-heading"><div><h2 class="section-title">Emission movement</h2><p class="section-copy">Current daily rates; changes compare two observed snapshots in this browser.</p></div>${resourceBadge(state.resources.emissions)}</div><div class="activity-grid"><div class="panel"><div class="panel-body">${topSubnets().slice(0, 6).map((item) => { const delta = emissionChanges.get(item.id); return `<a class="snapshot-line activity-emission" href="#subnet/${item.id}"><span>SN${item.id} · ${esc(item.name)}</span><strong>${money(item.emissionsPerDay, 1, '/day')}${delta === undefined ? '' : ` <small class="${delta >= 0 ? 'positive' : 'negative'}">${delta >= 0 ? '+' : ''}${number(delta, 2)} τ/day</small>`}</strong></a>`; }).join('') || emptyState('Emission feed unavailable', 'The source has not returned subnet rates.')}</div></div><div class="panel"><div class="panel-head"><h3>Network snapshot</h3></div><div class="panel-body"><div class="snapshot-line"><span>Block height</span><strong>${number(network?.current_block, 0)}</strong></div><div class="snapshot-line"><span>TAO staked</span><strong>${money(network?.staked_tao, 0)}</strong></div><div class="snapshot-line"><span>24h subnet trading volume</span><strong>${money(network?.total_volume_24h_tao, 0)}</strong></div><div class="snapshot-line"><span>Volume change, 24h</span><strong>${percent(network?.total_volume_24h_change_percent_tao, 1, true)}</strong></div>${sourceLine(state.resources.network, 'TAO.com network stats', endpoints.network)}</div></div></div>${sourceLine(state.resources.emissions, 'TAO.com subnet emissions', endpoints.emissions)}${state.emissionMovement ? `<p class="activity-foot">Rate changes compare blocks ${number(state.emissionMovement.fromBlock, 0)} and ${number(state.emissionMovement.toBlock, 0)}. They are observed differences, not individual reward changes.</p>` : '<p class="activity-foot">Waiting for a later emission snapshot before showing rate changes.</p>'}</section>
    <section class="section activity-section"><div class="section-heading"><div><h2 class="section-title">Validator movement ${subnet ? `· SN${selected}` : ''}</h2><p class="section-copy">Changes in active permits and stake weight between observed metagraph snapshots.</p></div>${resourceBadge(metagraph?.resource)}</div><div class="panel"><div class="panel-body"><div class="snapshot-line"><span>Active with permit in this snapshot</span><strong>${metagraph?.resource?.data ? number(metagraph.validators.length, 0) : '—'}</strong></div>${movement ? `<div class="activity-movement"><div class="activity-counts"><span>Joined active set <strong>${movement.joined.length}</strong></span><span>Left active set <strong>${movement.left.length}</strong></span></div>${movement.joined.slice(0, 3).map((item) => `<div class="snapshot-line"><span>Joined · ${esc(item.name || shortKey(item.hotkey))}</span><strong>UID ${number(item.uid, 0)}</strong></div>`).join('')}${movement.left.slice(0, 3).map((item) => `<div class="snapshot-line"><span>Left · ${esc(item.name || shortKey(item.hotkey))}</span><strong>UID ${number(item.uid, 0)}</strong></div>`).join('')}${movement.stakeChanges.map(({ item, delta }) => `<div class="snapshot-line"><span>Stake weight · ${esc(item.name || shortKey(item.hotkey))}</span><strong class="${delta >= 0 ? 'positive' : 'negative'}">${delta >= 0 ? '+' : ''}${number(delta, 2)} τ</strong></div>`).join('')}${!movement.joined.length && !movement.left.length && !movement.stakeChanges.length ? '<p class="activity-foot">No qualifying changes between these snapshots.</p>' : ''}<p class="activity-foot">Compared blocks ${number(movement.fromBlock, 0)} → ${number(movement.toBlock, 0)}. Leaving the active set does not prove a validator went offline.</p></div>` : '<p class="activity-foot">Waiting for a later snapshot to compare validator changes. This browser stores the previous snapshot locally.</p>'}</div></div>${sourceLine(metagraph?.resource, `TAO.com SN${selected ?? '—'} metagraph`, selected !== undefined ? endpoints.metagraph(selected) : null)}</section>
    <section class="section activity-section"><div class="section-heading"><div><h2 class="section-title">Stake, unstake &amp; alpha movement</h2><p class="section-copy">The latest ${trades.length} finalized events returned for SN${selected ?? '—'}. This is a recent sample, not network-wide totals or all wallet-to-wallet TAO transfers.</p></div>${resourceBadge(tradeSet?.resource)}</div><div class="activity-trade-stats"><div><strong>${totals.buy}</strong><span>Buy / stake</span></div><div><strong>${totals.sell}</strong><span>Sell / unstake</span></div><div><strong>${totals.transfer}</strong><span>Alpha transfers</span></div><div><strong>${number(totals.tao, 2)} τ</strong><span>TAO in loaded events</span></div><div><strong>${number(totals.alpha, 2)} α</strong><span>Alpha in loaded events</span></div></div><div class="filter-tabs" role="group" aria-label="Filter subnet activity">${[['all','All'],['buy','Buy / stake'],['sell','Sell / unstake'],['transfer','Transfers']].map(([value,label]) => `<button type="button" data-trade-filter="${value}" class="${state.activityFilter === value ? 'active' : ''}" aria-pressed="${state.activityFilter === value}">${label}</button>`).join('')}</div><div class="panel"><div class="panel-body">${state.activityTradeLoading && !tradeSet ? loadingCard() : !tradeSet?.resource?.data ? emptyState('Subnet activity unavailable', 'The trade feed could not be loaded. Choose another subnet or refresh.') : shown.length ? `<div class="activity-trades">${shown.slice(0, 30).map((item) => `<article class="activity-trade"><div><span class="tag ${item.action === 'sell' ? 'ghost' : ''}">${esc(item.action === 'buy' ? 'Buy / stake' : item.action === 'sell' ? 'Sell / unstake' : item.action === 'transfer' ? 'Transfer' : item.type)}</span><strong>${item.tao === null ? '—' : `${number(item.tao, 4)} τ`} · ${item.alpha === null ? '—' : `${number(item.alpha, 4)} α`}</strong><small>${esc(timeLabel(item.time))} · block ${number(item.block, 0)} · ${esc(shortKey(item.wallet))}</small></div><span class="activity-event-id">${esc(item.id)}</span></article>`).join('')}</div>` : emptyState('No matching events', 'Try another activity filter or subnet.')}</div></div>${sourceLine(tradeSet?.resource, `TAO.com SN${selected ?? '—'} finalized trades`, selected !== undefined ? endpoints.trades(selected) : null)}<p class="activity-foot">A buy is a stake into this subnet’s alpha pool; a sell is an unstake. Transfer rows move alpha ownership. Values are source-recorded gross amounts and exclude separately itemized fees.</p></section>
    <section class="section activity-section"><div class="section-heading"><div><h2 class="section-title">Core releases</h2><p class="section-copy">Official subtensor release notes, separate from on-chain activity.</p></div>${resourceBadge(state.resources.releases)}</div><div class="panel"><div class="panel-body">${state.releases.length ? `<div class="timeline">${state.releases.slice(0, 5).map((item) => `<article class="timeline-item"><span class="time">${esc(timeLabel(item.publishedAt))} · ${item.prerelease ? 'Pre-release' : 'Published release'}</span><h3>${esc(item.title)}</h3><p>Runtime ${esc(item.tag)}. Open the release for exact changes and deployment status.</p><a href="${esc(safeUrl(item.url))}" target="_blank" rel="noopener noreferrer">Read release notes ↗</a></article>`).join('')}</div>` : emptyState('Release feed unavailable', 'Official release notes could not be loaded.')}</div></div>${sourceLine(state.resources.releases, 'RaoFoundation/subtensor releases', endpoints.releases)}</section>`;
}

function chartSvg(prices) {
  const points = prices.slice(-96);
  if (points.length < 2) return emptyState('Chart unavailable', 'The source has not returned enough price history.');
  const fx = state.currency === 'USD' ? (taoUsd() || 1) : 1;
  const values = points.map((point) => point.close * fx);
  const min = Math.min(...values), max = Math.max(...values), spread = max - min || Math.max(max * .01, .000001);
  const coordinates = points.map((point, index) => [Number((index / (points.length - 1) * 700).toFixed(2)), Number((165 - (point.close * fx - min) / spread * 145).toFixed(2))]);
  const path = coordinates.map(([x, y], index) => `${index ? 'L' : 'M'}${x} ${y}`).join(' ');
  const area = `${path} L700 175 L0 175 Z`;
  const first = points[0], last = points[points.length - 1];
  const chartPoints = esc(JSON.stringify(points.map((point, index) => ({ x: coordinates[index][0], time: timeLabel(point.time), value: point.close * fx }))));
  return `<div class="chart-interactive"><div class="chart-readout" aria-live="polite">Move across the chart to inspect a point</div><svg class="price-chart" data-points="${chartPoints}" viewBox="0 0 700 180" preserveAspectRatio="none" role="img" aria-label="Hourly alpha price in ${state.currency} from ${esc(timeLabel(first.time))} to ${esc(timeLabel(last.time))}"><path d="M0 30H700M0 95H700M0 160H700" stroke="#e8eee8" stroke-width="1"/><path d="${area}" fill="#e5f2e9"/><path d="${path}" fill="none" stroke="#287c66" stroke-width="2.6" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/><line class="chart-cursor" x1="0" x2="0" y1="10" y2="175" stroke="#6da58a" stroke-dasharray="4 4" visibility="hidden"/></svg><div class="chart-axis"><span>${esc(timeLabel(first.time))}</span><span>Low ${money(min / fx, 6)} · High ${money(max / fx, 6)}</span><span>${esc(timeLabel(last.time))}</span></div></div>`;
}
function breakdownRow(label, value, total) { const n = asNumber(value); const width = n !== null && total ? Math.max(0, Math.min(100, n / total * 100)) : 0; return `<div class="breakdown-row"><div class="breakdown-label"><span>${esc(label)}</span><strong>${money(n, 2, ' / 24h')}</strong></div><div class="breakdown-track"><span style="width:${width}%"></span></div></div>`; }
function detailPage(id) {
  const subnet = state.subnets.find((item) => item.id === id);
  const detail = state.detail?.id === id ? state.detail : null;
  const data = detail?.resource?.data;
  const history = normalizePrices(detail?.prices?.data);
  const description = data?.identity?.summary || subnet?.purpose || null;
  const emissions = data?.emissions;
  const emissionSum = (asNumber(emissions?.owner_emissions_24h_tao) || 0) + (asNumber(emissions?.miner_emissions_24h_tao) || 0) + (asNumber(emissions?.validator_emissions_24h_tao) || 0);
  return `<div class="breadcrumb"><a href="#subnets">Subnets</a> / SN${id}</div><section class="detail-header"><div class="detail-head-row"><div><div class="eyebrow">Subnet ${id}</div><h1 class="page-title">${esc(data?.name || subnet?.name || `Subnet ${id}`)}</h1><p class="page-subtitle">${esc(description || (state.detailLoading ? 'Loading source description…' : 'No verified purpose description was provided by the source for this subnet.'))}</p></div>${watchButton(id)}</div><div style="margin-top:16px">${sourceLine(detail?.resource, 'TAO.com subnet profile', endpoints.subnet(id))}${subnet?.purpose ? sourceLine(state.resources.catalog, 'Metagraphed purpose description', endpoints.catalogProfile(id)) : ''}</div></section>${state.detailLoading && !data ? loadingCard() : !data ? emptyState('Subnet detail unavailable', 'The source could not be reached. Try again later or open the source directly.') : `<div class="detail-metrics">${metric('Emissions, last 24h', money(emissions?.emissions_24h_tao, 1), '', 'Observed 24-hour total')}${metric('Alpha price', state.currency === 'USD' && taoUsd() ? '$' + number(data.financials?.price_tao * taoUsd(), 4) : number(data.financials?.price_tao, 6), state.currency === 'USD' ? '' : 'τ', state.currency === 'USD' ? 'USD per alpha' : 'TAO per alpha')}${metric('24h volume', money(data.trading?.volume_24h_tao, 1), '', state.currency === 'USD' ? 'Converted at current TAO/USD' : 'TAO-denominated')}${metric('Registered UIDs', number(data.subnet_data?.uids_registered, 0), '', `of ${number(data.subnet_data?.uids_total, 0)} slots`)}</div><section class="chart-panel"><div class="chart-head"><div><h2>Alpha price trend</h2><p>Hourly ${state.currency} price · last ${history.length ? Math.min(history.length, 96) : '—'} data points</p></div>${resourceBadge(detail?.prices)}</div>${chartSvg(history)}<div style="margin-top:15px">${sourceLine(detail?.prices, 'TAO.com price history', endpoints.prices(id))}</div></section><div class="detail-grid"><section class="panel"><div class="panel-head"><div><h3>Emissions breakdown</h3><p>Observed over the last 24 hours, shown in ${state.currency}</p></div></div><div class="panel-body">${breakdownRow('Subnet owner', emissions?.owner_emissions_24h_tao, emissionSum)}${breakdownRow('Miners', emissions?.miner_emissions_24h_tao, emissionSum)}${breakdownRow('Validators', emissions?.validator_emissions_24h_tao, emissionSum)}<p class="section-copy">These are subnet totals, not what any new participant would earn.</p></div></section><section class="panel"><div class="panel-head"><div><h3>Participation context</h3><p>Check current conditions before registering</p></div></div><div class="panel-body detail-facts"><div class="detail-fact"><span>Registration cost</span><strong>${money(data.subnet_data?.registration_cost_tao, 3)}</strong></div><div class="detail-fact"><span>UIDs registered</span><strong>${number(data.subnet_data?.uids_registered, 0)} / ${number(data.subnet_data?.uids_total, 0)}</strong></div><div class="detail-fact"><span>Validator records</span><strong>${number(data.validators?.count, 0)}</strong></div><div class="detail-fact"><span>Snapshot block</span><strong>${number(data.as_of_block, 0)}</strong></div><div class="detail-fact"><span>Source time</span><strong>${esc(timeLabel(data.as_of_time))}</strong></div></div></section></div><div style="margin-top:18px"><a class="button button-primary" href="#validators" data-open-validator="${id}">Inspect active validators →</a></div>`}`;
}

function sourcesPage() {
  return `${pageIntro('Methods & coverage', 'Data, explained.', 'A transparent view of where each number and listing comes from, how often it refreshes, and what it can and cannot tell you.')}<div class="sources-grid"><article class="source-card"><h2>Network, subnets & emissions</h2><p>Read-only public data from the TAO.com Data API. The browser checks approximately every three minutes while this page is open; the provider’s own “as of” time is shown where supplied.</p><p>Emission rates and observed 24-hour emissions are different measures. Both describe subnet-wide totals, not a participant’s expected payout.</p><a href="https://docs.tao.com/data/" target="_blank" rel="noopener noreferrer">TAO.com API documentation ↗</a></article><article class="source-card"><h2>Subnet purposes</h2><p>Descriptions are supplied by the independent Metagraphed subnet catalog and cached for 30 minutes. They reflect that catalog’s review, not our own verification of each project. Missing descriptions stay blank and its source timestamp is shown beside the directory.</p><a href="https://metagraph.sh/docs/subnets" target="_blank" rel="noopener noreferrer">Metagraphed catalog documentation ↗</a></article><article class="source-card"><h2>Active validators</h2><p>The selected subnet’s metagraph snapshot is used. A validator appears as active only when its role is “validator” and both its active and validator-permit flags are true at that block.</p><p>The snapshot is not a continuous uptime monitor. No network-wide active count is inferred from one subnet.</p><a href="${esc(safeUrl(endpoints.metagraph(19)))}" target="_blank" rel="noopener noreferrer">Example metagraph response ↗</a></article><article class="source-card"><h2>Activity & open issues</h2><p>Release notes and unassigned open issues are read from the official RaoFoundation/subtensor GitHub repository and cached for about ten minutes. An issue is a discussion or task, not an offer of paid work.</p><a href="${esc(CORE_REPO)}" target="_blank" rel="noopener noreferrer">Official repository ↗</a></article><article class="source-card"><h2>TAO price & subnet activity</h2><p>The homepage TAO/USD quote comes from the public TAO.com price endpoint and refreshes about every minute. The Activity page shows the latest finalized stake, unstake, and alpha-transfer rows for the selected subnet, also checked about every minute.</p><p>Buy means staking into a subnet pool; sell means unstaking. Recent-event totals cover only the returned rows. They exclude unrelated wallet-to-wallet TAO transfers. Validator and emission movements compare snapshots stored by this browser and appear only after a newer source block is observed.</p><a href="https://docs.tao.com/data/" target="_blank" rel="noopener noreferrer">TAO.com Data API documentation ↗</a></article><article class="source-card"><h2>Participation paths</h2><p>Guides are curated from official Bittensor documentation. Each card shows its review date; check the source for current rules, costs, and eligibility. Rewards are variable or unspecified, never guaranteed.</p><p>X is not connected in this release. We do not scrape posts or present a partial social feed as comprehensive coverage.</p><a href="https://www.bittensor.com/docs" target="_blank" rel="noopener noreferrer">Bittensor documentation ↗</a></article></div><section class="section"><div class="section-heading"><div><h2 class="section-title">A small glossary</h2><p class="section-copy">Plain-language definitions for common network terms.</p></div></div><div class="glossary"><article><h3>Emissions</h3><p>New rewards allocated by the protocol. A subnet’s rate or past total is not an individual earnings estimate.</p></article><article><h3>Metagraph</h3><p>A snapshot of the miners and validators registered on one subnet, including role, activity flags, and other network fields.</p></article><article><h3>Validator permit</h3><p>An on-chain flag that lets a neuron participate as a validator in a subnet. It is one part of our active-validator filter.</p></article><article><h3>TAO and alpha</h3><p>TAO is Bittensor’s network token; alpha is subnet-specific. We label units to avoid combining them by mistake.</p></article><article><h3>Stale cache</h3><p>Previously fetched data shown after the current request fails. The visible timestamp tells you when the source last responded.</p></article><article><h3>Opportunity status</h3><p>“Ongoing pathway” means an official guide exists. It does not mean a subnet or project is recruiting or paying a fixed rate.</p></article></div></section>`;
}

function render() {
  const route = currentRoute();
  renderHeader();
  document.querySelectorAll('[data-nav]').forEach((link) => {
    const active = link.dataset.nav === (route.page === 'detail' ? 'subnets' : route.page);
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
  });
  const pages = { overview: overviewPage, subnets: subnetsPage, validators: validatorsPage, opportunities: opportunitiesPage, activity: activityPage, sources: sourcesPage };
  main.innerHTML = route.page === 'detail' ? detailPage(route.id) : pages[route.page]();
  if (state.currency === 'USD' && route.page !== 'overview') main.insertAdjacentHTML('beforeend', `<div class="fx-attribution">${sourceLine(state.resources.fx, 'CoinGecko TAO/USD conversion', 'https://www.coingecko.com/en/coins/bittensor')}</div>`);
  document.title = `${route.page === 'overview' ? 'The network, in focus' : route.page === 'detail' ? `Subnet ${route.id}` : route.page[0].toUpperCase() + route.page.slice(1)} — Bittensor Pulse`;
}

async function loadMetagraph(netuid, force = false) {
  if (!Number.isInteger(netuid) || netuid < 0 || (state.metagraphLoading && state.metagraphPendingId === netuid)) return;
  if (!force && state.metagraph?.id === netuid && Date.now() - state.metagraph.checkedAt < 180_000) return;
  const request = ++state.metagraphRequest;
  state.metagraphLoading = true;
  state.metagraphPendingId = netuid;
  render();
  const resource = await getResource(`metagraph:${netuid}`, endpoints.metagraph(netuid), 3 * 60_000, force);
  if (request !== state.metagraphRequest) return;
  const validators = normalizeMetagraph(resource.data);
  const block = asNumber(resource.data?.as_of_block);
  if (['fresh', 'recent'].includes(resource.status) && Number.isInteger(block)) {
    const key = `metagraph-snapshot:${netuid}`;
    const next = { block, validators };
    const comparison = compareValidatorSnapshots(readSnapshot(key), next);
    if (resource.status === 'fresh' && comparison) state.validatorMovement = { id: netuid, data: comparison };
    saveSnapshot(key, next);
  }
  state.metagraph = { id: netuid, resource, validators, checkedAt: Date.now() };
  state.metagraphLoading = false;
  state.metagraphPendingId = null;
  render();
}

async function loadTrades(netuid, force = false) {
  if (!Number.isInteger(netuid) || netuid < 0) return;
  if (!force && state.activityTrades?.id === netuid && Date.now() - state.activityTrades.checkedAt < 60_000) return;
  const request = ++state.activityTradeRequest;
  state.activityTradeLoading = true;
  render();
  const resource = await getResource(`trades:${netuid}`, endpoints.trades(netuid), 60_000, force);
  if (request !== state.activityTradeRequest) return;
  state.activityTrades = { id: netuid, resource, trades: normalizeTrades(resource.data), checkedAt: Date.now() };
  state.activityTradeLoading = false;
  render();
}

async function loadDetail(netuid, force = false) {
  if (!Number.isInteger(netuid) || netuid < 0 || (state.detailLoading && state.detailPendingId === netuid)) return;
  if (!force && state.detail?.id === netuid && Date.now() - state.detail.checkedAt < 180_000) return;
  const request = ++state.detailRequest;
  state.detailLoading = true;
  state.detailPendingId = netuid;
  render();
  const [resource, prices] = await Promise.all([
    getResource(`subnet:${netuid}`, endpoints.subnet(netuid), 3 * 60_000, force),
    getResource(`prices:${netuid}`, endpoints.prices(netuid), 10 * 60_000, force),
  ]);
  if (request !== state.detailRequest) return;
  state.detail = { id: netuid, resource, prices, checkedAt: Date.now() };
  state.detailLoading = false;
  state.detailPendingId = null;
  render();
}

function ensureRouteData(force = false) {
  const route = currentRoute();
  if (route.page === 'overview' || route.page === 'validators') {
    if (state.validatorNetuid !== null) loadMetagraph(state.validatorNetuid, force);
    if (route.page === 'overview' && state.loaded && !state.refreshing && Date.now() - (state.resources.taoPrice?.fetchedAt || 0) > 60_000) refreshTaoPrice();
  } else if (route.page === 'activity') {
    if (state.activityNetuid !== null) { loadMetagraph(state.activityNetuid, force); loadTrades(state.activityNetuid, force); }
  } else if (route.page === 'detail') loadDetail(route.id, force);
}

async function refreshTaoPrice() {
  const resource = await getResource('taoPrice', endpoints.taoPrice, 60_000, true);
  state.resources.taoPrice = resource;
  if (currentRoute().page === 'overview') render();
}

async function loadCore(force = false, forceGitHub = false) {
  if (state.refreshing) return;
  state.refreshing = true;
  renderHeader();
  const [network, subnets, emissions, catalog, releases, issues, taoPrice] = await Promise.all([
    getResource('network', endpoints.network, 3 * 60_000, force),
    getResource('subnets', endpoints.subnets, 3 * 60_000, force),
    getResource('emissions', endpoints.emissions, 3 * 60_000, force),
    getResource('catalog', endpoints.catalog, 30 * 60_000, forceGitHub),
    getResource('releases', endpoints.releases, 10 * 60_000, forceGitHub),
    getResource('issues', endpoints.issues, 10 * 60_000, forceGitHub),
    getResource('taoPrice', endpoints.taoPrice, 60_000, force),
  ]);
  const fx = await getResource('fx', 'https://api.coingecko.com/api/v3/simple/price?ids=bittensor&vs_currencies=usd&include_last_updated_at=true', 5 * 60_000, force);
  const emissionNext = emissionSnapshot(emissions);
  if (emissionNext) {
    const comparison = compareEmissions(readSnapshot('emission-snapshot'), emissionNext);
    if (comparison) state.emissionMovement = comparison;
    saveSnapshot('emission-snapshot', emissionNext);
  }
  state.resources = { network, subnets, emissions, catalog, releases, issues, fx, taoPrice };
  state.subnets = normalizeSubnets(subnets.data, emissions.data, catalog.data);
  state.releases = normalizeReleases(releases.data);
  state.issues = normalizeIssues(issues.data);
  if (!state.validatorNetuid) state.validatorNetuid = topSubnets()[0]?.id ?? null;
  if (!state.activityNetuid) state.activityNetuid = topSubnets()[0]?.id ?? null;
  state.loaded = true;
  state.refreshing = false;
  render();
  ensureRouteData(force);
}

refreshButton.addEventListener('click', () => loadCore(true, true));
window.addEventListener('hashchange', () => {
  render();
  ensureRouteData();
  window.scrollTo({ top: 0, behavior: 'auto' });
});
document.addEventListener('click', (event) => {
  const watch = event.target.closest('[data-watch]');
  if (watch) {
    event.preventDefault();
    const id = Number(watch.dataset.watch);
    if (state.watchlist.has(id)) state.watchlist.delete(id); else state.watchlist.add(id);
    saveWatchlist();
    render();
    return;
  }
  if (event.target.closest('#theme-toggle')) { state.theme = state.theme === 'dark' ? 'light' : 'dark'; localStorage.setItem('pulse:theme', state.theme); render(); return; }
  if (event.target.closest('#currency-toggle')) { if (!taoUsd()) return; state.currency = state.currency === 'TAO' ? 'USD' : 'TAO'; localStorage.setItem('pulse:currency', state.currency); render(); return; }
  const filter = event.target.closest('[data-op-filter]');
  if (filter) { state.opportunityFilter = filter.dataset.opFilter; render(); return; }
  const tradeFilter = event.target.closest('[data-trade-filter]');
  if (tradeFilter) { state.activityFilter = tradeFilter.dataset.tradeFilter; render(); return; }
  if (event.target.closest('#watch-filter')) { state.watchOnly = !state.watchOnly; render(); return; }
  const openValidator = event.target.closest('[data-open-validator]');
  if (openValidator) state.validatorNetuid = Number(openValidator.dataset.openValidator);
});
document.addEventListener('input', (event) => {
  if (event.target.id === 'subnet-search') {
    state.subnetQuery = event.target.value;
    const results = document.querySelector('#subnet-results');
    if (results) results.innerHTML = subnetResults();
  } else if (event.target.id === 'validator-search') {
    state.validatorQuery = event.target.value;
    const results = document.querySelector('#validator-results');
    if (results) results.innerHTML = validatorResults();
  }
});
document.addEventListener('change', (event) => {
  if (event.target.id === 'subnet-sort') {
    state.subnetSort = event.target.value;
    const results = document.querySelector('#subnet-results');
    if (results) results.innerHTML = subnetResults();
  } else if (event.target.id === 'validator-subnet') {
    state.validatorNetuid = Number(event.target.value);
    state.validatorQuery = '';
    render();
    loadMetagraph(state.validatorNetuid);
  } else if (event.target.id === 'activity-subnet') {
    state.activityNetuid = Number(event.target.value);
    state.activityFilter = 'all';
    state.validatorMovement = null;
    render();
    loadMetagraph(state.activityNetuid);
    loadTrades(state.activityNetuid);
  }
});
document.addEventListener('submit', (event) => {
  if (event.target.id !== 'quick-search') return;
  event.preventDefault();
  state.subnetQuery = String(new FormData(event.target).get('query') || '').trim();
  location.hash = 'subnets';
  if (currentRoute().page === 'subnets') {
    render();
    document.querySelector('#subnet-search')?.focus();
  }
});
document.addEventListener('pointermove', (event) => {
  const svg = event.target.closest?.('.price-chart');
  if (!svg) return;
  const points = JSON.parse(svg.dataset.points || '[]');
  if (!points.length) return;
  const bounds = svg.getBoundingClientRect();
  const x = Math.max(0, Math.min(700, (event.clientX - bounds.left) / bounds.width * 700));
  const point = points.reduce((nearest, item) => Math.abs(item.x - x) < Math.abs(nearest.x - x) ? item : nearest);
  const cursor = svg.querySelector('.chart-cursor');
  cursor.setAttribute('x1', point.x); cursor.setAttribute('x2', point.x); cursor.setAttribute('visibility', 'visible');
  svg.parentElement.querySelector('.chart-readout').textContent = `${point.time} · ${state.currency === 'USD' ? '$' : 'τ'}${number(point.value, 6)}`;
});
window.addEventListener('visibilitychange', () => {
  if (!document.hidden && state.resources.network?.fetchedAt && Date.now() - state.resources.network.fetchedAt > 180_000) loadCore(true);
});
setInterval(() => { if (!document.hidden) loadCore(true); }, 180_000);
setInterval(() => { if (!document.hidden && !state.refreshing && state.loaded && currentRoute().page === 'overview') refreshTaoPrice(); }, 60_000);
setInterval(renderHeader, 30_000);

render();
loadCore();




