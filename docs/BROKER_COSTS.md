# EURUSD research costs · Section 56

Read-only demo observer, USD pins unchanged. The bridge uses [symbol_info](https://www.mql5.com/en/docs/python_metatrader5/mt5symbolinfo_py), symbol_info_tick, account_info and [order_calc_margin](https://www.mql5.com/en/docs/python_metatrader5/mt5ordercalcmargin_py). Bid and ask are the measured quote. spread is the symbol field in points. spreadPips is (ask − bid) / 0.0001. The original M2 ring of 120 minute samples is read as historical evidence. M3.1 adds private time-window storage, optional demo deal analysis and explicit swap conversions below. Missing values remain unavailable.

## Existing version 1 import

The dashboard requires no file edits. Before the first dashboard save, the application can read a private costs.json in MERMAID_DATA_PATH (default data/mermaid). UTF-8 JSON object up to 4096 bytes. Use exactly the keys below. Null placeholders deliberately fail validation. Replace with your own numeric assumptions including explicit zeros where justified. Use the exact configured symbol.

```json
{"version":1,"symbol":"EURUSD","spread":null,"commission":null,"slippage":null,"latency":null,"swapLong":null,"swapShort":null,"lot":null}
```

Spread, commission, slippage, latency are each round-trip pips from 0 to 100. Latency means additional adverse price impact only, excluding slippage. Do not count the same effect twice. Spread must fit the tick grid. Lot must fit broker limits and step, capped at 100. Swap is a signed estimated debit in pips per held H1 bar (−100 to 100, negative for credits), separately for BUY and SELL. No exact rollover or tick timing is inferred. These are estimated scenarios even on observed prices.

Long buys ask and sells bid. Short sells bid and buys ask. Net = executable change in pips − commission − slippage − latency − hourly debit × bars. Gross = executable change + spread. Currency uses signed price P/L, fee debit and swap separately, each times 0.0001 / tick × lot × applicable profit or loss tick value. With missing directional conversion, USD remains unavailable. Legacy import/synthetic contracts use their declared symmetric tick value and flat swap. Benchmark A observed labels retain 1.5 pips regardless of B.

Optionally add numeric capitalUSD (0.01 to 100000000) as hypothetical starting cash. Without this field, both directional margin estimates, stop/freeze levels and both directional tick values, the sequential portfolio is unavailable. Independent pip comparisons remain possible. Never put pins, keys or credentials in this file. Validate in the dashboard and run Compare on the latest observed candidate. No restart or historical download is required for cost changes.

## M3.1 dashboard workflow

Open Settings → Broker & Transaction Costs. Credentials, account numbers and raw deals stay outside the dashboard. Discovery uses the observer’s existing pinned EURUSD demo connection and current clock. A stopped observer, busy bridge, failed pin, unsupported terminal or unverified clock prevents a fresh read. Discover and Refresh request one snapshot. Normal polling resumes automatically with the existing bounded backoff and bridge timeout. A contract older than 24 hours blocks fresh replay. Inspect the quote time separately.

1. Check the broker and symbol in A and contract evidence in B. Verify the expected symbol, currency, precision and grids.
2. Choose a time window in C. Analyze Trading History in D is optional. Review E and F before choosing Use Observed Values or Configure Assumptions. Evidence priority falls back to saved owner values when measurements are insufficient. It preserves those inputs. Typical requires evidence for spread, commission and slippage.
3. Fill missing fields, including extra latency impact. Blank means unknown. Explicit zero is a measured zero or an owner assumption. Round-trip costs range from 0 to 100 pips and signed swap from −100 to +100. Validate after edits to preview G–I. Save allows incomplete research settings. Readiness still blocks calculations that lack inputs.
4. Save and use Mermaid Logic → Model Comparison → Compare on the current observed candidate. Changing the configuration does not schedule training, promotion or downloads. Model, dataset and existing reports remain intact. Prior evaluations retain their original pricing. Version and evidence enter the evaluation digest.
5. Reset Unsaved Changes reloads the saved values. Restore Previous Configuration writes the previous values as a new revision. If another tab saved first, reset and review. Invalid stored settings are flagged until restored or replaced. Version 1 file values are preserved as revision 0 on first save when valid. The file remains untouched. Dashboard revisions then take precedence for that pin, workspace and symbol.

## Fields, sources and units

| Information | Units and evidence | Limits |
|---|---|---|
| Broker, class, currency, symbol and description | Public company and symbol metadata, pinned demo and USD | No account name, login, server or password |
| Digits, point, pip, tick | Price decimals, price per point, 0.0001 per EURUSD pip, minimum price increment | Require coherent 4/5 digit precision, quotes and tick grid |
| Tick value, profit and loss | USD per tick per lot from symbol properties | Directional values are separately required for USD settlement. One pip per lot is tick value × 0.0001 / tick size |
| Contract, min, max, step, aggregate limit | Base units per lot and broker volumes in lots | Research cap 100 lots. Volume grid rounds downward |
| Bid, ask, spread, floating | Snapshot prices, MT5 spread in points, observed difference in pips, floating flag | A single quote cannot reconstruct a historical spread series |
| Stops and freeze, execution, fill, order and expiration | Points and MT5 mode or flag codes | Diagnostic metadata grants no trading authority |
| Margin BUY and SELL | Read-only estimates in USD for one lot | Snapshot conditions can change. Linear scaling is a research estimate |
| Spread | Median of eligible samples rounded up to a tick, or explicit pips | At least 20 samples and latest within two sampling intervals |
| Commission and fees | Negative of attributed charges divided by total opening lots, USD/lot round trip, converted with loss USD/pip | At least 3 completed positions, refresh within 7 days, demo only |
| Slippage | Volume-weighted adverse and favorable pips per executed side | Automatic round trip uses twice adverse only, requiring complete matches and the same position threshold |
| Latency | MT5 tick call and whole worker snapshot in milliseconds, including that call | Network and broker execution times unavailable. Only explicitly additional impact in pips is charged. Never add a delay already covered by slippage |
| Swap BUY and SELL | Signed debit pips per H1 bar or per rollover, USD/lot when convertible | Credits are negative. Disabled mode is zero. Points use point / pip. Deposit currency requires directional tick conversion. Unsupported modes need owner assumptions |
| Capital, risk, proposed stop | Hypothetical USD, percent, pips | Independent of the account balance. The configured risk ceiling remains unchanged |

Provenance uses BROKER_REPORTED, OBSERVED, HISTORY_DERIVED and OWNER_ASSUMPTION, with UNAVAILABLE, STALE and INVALID for evidence problems. The validation panel shows effective values, units, timestamps, sample counts and expiry where applicable. Owner inputs have no automatic expiry. A scenario multiplier or simulation size is a research assumption even when based on evidence.

### Observation and history limits

SQLite WAL retains samples for 1–365 days (default 30). Sample every 30–3600 seconds (default 60) at most once per tick timestamp. Reject wrong identity, symbol, invalid bid/ask, unverified time and ticks older than 10 seconds. Select 1, 24, 168 or 720 hours. Current spread expires after 10 seconds. Coverage is occupied sampling intervals divided by expected intervals including closures. Summary uses arithmetic mean, linear-interpolated percentiles and population standard deviation. Age is seconds since the latest sample. Hour groups use the measured broker clock offset at collection. Earlier samples without session evidence remain outside those groups.

The [deal history API](https://www.mql5.com/en/docs/python_metatrader5/mt5historydealsget_py) supplies a bounded 30-day read. More than 20,000 rows per history type fails closed. [Deal properties](https://www.mql5.com/en/docs/constants/tradingconstants/dealproperties) distinguish entry, exit, fee and commission. Aggregate same-direction partial entries and opposite closes by position. Exclude incomplete volumes, reversals, ambiguous position records and net rebates. Separately charged fees need an attributable position. Unallocated charges block commission estimation. Slippage matches the [specified order price](https://www.mql5.com/en/docs/constants/tradingconstants/orderproperties) to the fill using symbol, order, position, direction, volume and timestamps. Missing order evidence leaves the corresponding estimate unavailable. No raw deal history enters Mermaid.

### Calendar, volume and scenarios

[Symbol swap properties](https://www.mql5.com/en/docs/constants/environment_state/marketinfoconstants) do not establish a verified historical cutoff. The owner may specify a UTC hour and Monday–Friday triple day (1–5). H1 replay counts weekday boundaries after entry through the simulated exit bar close, including the triple multiplier. Intrabar timing, holidays, DST and changing broker schedules remain unknown. Hourly approximation uses only explicit owner rates.

Simulation size uses the smaller of risk budget divided by estimated stop loss per lot, capital divided by twice the larger one-lot margin, and broker/research maxima. Include spread, fees, slippage, additional latency and the largest positive swap debit over six hours or one triple rollover. Reject sizes below minimum. A risk-budget failure does not imply a deposit recommendation. Actual sequential replay still applies the independent risk gate.

Owner Configured uses the entered assumptions. Evidence priority selects the configured mix. Observed Typical uses qualifying median, commission and adverse slippage with explicit remaining assumptions or supported selected swap evidence. Conservative and Stress Test multiply positive costs by configurable factors (defaults 1.25 and 2, range 1–10, stress at least conservative), divide credits by the same factor and round spread upward. Gross Diagnostic excludes every cost and is comparison-only. Compare shows each available Hold scenario per model. Cost per signal is total cost / active signals, break-even is gross / active signals, deterioration is (gross − net) / absolute gross × 100. Zero denominators are unavailable. Scenarios are independent simulations and changed spreads may change exits. No scenario confers model acceptance.
