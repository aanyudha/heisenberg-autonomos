# Reference replay · M3

The legacy observed worker returned an absent spec and the experiment skipped B. The new v1 replay uses a normalized contract and explicit owner costs separately from the observed A reference. A still predicts the next closed H1 bid open-to-close move with a 1.5 pip threshold. Training uses four expanding development folds with purging and the last 20% of eligible decisions as a research holdout. The training label horizon for observed A remains one bar. B runs only on that holdout, so no exit label enters training. Previously inspected periods cannot establish independent performance.

Compare checks the original price, native time, clock basis, template and parameter digest plus model integrity and feature compatibility. It reconstructs signals for that frozen holdout using the exported weights and original baselines. No newer candles enter B. An evaluation ID binds model, dataset, version, libraries, reference parameters, risk configuration, timestamped broker evidence, estimates and availability reason. Old reports remain in private storage. The dashboard shows the latest replay for each candidate. The Compare action targets the newest candidate.

## Exit rules

Require six consecutive closed H1 bars after each decision for comparability. Report omissions separately, including end-of-series and weekend gaps. This complete-window subset can bias coverage. Start at the next open. Round 1.5 times decision ATR up to a whole tick, at least one tick. Target twice that distance. Evaluate executable bid for long and ask for short. A stop gap fills at the worse open. A favorable target gap is capped at target. When the open resolves neither event and both barriers are reached, count ambiguity and choose stop. Hold times count touched bars including the last, without intrabar timestamps.

- Hold keeps the original barriers through the sixth close.
- Early leaves on the first negative executable close.
- Break-even moves the stop to entry after a close at or above 1R.
- Trailing tightens to one R behind each close. Both stop changes apply from the following bar.

Gross, costs and net are sums in pips across active signals. WAIT contributes zero. See BROKER_COSTS.md for account conversion. Each independent opportunity can overlap. The separate sequential path starts flat with explicit simulated USD capital, skips overlaps, reserves double estimated directional margin, checks available capital and passes historical quotes to the existing size gate with its original risk settings, daily, weekly, drawdown, session, spread, stops and cooldown limits. Lot cannot exceed approved size. The gate reserves its own conservative fee allowance only for admission. Settlement charges the configured scenario once. With a 2R gross target and minimum 2R after fees, reward blocks are expected. No rule is loosened to generate trades. Broker margin is a snapshot estimate and the account is marked at simulated closes. This is neither a tick replay nor execution evidence.
