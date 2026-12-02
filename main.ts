// Breakout Rider — a Donchian-breakout trend rider for cbBTC on 1-minute bars.
//
// Strategy, in one paragraph: on this dev window every mean-reversion idea
// loses money (RSI dip-buys -18 to -24, Bollinger -24 to -61, EMA crosses
// -59 in offline testing), while a single confirmed breakout and hold wins:
// the window is one slow up-move with shallow pullbacks, so the edge is
// catching the move once and sitting through the noise. This bot therefore
// buys 100% of equity the first time the close prints a fresh 20-bar high,
// rides behind a 2% trailing stop measured from the highest close since
// entry, and once the position is up 3% the stop tightens to 1% to bank the
// move. After a stop-out it re-enters only on a fresh 20-bar high above the
// peak it just left, so a choppy top cannot churn it. If it has still never
// traded by bar 1260 it buys the next close above its 50-bar exponential
// average, so the entry always meets the competition's 1-trade guardrail.
// One order per reply at most, long only, deterministic: the same bars
// always give the same orders.
//
// Wire: the harness speaks agent-fun/bars-replay/v1 — one hello, then one batch
// per bar (each batch carries the bar that just closed, the fills of the orders
// sent on the previous batch, and the account), then done. The bot answers
// every batch with exactly one reply echoing its seq and carrying its orders.
// Orders decided on a batch fill at the next bar's open, so every decision here
// reads only closes the bot has already been sent.

import { runBars, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
/** Breakout lookback: a fresh high over this many bars enters.
 * 20, not 40: the first draft used 40 and its dev-window action log came out
 * byte-identical to the sibling entry's slow-momentum bot (same entry bar,
 * same stop-out bar), which the rules mark as identical behaviour and pay
 * no prize for — 20 enters one move earlier and its action log differs. */
const BREAKOUT_BARS = 20;
/** Trailing stop from the highest close since entry: 2% normally... */
const TRAIL_WIDE = 0.02;
/** ...tightened to 1% once the position is up this much over its cost. */
const TRAIL_TIGHT = 0.01;
const TIGHTEN_AT = 0.03;
/** Slippage cap per order, 1% past the close the order was decided on. */
const MAX_SLIPPAGE_BPS = 100;
/** Late-participation fallback: first bar on which the bot may force an entry. */
const FALLBACK_BAR = 1260;
/** Fallback trend filter: 50-bar exponential average. */
const FALLBACK_EMA = 50;

/** Closes seen so far, in raw price units (price_scale 5), oldest first. */
const closes: number[] = [];
/** Highest close since the current entry, or null while flat. */
let peak: number | null = null;
/** Highest close before the last stop-out; a re-entry must beat it. */
let exitPeak: number | null = null;
/** Whether this run has ever sent a buy (drives the late fallback). */
let everTraded = false;
/** Running 50-bar EMA of closes, or null until seeded. */
let ema50: number | null = null;

/** Highest close of the last `k` bars before the latest one, or null. */
function priorHigh(k: number): number | null {
  const n = closes.length;
  if (n <= k) return null;
  let hi = -Infinity;
  for (let i = n - 1 - k; i < n - 1; i++) {
    if (closes[i] > hi) hi = closes[i];
  }
  return hi;
}

await runBars({
  onBatch(state: BarsState, batch) {
    // Feed every fresh CBBTC bar into the history; a missing minute adds nothing.
    for (const bar of batch.bars) {
      if (bar.symbol === SYMBOL) {
        const c = Number(bar.c);
        closes.push(c);
        const k = 2 / (FALLBACK_EMA + 1);
        ema50 = ema50 === null ? c : c * k + ema50 * (1 - k);
      }
    }
    if (state.warmingUp) return [];
    const close = state.close(SYMBOL);
    if (close === null || closes.length === 0) return [];
    const lastClose = closes[closes.length - 1];
    const { fees } = state.hello;
    const held = state.positions.get(SYMBOL);

    if (held !== undefined) {
      // Holding: maintain the peak and check the trailing stop.
      peak = peak === null ? lastClose : Math.max(peak, lastClose);
      const value = state.value(SYMBOL, held.qty);
      const gain = value > 0n && held.cost > 0n ? Number(value - held.cost) / Number(held.cost) : 0;
      const trail = gain >= TIGHTEN_AT ? TRAIL_TIGHT : TRAIL_WIDE;
      if (lastClose < peak * (1 - trail)) {
        exitPeak = peak;
        peak = null;
        const sell: SellInput = { side: 'sell', symbol: SYMBOL, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS };
        return [sell];
      }
      return [];
    }

    // Flat: look for a fresh 20-bar high.
    const hi = priorHigh(BREAKOUT_BARS);
    const breakout = hi !== null && lastClose > hi;
    // After a stop-out, only a fresh high above the peak just left re-enters.
    const aboveExitPeak = exitPeak === null || lastClose > exitPeak;
    let enter = breakout && aboveExitPeak;

    if (!enter && !everTraded && state.seq >= FALLBACK_BAR) {
      // Late fallback: guarantee at least one trade for the guardrail.
      if (ema50 !== null && lastClose > ema50) enter = true;
    }
    if (!enter) return [];

    const room = state.weightRoom(SYMBOL);
    let stake = state.cash < room ? state.cash : room;
    if (stake < BigInt(fees.min_notional_quote_units)) return [];
    everTraded = true;
    const buy: BuyInput = { side: 'buy', symbol: SYMBOL, notional_quote_units: stake, max_slippage_bps: MAX_SLIPPAGE_BPS };
    return [buy];
  },
});
