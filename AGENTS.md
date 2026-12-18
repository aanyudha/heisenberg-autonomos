# Heisenberg Autonomos
## Section 54 continuity

Read docs/SESSION_HANDOFF.md and docs/MERMAID.md before changing local learning. Record milestones and unresolved checks. Preserve observer and shadow restrictions. Keep the ML interpreter isolated from MT5 and credentials. Use isolated synthetic tests with network access to providers blocked. Keep the owner specification, datasets, models, credentials and reports out of Git. Run non-probing doctor and use a mocked probe for local ML work.

Follow SCOPE.md in phase order. Keep private inputs, logs and reports under ignored data/. Use synthetic tests. No live trading, transfers, automatic Git push or secret logging. Update ROADMAP.md after tests.
# Mandatory Git Repository Policy

The project owner retains exclusive control over Git commits and remote repository updates.

Codex must never automatically:

- Stage files using git add.
- Create Git commits.
- Amend existing commits.
- Push changes to GitHub.
- Create or switch branches.
- Create Git tags or releases.
- Perform destructive Git operations.
- Modify Git history.
- Create pull requests.

Read-only Git inspection is permitted, including git status, git diff, git log, and git remote inspection.

All implementation changes must remain in the local working tree for owner review.

At the end of every development session, report:

- Added files.
- Modified files.
- Deleted files.
- Implementation summary.
- Test results.
- Security findings.
- Known limitations.
- Remaining work.
- Current Git working tree status.

Do not revert or remove the existing commit fc2bb93.

Update AGENTS.md with this mandatory policy and apply it to all future development sessions.

The owner will manually review, stage, commit, and push all changes.

Continue the current Section 53 implementation without creating any Git commits.
## Section 53 development

Preserve the owner-only Git policy above. Keep workspace.json versioned and preserve every earlier scope section. Never give MQL5 chart components trading authority. Keep the Python adapter independent and demo-only. Test native changes with mocks, compile the three reviewed MQL5 sources when MetaEditor is available and document real-environment evidence separately. Use the verification procedure in docs/WORKSPACE.md. Do not attach components, enable a broker session or submit orders during development.

## Section 55 development

Preserve the Git policy, private data boundary and Sections 1–54. Keep historical EURUSD reads isolated from operational snapshots and require demo identity, measured session time and closed bars. Use deterministic offline fixtures under isolated test profiles for acquisition, restart and browser checks. Keep shadow promotion manual. Record real evidence separately from test results. Do not run password recovery against the owner's data during tests. Update docs/SESSION_HANDOFF.md at each milestone.

## Section 55.1 development

Preserve the mandatory owner-only Git policy and all Section 55 boundaries. Use the five destinations in docs/NAVIGATION.md and the name Mermaid Logic. Keep authenticated controls reachable in both languages and display modes. Missing measurements must remain unavailable. Exercise the compiled server only with fresh isolated profiles and the offline preload during UI verification. Keep screenshots below ignored data/. Record milestones and real-world gaps in docs/SESSION_HANDOFF.md.

## Section 56

Keep SECTION_56.md intact, private and authoritative. Record milestone checks and remaining work in docs/SESSION_HANDOFF.md. Preserve the owner-only Git policy, observer and manual shadow boundaries. Use offline profiles and mocked MT5.

## Section 56 M3.1

Keep dashboard cost revisions, quote samples, aggregate history, audit evidence and screenshots under ignored data/. Use authenticated observer reads, isolated demo mocks and the offline browser preload. Keep raw deals and account identifiers out of Mermaid. Preserve costs.json compatibility and separate gross diagnostics from acceptance. No order, credential change, automatic promotion or modification of risk policy. Stop before M4.

## Sections 56 M3.2 and 57–59

Keep the private combined specification outside Git. Defer 56 M4–M10. Preserve Observer startup, Mermaid Shadow, owner-only Git operations, demo pinning and all risk limits. Verify execution only with isolated simulated brokers. Never arm a terminal during development. Record each milestone and pending supervised checks in docs/SESSION_HANDOFF.md.

## Section 60

Keep the private specification at ignored data/SECTION_60.md and back up the database, Mermaid models and audit data under ignored backups/section60 before changes. Track status in docs/section60-progress.md and root causes in docs/section60-root-cause.md. Trading permission is execution eligibility, never an observation failure. Use src/time.ts for every market-time boundary and normalize the broker offset once in Python. Do not treat TRADING_MODE as model compatibility, never bypass manifest checks and keep candidate research predictions separate from approved ones. Live soaks are read-only; record them separately from synthetic results. Preserve the owner-only Git policy.
