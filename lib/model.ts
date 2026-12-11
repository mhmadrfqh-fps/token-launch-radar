// Token Radar's model, version radar-3: one sealed snapshot in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds
// the early radar: every other pre-token protocol below the watchlist floor the snapshot's own
// rule keeps, by TVL. A protocol is pre-token when its snapshot entry records no token (no
// market cap, no CoinGecko id, no symbol) — and it ranks only when the snapshot's own rule also
// keeps it: not an exchange, not a versioned pool, not a bridge, canonical bridge, liquid
// staking, liquid restaking or restaked-BTC product, its name carrying no whole word wrapped,
// staked or staking and beginning with no exchange's name. That is the rule the snapshot's
// watchlist itself was built with, so the board never ranks a wrapped or staked product of a
// token that already trades (WBTC, Binance staked ETH and USDT0 stay out) as if its token were
// still to come. Live-token protocols are kept apart and shown with the market's own values,
// never mixed into the ranked board.
//
// Implied value follows only from the snapshot's own figures — TVL, seven-day growth, age with no
// token, and how many chains the protocol runs on. No protocol name is ever special-cased: the same
// function scores every row.
//
//   tier       = the TVL tier's base multiple (smaller protocols carry more headroom per TVL dollar):
//                tvl < $100M -> 0.45, < $1B -> 0.35, < $5B -> 0.28, otherwise 0.22
//   growth     = clamp(change_7d, -80, 200) per cent
//   growthMult = 1 + (growth / 100) x 0.6
//   maturity   = 0.55 + min(age_days, 1460) / 1460 x 0.45   (age_days unknown: 180)
//   chains     = 1 + 0.03 x min(chains - 1, 5)             (1.00 for one chain, up to 1.15)
//   implied    = max(1, round(tvl_usd x tier x growthMult x maturity x chains))
//
// A farm plan is derived from the protocol's own record (category, chains, TVL, age), never from a
// hand-written list of names: six steps, each with what it costs and how long it takes, and the
// weekly action, the claim check and the log all vary with the protocol's own category, age and
// chain, so two protocols' plans are rarely the same plan.

/** One protocol entry of the snapshot: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** One TVL tier: protocols below `below_usd` score at `multiple`. */
export interface TvlTier {
  below_usd: number;
  multiple: number;
}

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  tiers: TvlTier[];
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  chain_step: number;
  chain_cap: number;
}

export const MODEL: ModelConstants = {
  tiers: [
    { below_usd: 100_000_000, multiple: 0.45 },
    { below_usd: 1_000_000_000, multiple: 0.35 },
    { below_usd: 5_000_000_000, multiple: 0.28 },
    { below_usd: Number.POSITIVE_INFINITY, multiple: 0.22 },
  ],
  growth_weight: 0.6,
  growth_floor: -80,
  growth_cap: 200,
  maturity_floor: 0.55,
  maturity_range: 0.45,
  maturity_days: 1460,
  unknown_age_days: 180,
  chain_step: 0.03,
  chain_cap: 5,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-3';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    tier_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    chain_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  tier_multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_multiplier: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist: string[];
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const MS_PER_DAY = 86_400_000;

/** `value` when it is a finite number, else `fallback`. */
function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Whole days from `listedAt` to `asOf`, never below zero; null when a date is missing or malformed. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const end = Date.parse(`${asOf}T00:00:00Z`);
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(end) || !Number.isFinite(start)) return null;
  return Math.max(0, Math.floor((end - start) / MS_PER_DAY));
}

/** The base multiple for a TVL: the first tier whose ceiling the TVL sits under. */
export function tierMultiple(tvlUsd: number, model: ModelConstants): number {
  for (const tier of model.tiers) {
    if (tvlUsd < tier.below_usd) return tier.multiple;
  }
  const last = model.tiers[model.tiers.length - 1];
  return last === undefined ? 0.25 : last.multiple;
}

/** The four multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
): { implied: number; tier: number; growthPct: number; growthMult: number; maturityMult: number; chainMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = asNumber(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const cappedAge = Math.min(Math.max(ageForModel, 0), model.maturity_days);
  const maturityMult = model.maturity_floor + (cappedAge / model.maturity_days) * model.maturity_range;
  const extraChains = Math.min(Math.max(protocol.chains.length - 1, 0), model.chain_cap);
  const chainMult = 1 + model.chain_step * extraChains;
  const tier = tierMultiple(protocol.tvl_usd, model);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * tier * growthMult * maturityMult * chainMult));
  return { implied, tier, growthPct, growthMult, maturityMult, chainMult, age };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, and kept by the snapshot's own
 * rule for what counts as pre-token — not an exchange, not a versioned pool, not a bridge,
 * canonical bridge, liquid staking, liquid restaking or restaked-BTC product, its name carrying
 * no whole word wrapped, staked or staking and beginning with no exchange's name. The rule is
 * the one the snapshot's watchlist was built with, so a wrapped or staked product of a token
 * that already trades never ranks as if its token were still to come. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p) || p.category === 'CEX' || VERSIONED_NAME.test(p.name)) return false;
  if (RANK_EXCLUDED_CATEGORIES.has(p.category ?? '')) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return false;
  return !EXCHANGE_PREFIXES.some((prefix) => p.name.startsWith(prefix));
}

/** The categories the snapshot's own rule leaves off the watchlist. */
const RANK_EXCLUDED_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC',
]);

