# Bittensor Pulse

A sourced, mobile-friendly Bittensor dashboard for subnets, emissions, validator snapshots, network activity, and contributor opportunities.

Live site: https://bittensor-pulse-v9165.ms.computer

## Data

- TAO.com public Data API: network, subnet, emissions, metagraph, and price snapshots.
- TAO.com public Data API: latest TAO/USD quote and finalized, subnet-scoped stake, unstake, and alpha-transfer events. Activity cards show only the selected subnet's most recent returned events, not network-wide transaction totals.
- CoinGecko public API: TAO/USD conversion. The site does not require or embed a Pro API key. USD figures are indicative conversions.
- Official RaoFoundation/subtensor GitHub API: releases and open issues.
- Metagraphed: independently maintained subnet purpose summaries.
- `curated.mjs` and `opportunities.mjs`: dated, sourced participation listings and guides. Review these regularly; contests and terms can expire.

Every live section shows source and freshness information. X posts are not integrated.
Emission-rate and active-validator changes compare two snapshots observed by the same browser; a first visit shows a waiting state instead of inventing a change.

## Run locally

Serve this directory over HTTP, for example with `python3 -m http.server 8080`, then open http://localhost:8080. A local HTTP server is required for ES modules.

## Deploy

Use the ms.computer CLI in this directory:

```sh
mscomputer plan --write --json
mscomputer build --dynamic
mscomputer deploy --name bittensor-pulse
```

The dynamic image mode is used for the current browser data integrations. Keep generated `.mscomputer` state and any local application manifest out of Git.
