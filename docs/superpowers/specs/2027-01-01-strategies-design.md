# Strategies: signals on the chart and a backtest summary

## Intent

Let the user test trading rules honestly before risking money: pick a strategy, see its entries, exits and stops on the
price chart, and read how it would have done on the loaded history of that symbol, including the bad parts (losing
trades, drawdown, comparison with buying and holding). Start with the user's own trend breakout (SMA 200 / EMA 50 /
Donchian 20) and the best-known rule sets, and keep adding more cheap.

## Goals

- A "Strategies" section in the indicator picker with five strategies:
  1. **Trend breakout** (the user's three-layer system, with the fixed rules below).
  2. **Donchian breakout** (the classic 20-bar entry, 10-bar exit, 2 ATR stop).
  3. **Moving average crossover** (50 / 200 simple averages).
  4. **RSI 2 pullback** (buy short dips in an uptrend, exit on the bounce).
  5. **Bollinger band reversion** (buy a close below the lower band, exit at the middle band).
- Each strategy's parameters are editable in the usual settings dialog, plus its direction (long only, short only,
  both) and a fee per side (percent of price, 0.1 by default).
- On the chart: an up arrow under the bar of a long entry, a down arrow over a short entry, an exit dot, a dashed line
  from entry to exit tinted by win / loss (up / down colors), and the stop as a stepped line while a trade is open.
- A results panel under the chart, one collapsible block per strategy on the chart: the tested range, trades, win
  rate, average win / loss, profit factor, total return, max drawdown, buy and hold over the same range, time in the
  market, an equity sparkline and the trade list (clicking a trade scrolls the chart to it). It says the results are
  on the loaded history, not a forecast.
- Saved with the layout and synced like indicators.

## Non-goals

- Alerts on strategy signals (option C), portfolios across symbols, position sizing beyond "all in, one position at a
  time", slippage models, optimization / parameter sweeps.
- A strategy editor or scripting language.

## Anti-goals

- Look-ahead: a signal must only use bars up to its close, and fills happen at the next bar's open.
- Flattering numbers: fees are on by default, open trades are marked to market, drawdown is always shown.

## Constraints

- Only `apps/web/src/chart/*` imports `klinecharts`; components talk to the adapter.
- Custom indicator files take colors only from the palette / `activeIndicatorColors()` (a test rejects literals).
- Persisted layouts must stay loadable; an older app that syncs a layout with a strategy meets an unknown indicator
  name (the same as any indicator added later).
- The backtest runs on the bars the chart has loaded (4H stocks: about two years of free hourly data; scrolling back
  loads more and the results follow).

## Approaches

1. **Strategies as indicators (chosen).** Each strategy is a custom indicator module: its `calc` runs the backtest on
   the chart's data and returns per-bar marks, its `draw` paints them, and it publishes the summary to a small store
   the results panel reads. Picker, chips, settings, persistence, sync and theme handling come for free; the layout
   schema does not change (a strategy is an `IndicatorState`).
2. A separate "strategies" list in the layout with its own schema, chips and adapter API. Cleaner naming, but it
   duplicates the indicator plumbing, needs a migration and a new schema path for sync.
3. Backtest on the server over a fixed deep history. More history, but the server would need the strategy code, and
   the results would not match what the chart shows.

## Design

### Engine (`apps/web/src/chart/strategies/backtest.ts`, pure)

- A strategy returns, per bar, what to do at the next open: enter long / short (with an initial stop), exit long /
  short, and a trailing stop candidate per side.
- The engine walks the bars: at bar i's open it executes bar i-1's orders (exits first, then entries, a reversal is
  an exit plus an entry), then checks the stop within bar i (a long exits at the open if the bar opens at or below the
  stop, else at the stop if the low reaches it; shorts mirror), then at the close ratchets the trailing stop (never
  loosens) and reads the strategy's orders for the next bar. An entry whose stop is already on the wrong side of the
  fill price is skipped. One position at a time; direction filters which entries are taken.
- Equity starts at 1 and is fully invested per trade; the fee is charged on entry and exit. Open trades are marked to
  market at each close; an open trade at the end stays open (listed, in total return and drawdown, not in closed-trade
  stats).
- Stats: closed trades, win rate, average win and loss (net %), profit factor (sum of wins / sum of losses; none
  without losses), total return, max drawdown on closing equity, buy and hold (last close / first close), time in
  market (bars in a position / bars), tested range (first and last timestamps, bar count).

### Strategy rules (signals on closed bars)

- **Trend breakout** (SMA 200, EMA 50, DC 20, ATR 14, max extension 2 ATR, max stop 3 ATR, base 5 bars):
  trend up = close > SMA, EMA > SMA, EMA > EMA 5 bars ago; base = the previous bar's upper band has not risen over
  the last `base` bars; trigger = close > previous bar's upper band. If close − EMA > extension × ATR, the breakout
  level is remembered for 5 bars and a bar that trades back to it (low ≤ level) and closes above it triggers instead.
  Initial stop = DC midline; skipped when the stop is more than `max stop` ATR from the close. Trail = DC midline.
  Exits by stop only. Shorts mirror.
- **Donchian breakout** (entry 20, exit 10, ATR 20, stop 2 ATR): long on close > previous 20-bar high, exit on close <
  previous 10-bar low, initial stop close − 2 ATR. Shorts mirror.
- **Moving average crossover** (fast 50, slow 200): long when the fast SMA crosses above the slow one, exit when it
  crosses back. Shorts mirror. No stop.
- **RSI 2 pullback** (RSI 2, level 10, trend SMA 200, exit SMA 5): long when close > SMA 200 and RSI < level, exit on
  close > SMA 5. Shorts: close < SMA 200 and RSI > 100 − level, exit on close < SMA 5. No stop. Default long only.
- **Bollinger band reversion** (20, 2): long on close < lower band, exit on close ≥ middle band. Shorts mirror.
  Default long only.

### Integration

- `CatalogEntry.kind?: 'strategy'` puts an entry in the picker's Strategies group (label only, no code name).
- `CatalogEntry.choices?: Record<number, string[]>`: a param stored as an index and edited with a select (direction).
- A decimal param may take `paramMin` as its inclusive minimum (the fee may be 0).
- Strategy modules live in `chart/strategies/list/` and are collected with the custom indicators (same validation).
- `chart/strategies/results.ts`: a store of the latest backtest per chart indicator id (subscribe / snapshot). The
  chart view tracks which indicator ids are strategies and shows their results in `StrategyPanel`.
- `ChartAdapter.scrollToTimestamp(ts)` for the trade list.

## Left to the builder

- Exact marker sizes, panel layout and responsive details, within the app's visual language, checked in both themes
  and at 390 px.