/** Exchange names the snapshot's own rule refuses at the start of a protocol's name. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Index the snapshot's protocols by slug for the watchlist lookup. */
function indexBySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  const index = new Map<string, SnapshotProtocol>();
  for (const p of protocols) index.set(p.slug, p);
  return index;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = indexBySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug it names joins, even one the snapshot no longer carries
  // (it cannot, but the board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const found = index.get(slug);
    if (found !== undefined) chosen.set(slug, found);
  }
  // The early radar: every rankable pre-token protocol below the watchlist floor, by TVL —
  // no cap, so the board ranks all of them instead of the biggest few. A chosen protocol
  // stays chosen; the early rows only ever add.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => ({ protocol: p, value: impliedValue(p, snapshot.as_of, model) }));
  scored.sort((a, b) => b.value.implied - a.value.implied || (a.protocol.slug < b.protocol.slug ? -1 : a.protocol.slug > b.protocol.slug ? 1 : 0));
  return scored.map((s, i) => {
    const p = s.protocol;
    const v = s.value;
    return {
      rank: i + 1,
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      mcap_usd: p.mcap_usd,
      listed_at: p.listed_at,
      gecko_id: p.gecko_id,
      symbol: p.symbol,
      token_status: 'pre-token',
      age_days: v.age,
      implied_value_usd: v.implied,
      model: {
        tier_multiple: v.tier,
        growth_pct: v.growthPct,
        growth_multiplier: round4(v.growthMult),
        maturity_multiplier: round4(v.maturityMult),
        chain_multiplier: round4(v.chainMult),
        age_days: v.age,
      },
      farm_steps: farmSteps(p, v.age).map(stepText),
    };
  });
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  const joined = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (joined.length > 600) return `${joined.slice(0, 596)}...`;
  if (joined.length < 20) return `${joined} Keep the position and re-check the protocol's own page.`;
  return joined;
}

/** The first chain a protocol names, or a neutral phrase. */
function firstChain(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? (p.chains[0] as string) : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/**
 * The category's one action, picked from a table of (match, action) pairs. The table reads the
 * category's words, never a protocol's name.
 */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  const table: Array<[string[], string]> = [
    [['lend', 'cdp', 'collateral', 'money market'], `Supply $${capital} of USDC to ${name} on ${chain} and leave the position open.`],
    [['dex', 'amm', 'yield', 'leveraged farm'], `Add $${capital} of liquidity to ${name}'s main pool on ${chain} and leave it there.`],
    [['bridge'], `Move $${capital} of USDC to ${chain} through ${name}, then use the bridged funds in its app.`],
    [['staking', 'restak', 'liquid staking'], `Stake $${capital} of the chain's staking asset through ${name} and hold the receipt token.`],
    [['perpetual', 'derivative', 'options'], `Place $${capital} of USDC as margin on ${name} and open one small hedged trade.`],
    [['prediction'], `Put $${capital} behind one market position on ${name} and let it settle.`],
    [['curator', 'allocator', 'vault', 'index'], `Put $${capital} into a ${name} vault on ${chain} and hold the shares.`],
    [['stable'], `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`],
    [['rwa'], `Mint $${capital} of the protocol's yield-bearing asset on ${chain} and hold it.`],
    [['insurance'], `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`],
    [['launchpad'], `Stake $${capital} in ${name}'s launch pool on ${chain} and join one sale.`],
  ];
  for (const [words, action] of table) {
    if (words.some((w) => c.includes(w))) return action;
  }
  return `Deposit $${capital} of USDC into ${name} on ${chain} and leave the position open.`;
}

/**
 * The week's one qualifying action, picked from the protocol's own category the way the main
 * action is: a lender borrows and repays, a DEX swaps, a staker restakes. The table reads the
 * category's words, never a protocol's name.
 */
