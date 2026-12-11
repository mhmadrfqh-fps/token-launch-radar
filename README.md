# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/mhmadrfqh-fps/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/mhmadrfqh-fps/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar ranks the pre-token protocols in DefiLlama's sealed snapshot by implied launch value and shows how to farm each one. Model radar-3 scores every protocol from its own figures — TVL, seven-day growth, age with no token, and how many chains it runs on — with a tiered multiple that gives smaller protocols more headroom per TVL dollar. The watchlist of 40 protocols is the floor, never the ceiling: the early radar adds 138 pre-token protocols below it that the snapshot's own rule keeps — no wrapped, staked or bridged product of a token that already trades — for 178 ranked rows, each with a six-step farm plan that varies with the protocol's own category, chain and age. The dashboard is a static page with no network: a sortable, filterable board, a detail view for every protocol with the model's own multipliers, a live-token view set aside from the ranking, and a model sandbox.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input snapshot.json
```

`snapshot.json` is the sealed DefiLlama snapshot the competition supplies. The program writes `out/board.json`, `out/data.js`, `out/dashboard/`, `out/screenshots/` and `out/dossier.json`.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
