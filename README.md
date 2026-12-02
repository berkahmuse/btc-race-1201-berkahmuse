# Breakout Rider

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/berkahmuse/btc-race-1201-berkahmuse/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/berkahmuse/btc-race-1201-berkahmuse/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

A 1-minute cbBTC/USDC paper-trading bot for the [24-hour BTC race](https://make.fun/bounty/btc-race-24h-20261201-1800) on make.fun. It starts with $1,000 of paper money; no real money moves anywhere.

## How it trades

The dev window is one slow climb with shallow pullbacks, and every dip-buying idea tested against it finished below zero. So this bot does the opposite of clever: it waits for a breakout, buys it once, and lets a trailing stop decide the exit.

- A close above the best close of the previous 20 bars opens a full-size long.
- The stop trails 2% behind the best close since entry, tightening to 1% once the trade is up 3%.
- After a stop-out, only a new high above the peak just left can re-enter — chop cannot churn it.
- If nothing has traded by bar 1260, the next close above the 50-bar EMA opens a position, so the 1-trade guardrail is always met.

Long only, one order per reply, deterministic.

## Numbers

Local grade on the dev window, run twice: **+$35.76** net PnL, 2 trades, 100% win rate, 1.24% max drawdown, byte-identical action logs. That clears the dev gate (PnL above $0), so the entry races.

## Files

- `main.ts` — the bot, Node 22, protocol `agent-fun/bars-replay/v1`
- `vendor/makefun-bars.ts` — the kit's SDK shim, copied unchanged

MIT licensed — see [LICENSE](LICENSE).
