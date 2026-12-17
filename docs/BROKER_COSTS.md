# EURUSD research costs · Section 56

Read-only demo observer, USD pins unchanged. The bridge uses [symbol_info](https://www.mql5.com/en/docs/python_metatrader5/mt5symbolinfo_py), symbol_info_tick, account_info and [order_calc_margin](https://www.mql5.com/en/docs/python_metatrader5/mt5ordercalcmargin_py). Bid and ask are the measured quote. spread is the symbol field in points. spreadPips is (ask − bid) / 0.0001. One snapshot per minute at most, last 120 retained in private SQLite state scoped to pin and template. Check its date. These are spot observations only. No historical bid/ask series or verified transaction-derived fees are claimed. Missing properties remain unavailable. Raw swap modes, rollover and long/short values are diagnostic, never silently converted.

Create costs.json in MERMAID_DATA_PATH (default data/mermaid) privately. UTF-8 JSON object up to 4096 bytes. Use exactly the keys below. Null placeholders deliberately fail validation. Replace with your own numeric assumptions including explicit zeros where justified. Use the exact configured symbol.

```json
{"version":1,"symbol":"EURUSD","spread":null,"commission":null,"slippage":null,"latency":null,"swapLong":null,"swapShort":null,"lot":null}
```

Spread, commission, slippage, latency are each round-trip pips from 0 to 100. Latency means additional adverse price impact only, excluding slippage. Do not count the same effect twice. Spread must fit the tick grid. Lot must fit broker limits and step, capped at 100. Swap is a signed estimated debit in pips per held H1 bar (−100 to 100, negative for credits), separately for BUY and SELL. No exact rollover or tick timing is inferred. These are estimated scenarios even on observed prices.

Long buys ask and sells bid. Short sells bid and buys ask. Net = executable change in pips − commission − slippage − latency − hourly debit × bars. Gross = executable change + spread. Currency uses signed price P/L, fee debit and swap separately, each times 0.0001 / tick × lot × applicable profit or loss tick value. With missing directional conversion, USD remains unavailable. Legacy import/synthetic contracts use their declared symmetric tick value and flat swap. Benchmark A observed labels retain 1.5 pips regardless of B.

Optionally add numeric capitalUSD (0.01 to 100000000) as hypothetical starting cash. Without this field, both directional margin estimates, stop/freeze levels and both directional tick values, the sequential portfolio is unavailable. Independent pip comparisons remain possible. Never put pins, keys or credentials in this file. Validate after editing and run Compare on the latest candidate. No restart or historical download is required for cost changes.
