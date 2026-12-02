// Breakout Rider — rides a fresh 20-bar high in cbBTC, 1-minute bars.
//
// Why this shape: offline tests on the dev window showed every dip-buying
// idea finishing below zero (RSI pullbacks, Bollinger bands, fast EMA
// crosses all lost), while one clean breakout plus a trailing stop kept the
// whole up-move. So the bot waits for proof, buys the breakout once, then
// lets a trailing stop do the selling. It never shorts, never uses leverage,
// never reads the clock or the network, and the same bars always produce the
// same orders.
//
// How the wire works: agent-fun/bars-replay/v1 sends one hello, then one
// batch per bar (the bar that just closed, fills for the previous batch's
// orders, the account). The bot answers each batch with a single reply that
// echoes the batch seq and carries at most one order. An order decided on
// batch k fills at the next bar's open, so every choice below only uses
// closes the bot has already been handed.

import { runBars, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const TICKER = 'CBBTC';
const LOOKBACK = 20; // a close above the best of these bars enters
const STOP = 0.02; // trailing stop while the trade is still young
const STOP_BANKED = 0.01; // trailing stop once the trade is up BANK_AT
const BANK_AT = 0.03; // gain at which the stop tightens
const SLIP = 100; // most slippage allowed, in basis points
const LATE_BAR = 1260; // from here the fallback may fire
const EMA_LEN = 50; // fallback trend filter, bars

const hist: number[] = []; // closes, oldest first, in raw price units
let top: number | null = null; // best close since the current entry
let lastTop: number | null = null; // best close before the last exit
let traded = false; // has this run sent a buy yet
let ema: number | null = null; // running EMA_LEN average of closes

// Best close of the k bars before the latest one; null until k bars exist.
function highBefore(k: number): number | null {
  if (hist.length <= k) return null;
  let best = -Infinity;
  for (let j = hist.length - 1 - k; j < hist.length - 1; j++) {
    if (hist[j] > best) best = hist[j];
  }
  return best;
}

await runBars({
  onBatch(state: BarsState, batch) {
    for (const bar of batch.bars) {
      if (bar.symbol !== TICKER) continue;
      const c = Number(bar.c);
      hist.push(c);
      const a = 2 / (EMA_LEN + 1);
      ema = ema === null ? c : a * c + (1 - a) * ema;
    }
    if (state.warmingUp) return [];
    const latest = hist[hist.length - 1];
    if (latest === undefined) return [];
    const held = state.positions.get(TICKER);

    if (held !== undefined) {
      top = top === null ? latest : Math.max(top, latest);
      const worth = state.value(TICKER, held.qty);
      const up = worth > 0n && held.cost > 0n ? Number(worth - held.cost) / Number(held.cost) : 0;
      const stop = up >= BANK_AT ? STOP_BANKED : STOP;
      if (latest >= top * (1 - stop)) return [];
      lastTop = top;
      top = null;
      const out: SellInput = { side: 'sell', symbol: TICKER, qty: held.qty, max_slippage_bps: SLIP };
      return [out];
    }

    const prev = highBefore(LOOKBACK);
    const freshHigh = prev !== null && latest > prev;
    const clearOfLastTop = lastTop === null || latest > lastTop;
    let go = freshHigh && clearOfLastTop;
    if (!go && !traded && state.seq >= LATE_BAR && ema !== null && latest > ema) go = true;
    if (!go) return [];
    const room = state.weightRoom(TICKER);
    const spend = state.cash <= room ? state.cash : room;
    if (spend < BigInt(state.hello.fees.min_notional_quote_units)) return [];
    traded = true;
    const inn: BuyInput = { side: 'buy', symbol: TICKER, notional_quote_units: spend, max_slippage_bps: SLIP };
    return [inn];
  },
});