function weeklyActionFor(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  const table: Array<[string[], string]> = [
    [['lend', 'cdp', 'collateral', 'money market'], `Borrow a small amount against your deposit on ${name} and repay it the same week, so the position shows use on both sides.`],
    [['dex', 'amm', 'yield', 'leveraged farm'], `Swap a small amount through ${name}'s pool on ${chain} and add a little liquidity, so the week shows a trade and a deposit.`],
    [['bridge'], `Bridge a small amount to ${chain} and back through ${name}'s own route, and use the bridged funds once.`],
    [['staking', 'restak', 'liquid staking'], `Claim the week's staking rewards on ${name} and restake them, so the position compounds on record.`],
    [['perpetual', 'derivative', 'options'], `Close the week's trade on ${name} and open one small fresh position, so the book shows steady use.`],
    [['prediction'], `Settle one market position on ${name} and open another small one.`],
    [['curator', 'allocator', 'vault', 'index'], `Check ${name}'s vault allocation on ${chain} and top it up a little when the strategy changes.`],
    [['stable'], `Mint or redeem a small amount of the stable asset through ${name} on ${chain} to keep the position active.`],
    [['rwa'], `Check the yield accrued on ${name}'s asset on ${chain} and leave it compounding.`],
    [['insurance'], `Confirm the cover from ${name} stays active and renew it before it lapses.`],
    [['launchpad'], `Vote in the week's sale or governance poll on ${name} and join one allocation.`],
  ];
  for (const [words, action] of table) {
    if (words.some((w) => c.includes(w))) return action;
  }
  return `Do one qualifying action every week — a deposit, a borrow, a swap or a vote — and look at the protocol's points page after each one.`;
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. The plan is derived from
 * the protocol's own record (category, chains, TVL, age), never from a hand-written list of names:
 * the opening wallet, the weekly action, the claim check and the log all vary with the protocol's
 * own chain, category and age, so two protocols rarely share a plan.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = firstChain(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const young = age !== null && age < 180;
  return [
    {
      text: `Open a fresh wallet for this farm alone, fund it with only what you plan to use on ${chain}, and store its seed phrase offline.`,
      cost: `under $3 of gas for the first transaction on ${chain}`,
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: weeklyActionFor(p, chain),
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Keep the position open for at least ${hold} days, so the activity lands in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: young
        ? `Young protocols change their points rules often: re-read ${p.name}'s rewards page every week, and claim only through the link it publishes — never through a link sent to you.`
        : `Before withdrawing, open the protocol's own points or rewards page and claim only through the link it publishes — never through a link sent to you.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Log the wallet, the dates and every transaction hash on ${chain}'s explorer, and set a monthly reminder to check eligibility again.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  const live = snapshot.protocols.filter((p) => !isPreToken(p) && p.category !== 'CEX');
  live.sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd);
  return live.slice(0, LIVE_ROWS).map((p) => ({
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    mcap_usd: p.mcap_usd,
    change_7d: p.change_7d,
  }));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    tier_multiple: row.model.tier_multiple,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    chain_multiplier: row.model.chain_multiplier,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist: snapshot.watchlist,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** Refuse a value that is not a plain JSON object. */
function asObject(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new SnapshotError(`${what} is not a JSON object`);
  }
  return value as Record<string, unknown>;
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  const doc = asObject(raw, 'snapshot.json');
  if (typeof doc.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(doc.as_of)) {
    throw new SnapshotError('snapshot.json has no as_of date');
  }
  if (typeof doc.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof doc.floor_usd !== 'number' || !Number.isSafeInteger(doc.floor_usd) || doc.floor_usd <= 0) {
    throw new SnapshotError('snapshot.json has no floor_usd');
  }
  if (!Array.isArray(doc.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(doc.watchlist) || doc.watchlist.some((s) => typeof s !== 'string')) {
    throw new SnapshotError('snapshot.json has no watchlist of slugs');
  }
  const protocols = doc.protocols.map((entry, i) => {
    const p = asObject(entry, `snapshot.json's protocol ${i}`);
    if (typeof p.slug !== 'string' || typeof p.name !== 'string') {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug or a name`);
    }
    if (typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a TVL`);
    }
    const textOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);
    return {
      slug: p.slug,
      name: p.name,
      category: textOrNull(p.category),
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: textOrNull(p.listed_at),
      gecko_id: textOrNull(p.gecko_id),
      symbol: textOrNull(p.symbol),
    };
  });
  return {
    as_of: doc.as_of,
    source: doc.source,
    floor_usd: doc.floor_usd,
    protocols,
    watchlist: doc.watchlist as string[],
  };
}

/**
 * Why a board is not one the gate will take, or null. Checks coverage first, then the ranks, the
 * order, one shared implied value, and every row's farm steps.
 */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const seen = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !seen.has(s));
  if (missing.length > 0) {
    return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  }
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) {
    if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  }
  for (let i = 1; i < board.length; i++) {
    if ((board[i] as BoardRow).implied_value_usd > (board[i - 1] as BoardRow).implied_value_usd) {
      return `row ${i + 1} outranks row ${i} on implied value`;
    }
  }
  const first = board[0] as BoardRow | undefined;
  const last = board[board.length - 1] as BoardRow | undefined;
  if (board.length >= 2 && first !== undefined && last !== undefined && first.implied_value_usd === last.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${first.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const row of board) {
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `${row.slug} has ${row.farm_steps.length} farm steps`;
    }
    for (const step of row.farm_steps) {
      if (step.length < 20 || step.length > 600) return `${row.slug} has a farm step of ${step.length} characters`;
    }
    if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd <= 0) {
      return `${row.slug} has implied value ${row.implied_value_usd}`;
    }
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
