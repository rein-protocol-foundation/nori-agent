# Engineering cost

These are estimates in person-days for engineers familiar with the system. They exclude provider charges, incident losses, approvals and unattended waiting. No timesheet or production throughput sample supports a more precise forecast. The low case assumes existing backend contracts and fast review. The high case includes one substantial iteration on hard integrations. If protected admission cannot be enforced, migration stops and the range is no longer a completion quote.

## Option A · Stabilize the current system

|Work|Days|
|---|---:|
|Verify installed executor identity, preflight and permission diagnostics|2–4|
|Reconcile active attempts, deadlines, restart, cancellation and stale review|4–8|
|Independent evidence checks and delivery reconciliation|2–4|
|Regression, Linux fault injection and paired acceptance|6–12|
|Rollout, operational checks and rollback|2–4|
|Total|16–32|

Budget 3–6 days/month for pin compatibility, plugin regressions and incident review. Avoid rebuilding fixes already shipped in 5a10b61 and 3550e8c. Initial work should confirm their live configuration and close remaining gaps. An upstream task API removal or hook change may exceed that allowance.

## Option B · Complete replacement

|Work|Days|
|---|---:|
|15 plugin implementations, including resolving the blocked row|103–195|
|Per-plugin regression|76–143|
|Shared profile, identity, storage conversion, Linux service config and observability|14–28|
|Cross-plugin security, failure injection, data and channel acceptance|12–24|
|Cutover rehearsals, backup, rollback and decommissioning|7–14|
|Total|212–404|

Includes 88–167 days of testing. Calculated by [estimate.py](poc/estimate.py) from the matrix for the plugin portion. Of 27,553 physical lines in deployed plugin directories, an estimated 50.7–70.7% might remain substantially intact. This is a size-weighted judgment, not an observed port. The operations plugin accounts for 43% of the denominator. Excluding it materially lowers expected reuse. Shared packages, Foundation, deployment scripts and tests sit outside that denominator. High reuse of code can coexist with high integration effort. The four largest plugins (operations, ACP, router and CMO) alone require 61–111 build days and 41–75 regression days.

Assume 2–5 days/month of steady maintenance for Python, Node, provider and channel releases, CLI interfaces, importer/catalog provenance and supervisory state. This deliberately gives Hermes an optimistic allowance. There is no measurement that it costs less. Existing deployment support during a long port adds further work. Two engineers with 16 focused days each per month would need about 7–13 months before dependencies and live acceptance delays.

## Planning horizons

Cumulative funding envelope = full one-time commitment plus months × steady maintenance. These numbers describe the commitment at each horizon, not days consumed by that date. They omit continued OpenClaw support during migration, favoring B.

|Months|A committed days|B committed days|Likely position with two engineers|
|---:|---:|---:|---|
|1|19–38|214–409|A can reach the first fault suite. B can test principal binding and crash recovery.|
|3|25–50|218–419|A has repeated operational samples. B can attempt coordinator and selected tool ports.|
|6|34–68|224–434|A has upgrade and incident data. Even the low B total exceeds 192 days of capacity.|
|12|52–104|236–464|A carries ongoing pin risk. B may finish, but high case exceeds 384 days. Prior support and rollback increase demand.|

Even comparing the cheapest B to the most expensive A leaves 132 days at month 12. At an illustrative half day of avoided intervention per rescued task, that would require 264 additional rescues in a year to offset. No evidence supports that volume or improvement. This is a sensitivity check, not a monetary valuation.
