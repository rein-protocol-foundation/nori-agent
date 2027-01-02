# Nori-Agent development, verification and deployment record

Refs #68 and #228 · SA-OBS-02 · 2027-01-02 PST · Codex · [ACP duplicate charges](acceptance-evidence.md#acp-checkpoint-copies-and-ledger-dates).
Open. Node 24.16.0, zsh, local synthetic journals and simulated ledger.

```sh
node --test --test-concurrency=3 --test-timeout=30000 tests/{cmo-*,daily-agent-receipt*,nori-usage-*,bailian-receipt-pricing-native,ci-scope}.test.mjs
node scripts/check.mjs
git diff --check
```

On `250729f1`, 12 of 66 dispatch controls double-counted a final snapshot
and eight missed the earlier call's ledger guard. All 66 passed after the fix.
An initial combined export retained an obsolete window for a removed copy.
Eight existing reset controls also caught a false rejection. Rebuild the
endpoint inventory and align resets across the ledger dates before checking
rejection tags. The 144 new checks cover file and date order, equal increments,
explicit zero, contradictory subsets, historical IDs and restart. The wider
suite passed 5,574 with three skips (two opt-in native checks and Linux UIDs).
No live acceptance, replay or deployment. Keep the separate early rejection
of independent neighboring calls and invalid whole-file control below open.
Use matching readers and exporters. Preserve support for tagged IDs on rollback.
Leave the append-only ledger intact.

Independent review blocked `bc6e7b67` on two controls. A mixed journal
dropped a model conflict, and a repeated (22,2) snapshot could add another
24 tokens after restart. Forty of 96 new comparisons failed initially.
The reader now checks each checkpoint's provider and model independently
of the billing row and retains repeated endpoints. Another 24 cases check
the next increment and both modern and historical ledger keys. All 120
passed. The wider suite passed 5,694 with the same three skips.

Independent review blocked `310f88d1` on reset collisions and a lone
repeated snapshot after log rotation. Of 128 new controls, 88 failed before
the fix. Defer alias checks until reset evidence is available. Preserve
the physical ID and a rejection tag in new checkpoint-backed ledger keys.
All 128 passed, along with 16 additional retry and separate-thread checks.
The wider suite passed 5,838 with the same three skips. The opt-in native
test now verifies a guarded ID across a synthetic Magpie restart in CI.
No local native run. Unmatched pre-upgrade rows lack the new tag if all
matching evidence is lost.

Independent review blocked `61a19eff` on a rotated prefix plus a repeated
endpoint and concurrent call-only and mixed refreshes. Initially 48 of
72 failed. A further 16 empty-ledger cases and four of eight prefix-order
checks also failed. Check cumulative endpoints across turns, including
charges already matched to the prefix. Keep the response ID stable during
concurrent refreshes. Only the native mixed agent label carries the extra
tag, so native groupings can split while Nori's receipt stays unchanged.
All 96 controls and 66 dispatch probes passed. The wider suite passed
5,934 with the same three skips. Native mixed-label persistence and
restart checks run in CI. A call-only first write cannot supply a
checkpoint tag after the fact.

Independent review blocked `24e2083c` when a response arrived 1 ms
after its cumulative endpoint. Before the fix 32 of 64 clock comparisons
double-counted a lone final copy after rotation. Carry the checkpoint
time inside the protected interval and store the signed offset on the
mixed charge. Keep the call's timestamp and request ID. All 64 passed,
as did four independent reset cases, four protected import controls and
66 dispatch checks. The wider suite passed 6,006 with the same three
skips. The opt-in native test checks a negative offset after restart.

Independent review blocked `0739dcee` when an appended third call could
leave its terminal checkpoint unguarded. All 96 new rotation tests failed
initially. A further eight of 24 clock controls caught a predecessor with
a later timestamp. Use all validated calls for the terminal guard and
prefer physical succession over timestamps. The two-candidate limit still
bounds ambiguity checks on old keys. All 120 and the 66 dispatch checks
passed. The wider suite passed 6,126 with the same three skips.

Independent review blocked `87e2565d` when a repeated snapshot preceded
its physical increment by 1 ms on the clock. Initially 64 of 128 rotation
cases failed. Keeping the earliest visible observation still missed all
16 late repeats. Requiring reset evidence only on the first increment
then rejected 16 legitimate earlier totals. Keep the earliest observed
clock along an unambiguous reset sequence and mark those native labels
with `.r`. The receipt label and request ID remain unchanged. Native
agent groupings can split for cumulative reset sequences too. Another
32 controls cover independent resets and their repeated snapshots.
All 192 and 66 dispatch controls passed. The wider suite passed 6,318
with the same three skips. CI exercises reset metadata after restart.

Independent review blocked `0d30dff9` when a backdated repeat arrived
after a confirmed reset was already charged. Of 128 new controls, 96
failed before the fix. Using midnight for a hidden reset then failed 12
of 16 overnight checks. Preserve the first explicit zero or the previous
sample on a direct decrease. Omit private reset times. In the earlier
clock control the apparent independent step fell after zero. Keep that
sample as a rejection case and accept the control 1 ms before zero.
A repeat sharing its endpoint with a distinct reset still preserves its
preceding increment. All 149 new checks, including five export validation
cases, and the 66 dispatch controls passed. The wider suite passed 6,467
with the same three skips. CI checks the new native offset after restart.

Independent review blocked `a6f16a74` after a direct decrease. The
second snapshot arrived 1 ms earlier by clock than the first, and its
repeated copy charged another 12 tokens after rotation. Of 192 controls,
52 recharged and 48 refused the initial mixed allocation when a separate
root copied the reset itself. The latter also failed on `250729f1`.
Preserve observed journal order separately from the numerical baseline.
A reset copy with the same physical ID keeps its constraints and old keys
while the verified responses own the charge. All 192 controls, 40 conflict
and ledger cases, six import validation cases and 66 dispatch checks passed.
The wider suite passed 6,705 with the same three skips.

Independent review blocked `bebb9522` because returning to the initial
total after a confirmed reset excluded the first charge. All 192 legal
reset controls initially failed. The first fix still missed 32 cases
where another file continued from the reset. A further 96 clock collisions
and 16 split continuations exposed the same ambiguity in suffix selection.
Record the initial step and observed reset together, then follow the actual
increments across copies. Of the 96 clock cases, 12 have their only closing
snapshot before an explicit zero and the corresponding call after it.
Both the baseline and this reader refuse those 12 without a write.
The baseline also refuses a separate control with a single call in the
next turn arriving 1 ms after a reset step duplicated in a separate root.
All 375 new assertions, including 32 detached repeats and seven protected
import checks, and the 66 dispatch controls passed. The wider suite
passed 7,080 with the same three skips.

Independent review blocked `5e72d7c5`. Of 288 new controls, 32 rejected
the initial step when a longer journal revealed a reset after the first
refresh. Another 96 rejected an earlier independent step in a second root.
The baseline accepted 48 representative controls. Use the new physical
relationship for a matching charge, and otherwise compare with the earliest
confirmed reset boundary. Of 32 additional clock checks, 16 initially
allowed a later zero to override the recorded boundary. Another 32 detached
repeats of the first step after reset passed through without proof. These
now refuse writes. All 352 new checks and 66 dispatch controls passed.
The wider suite passed 7,432 with the same three skips.

Independent review blocked `7c017b1f`. Removing the two calls but keeping
the full cumulative journal and its final copy raised 24 tokens to 48.
All 144 rotation checks failed before the fix. Mixed charges now retain
the terminal transition on the native agent label. All 144 checks reject
the second write, and 16 independent reset controls and 66 dispatch checks
pass. The wider suite passed 7,592 with the same three skips. The native
restart test now also removes the calls and retries with both checkpoints.
CI runs that test. Both readers still double-count an isolated (22,2)
followed only by a replacement (11,1) to (22,2) prefix ending 1 ms earlier.

Independent review blocked `a62ae784`. A copy of an unchanged endpoint in
a later turn could disagree on the model or counters without stopping a
write. Of 144 new comparisons, 104 failed before the fix. Keep the last
advancing step when inserting repeats and reject its charge on conflict.
All 120 conflicting copies now refuse refresh before POST and 24 matching
copies pass retries. Direct reads retain an unrelated thread. A separate
probe with that thread in the rejected protected file could not recover
its row in 90 cases. Do not rely on partial recovery from an invalid file.
All 66 dispatch checks passed. The wider suite passed 7,736 with the
same three skips.

Independent review blocked `24d3343b` despite passing CI. With a reset
before midnight, reporting the later date first refused the earlier
charge in 72 of 192 comparisons. Match the exact pair of physical steps
across the ledger query dates, including the 25-hour cutoff. Mixed
charges now carry the full terminal ID. A short prefix cannot prove
independence. The 192 comparisons now keep both ten-token charges.
In 80 more controls, 24 initial expectations overlooked a valid clock
or a restored continuous journal. Start without earlier history to
isolate the pair check. All 80 and seven protected import checks passed.
All 66 dispatch checks passed. The wider suite passed 8,015 with the same
three skips. Recheck the longer native label in CI.

Independent review blocked `95f77338`. With the reset step shared across
files, 72 of 192 checks refused the earlier receipt. Trace an unambiguous
continuation back to the reset using full transition identities. Outside
the private window, transmit only dedicated digests. All 192 checks now
keep three charges totaling 48 tokens. Another 128 controls test missing
or changed links, mixed evidence and root order. In two of those controls
the combined mixed export at 25 hours already failed before ledger lookup
on `250729f1` and `95f77338`. Those still require refusal with zero POST.
Ten more checks cover protected link validation. All 330 assertions and
66 dispatch controls passed. The wider suite passed 8,345 with the same
three skips.

Independent review blocked `670c0ea7`. Two files sharing (11,1) between
consecutive resets lost 36 tokens on reverse reporting in 48 of 256 cases.
Pair the advancing steps on either side of each reset. Trace the exact
steps across files and require a reset on the path. All 256 cases now
retain 60 tokens. Another 144 cases cover three files with ordinary
increments, gaps and turn mismatches. Five additional import checks reject
reversed or ambiguous links, cycles and incorrect reset evidence. All 66
dispatch controls passed. The wider suite passed 8,750 with the same
three skips.

Independent review blocked `1eb9c68e`. In 144 of 192 initial controls,
two files sharing a reset step lost the first charge or refused refresh.
Trace the complete reset chain before removing a suspected copy and use
the same proof when comparing totals. Rebuild those links on import.
All 192 controls keep four charges totaling 60 tokens, including clocks
that coincide or differ by one millisecond. Another 96 checks cover six
file orders, older ledger keys, a previously charged suffix, gaps and
branches. Ambiguous paths refused refresh before POST. All 66 dispatch
controls passed. The wider suite passed 9,038 with the same three skips.

Independent review blocked `0b4185e0`. Mixed journals filtered the first
increment before checking reset evidence. All 32 equal-clock cases failed
while the 64 one-millisecond controls passed. Defer mixed reconciliation
until every source has supplied its reset evidence. All 96 controls now
retain 48 or 60 tokens, skip retries and block an isolated tail after
rotation. Another 32 reject missing or excessive counts and conflicting
models or reasoning before POST. A separate in-memory run also passed
96 controls with any optional tail in another root. All 66 dispatch
checks passed. The wider suite passed 9,166 with the same three skips.

Independent review blocked `ad8fc05e`. Filtering a shared ordinary
checkpoint lost the order of a later reset. After rotation 144 of 288
checks charged the remaining tail again. Recording order first fixed
those cases. A third file containing a repeat exposed 16 failures in
96 additional controls. Trace the copied observation back to the
advancing step across files. All 384 controls now keep 36 or 29 tokens,
refuse a rotated tail before POST and skip all three charges on retry.
All 66 dispatch checks passed. The wider suite passed 9,550 with the
same three skips.

Independent review blocked `693629d6`. A neighboring suffix left a
dangling historical key. A reset after a copied ordinary increment also
lost its predecessor when the later date was reported first. Of 224
controls, 72 failed before the fix. Keep the historical keys on the
surviving step and follow the last advancing observation through copies.
Resolve exact reset chains first, which restored 64 equal-clock controls
that failed during development. All 400 new checks and 66 dispatch
controls passed. The wider suite passed 9,950 with the same three skips.

One separate export control remains open. Put (22,2) → (33,3) and
a later (33,3) → next-day (22,2) in separate files in one root. Put
the two observations of (33,3) together only in another root. Export
the roots separately. The first export already reports incomplete
coverage without the connecting file. All 32 daily and wide controls
still refuse the incomplete input as on `693629d6`. The baseline instead
accepted four charges where the earlier date should have two. Do not
override an export's reported failure. The three-root controls with
each journal exported separately pass.

Independent review blocked `242f6035` for a duplicate charge when a zero
followed both a call and a checkpoint. On the baseline and that head,
12 of 108 direct and daily controls charged 20 tokens instead of ten.
Match the opaque time blocks of ledger-only records to the same reset
intervals as daily rows. A zero between the two or exactly at the later
call keeps both charges. Six combined wide controls still refuse the
first checkpoint as on the baseline, before a ledger comparison.
All 294 added checks passed, including those refusals and malformed
guard controls. Use matching exporter and reader versions. Three-field
guards from earlier development builds lack the block proof and fail
validation. All 66 dispatch controls passed. The wider suite passed
10,244 with the same three skips.

Independent review blocked `3a1bb6b3`. Repeats on opposite sides of a
reset shared a timestamp and counters but followed different increments.
Of 384 controls, 168 failed. Coalescing observations at the exact time of
the advance still failed 56 of 128 controls with a one-millisecond delay.
Include the last advancing checkpoint in the ID of each unchanged nonzero
observation. Keep the original billable IDs. All 384 now pass with clock
offsets of −1, 0 and +1 ms, with and without an explicit zero. Both
cumulative and mixed journals retain three charges totaling 48 tokens.
Another 288 in-memory conflict controls refused before POST and 288
rotation controls added no charge. All 66 dispatch checks passed. The
wider suite passed 10,628 with the same three skips.

Independent review blocked `db105d33`. A shared repeat followed by a
reset and a return to the original total lost the first 24 tokens in
96 of 144 controls. Resolve the repeat's predecessor before matching
post-reset totals. All 456 new checks pass, including historical keys,
conflicts and reversed retries. In 16 three-file cases an earlier export
already removed the initial row. The resulting cycle now blocks the
refresh before POST. Direct reads and joint exports retain 48 tokens.
Another synthetic control split mixed calls across roots so that one
root lacked calls for its initial cumulative value. The baseline
refused 136 of 144. The revised reader still refuses 88 of those cases.
All 66 dispatch controls passed. The wider suite passed 11,084 with
the same three skips.

Independent review blocked `ee3621e5`. A file resumed at a repeated
(22,2) and advanced to (33,3) before resetting. Of 240 controls with a
one-millisecond offset, 176 rejected valid usage. Resolving all aliases
on ordinary increments then broke 16 existing same-clock reset controls.
The reader now follows copies on ordinary and opaque links while excluding
post-reset increments that could replace the start of their own history.
The repeated snapshot case keeps four charges totaling 60 tokens.
Another 360 in-memory controls with three advances passed. When the shared
step was itself an increment, eight mixed-journal controls still refused
a call on the other side of an explicit zero. Both `250729f1` and
`ee3621e5` refused those eight controls as well.
All 408 new regressions and 66 dispatch controls passed. The wider
suite passed 11,492 with the same three skips. Scaffold and whitespace
checks passed. Native persistence remains for CI.

Independent review blocked `510b2a45`. Two fragments could start at
either (33,3) or (22,2) across a reset. The reader chose 60 tokens even
when the original journal recorded 72. It now checks which advances
and resets the same journal or protected export witnessed together.
Without evidence of the order it excludes both possible first charges
and refuses the refresh before POST. A continuous journal establishes
the correct total in either direction. Both retries skip four charges.
All 288 new cases and 66 dispatch controls passed. The wider suite passed
11,780 with the same three skips. Scaffold and whitespace checks passed.
In 24 separate controls an already incomplete export containing both
ambiguous fragments remained invalid even with another file proving
the order. Include that evidence before producing the export.

Independent review blocked `7f7454c5`. Repeating (33,3) one millisecond
after an advance let the reader choose 60 tokens without proving the
order. Of 192 new controls, 144 initially failed. The reader now follows
repeats to the last advance before comparing the possible starts. It
traces observed successors from each reset so a copied fragment cannot
hide a longer journal's ordering. All 168 contradictory histories refused
to POST. Six still displayed a disputed amount on partial receipts until
the reader excluded both possible starts. Another 192 in-memory controls
with repeats on both ends and two intervening increments passed.
All 552 new regressions and 66 dispatch controls passed. The wider
suite passed 12,332 with the same three skips. Scaffold and whitespace
checks passed. Native persistence remains for CI.

Independent review blocked `7aee554e`. Splitting the reset and its
successor across files allowed all 96 ambiguous orders to POST. The
reader now follows shared physical steps across the entire selection.
It no longer requires both observations in one journal or export.
All 288 three-file controls passed, including both proven histories.
Another 384 in-memory checks with four fragments passed.

The first wider run exposed 32 earlier tests that assumed (33,3)
preceded (44,4). The last (33,3) had the same identity as the first.
Two continuous journals containing all the supplied fragments proved
that both 84 and 96 tokens were possible, or 96 and 108 with one more
advance. Those tests now require zero POSTs for the original fragments,
then check both amounts and reverse retries with the corresponding
continuous evidence. All 288 same-directory controls and 66 dispatch
checks passed. The wider suite passed 12,620 with the same three skips.
Scaffold and whitespace checks passed. Native persistence remains for CI.

Independent review blocked `0da426ef`. At the second reset, checking
only the local predecessor lost the ambiguity from the first reset.
All 96 cases without a proven order posted 108 tokens even though 132
was also possible. The reader now compares each proposed start with
the original chain before joining any copies. All 384 four-file cases
passed, including both proven orders, contradictory histories and
reverse retries. Another 768 five-file controls passed with either an
intervening advance or a third reset. All 66 dispatch checks passed.
The wider suite passed 13,004 with the same three skips. Scaffold and
whitespace checks passed. Native persistence remains for CI.

Independent review blocked `faa58965`. With alternating resets and
increments, tracing either candidate start could lead back to itself.
Of 416 new checks, 208 initially allowed writes without a consistent
history. The reader now checks all predecessor edges together before
dropping a copy. All 416 passed, including confirmed histories worth
120 or 132 tokens. An additional 1,454 in-memory checks of cycles with
three to six totals and 416 same-directory controls with explicit zeros
passed. All 66 dispatch checks passed. The wider suite passed 13,420
with the same three skips. Scaffold and whitespace checks passed.
Native persistence remains for CI.

Independent review blocked `538dc339`. Repeating the entire sequence
(11,1) → (22,2) across a reset in one millisecond lost two charges.
Of 224 initial cases, 192 failed. Later occurrences of each advancing
transition now get their own IDs within a journal. Complete copies agree
on those IDs. A shorter file starting one step before the reset can
leave the starting amount ambiguous. Eight additional probes exposed
that case. The reader now refuses it without evidence of the order.
All 352 new checks and 80 in-memory controls passed. The two runs total
48 tokens, or 132 with the independent thread. Three runs total 72.
All 66 dispatch checks passed. The wider suite passed 13,772 with
the same three skips. Scaffold and whitespace checks passed. Native
persistence remains for CI.

Independent review blocked `0b4cd411`. A shorter journal could shift
the occurrence numbers of successive resets and add 24 tokens to an
existing 48. In the first 288 cases, 96 allowed an ambiguous charge.
Checking only the preceding edge was insufficient. Compare the distinct
resets at the same turn, total and timestamp with the resets each
candidate start precedes. A confirmed earlier start permits the extra
charge. Otherwise the ambiguous refresh makes no POST. All 352 new
cases and 66 dispatch checks passed. In 14,039 synthetic direct reads
of three to six snapshots with a suffix, a final snapshot alone always
preserved the exact total. Longer suffixes either preserved the total
or failed closed. The wider suite passed 14,124 with the same three
skips. Scaffold and whitespace checks passed. Native persistence remains
for CI.

Independent review blocked `b4e70a35`. A zero timestamped one
millisecond after the nonzero snapshots could give the same step
different local interval IDs across roots. A later copy overwrote the
earlier assignment. Of 216 new checks, 12 failed in the initial or
reverse order. Reset comparisons now use the underlying turn from the
daily and enclosing exports. All 216 passed across six orders and four
read paths. Six more import controls confirmed matching turn assignments
and rejected contradictions. Another 6,156 skewed-clock comparisons and
3,015 direct reads with multiple distinct zero timestamps preserved the
exact amount or refused ambiguous suffixes. All 66 dispatch checks passed.
The wider suite passed 14,346 with the same three skips. Scaffold and
whitespace checks passed. Native persistence remains for CI.

Independent review blocked `d9370b8b`. Without a reset, two journals
could identify each other's starting observations as copies and charge
only 12 of 36 tokens. Initially 192 of 256 checks failed. Check proposed
joins for cycles before dropping rows, including adjacent observations.
A further 96 checks cover three files and a separate thread across
midnight. The first run of those checks used the wall clock to read
synthetic exports, so 36 receipt assertions saw expired files. Using the
fixture clock for both reads and refreshes confirmed that independent
charges remain visible. All 352 passed, along with 512 additional
comparisons, 2,538 enumerated timestamp and suffix cases and all 66
dispatch checks. The wider suite passed 14,698 with the same three
skips. Scaffold and whitespace checks passed. Native persistence remains
for CI.

Independent review blocked `e6401041`. File order showed a reset one
millisecond across midnight between equal (22,2) totals. All 96 initial
cases refused the day containing both totals. Following physical reset
links restored that day. Splitting the file at the reset then exposed 48
cases where a copy displaced the initial charge, and placing the reset
just beyond 25 hours exposed 24 more. Protect the initial charge before
joining copies, using opaque links beyond the context window. The first
wider run caught an overly permissive fallback when a protected file
lacked an in-day reset pair. A visible reset still requires its pair.
All 576 new cases, 504 additional ambiguous-order controls and 66 dispatch
checks passed. The wider suite passed 15,274 with the same three skips.
Scaffold and whitespace checks passed. Native persistence remains for CI.

Independent review blocked `f45d0b75`. A final copy after a reset shared
the first step's local occurrence number. Five cache reads became ten
even though the total stayed at 36 tokens. Keep each file's original
subset evidence through endpoint reconciliation. Refuse ambiguous
completion before writing. Initially 112 of 288 checks failed. All 288
now pass across cache reads, writes, reasoning, complete copies, distinct
clocks and retries. Another 288 controls used explicit zero reasoning
and checked completion at a distinct time. All 66 dispatch checks and
15,562 wider tests passed with the same three skips. Scaffold and
whitespace checks passed. Native persistence remains for CI.

Independent review blocked `d47528eb`. A repeat after a reset could
share the first charge's time and double its cache count from five to
ten. Match repeats by time and group them by the advance they describe.
Of 576 new cases, 240 initially failed. The first fix left 16 failures
where a selected repeat counted as an outside charge. The baseline
also refused the distinct-time cache control. Removing the intermediate
repeat exposed another 432 failures in 576 checks. One same-day repeat
now supplies the endpoint without needing another copy. All 1,152 cases,
576 further controls with extra repeats and 66 dispatch checks passed.
The wider suite passed 16,714 with the same three skips. Scaffold and
whitespace checks passed. Native persistence remains for CI.

Independent review blocked `8903431e`. A copy of the last two snapshots
assigned the same late cache report to charges on both sides of a reset.
The reader now binds each same-day report to the increment in its own
file before comparing copies. Initially 288 of 720 new cases failed.
All 720 passed after the fix, including complete and single-row copies,
cache reads, writes, reasoning and retries. An extra 720 controls added a
repeat between the reset and the report. Those and all 66 dispatch checks
passed. The wider suite passed 17,434 with the same three skips. Scaffold
and whitespace checks passed. Native persistence remains for CI.

Independent review blocked `fc25b82a`. A sparse two-step copy and an
isolated final report could leave two possible owners for one subset.
Three file orders allowed a write and three refused it. Compare all
candidate endpoints before folding the copy and count the duplicate
once. The 288 ambiguous cases initially failed on the first refresh or
its reverse. All 432 new cases now pass, including explicit zeros. Another
432 checks reversed the clock skew and used matching nonzero controls.
All passed, as did 144 mixed-journal checks and 66 dispatch controls.
The wider suite passed 17,866 with the same three skips. Scaffold and
whitespace checks passed. Native persistence remains for CI.

The reviewer also found that after two (11,1) calls with cumulative
(11,1) and (22,2), retaining only the **first** snapshot can charge it
again. This remains open on both the baseline and this branch.

A separate baseline limitation remains. With three calls of (11,1) and
checkpoints (11,1), (22,2), (22,2), (33,3), putting the last **two**
snapshots together in a separate fallback root causes an ambiguous
multi-call allocation. Both `250729f1` and the current reader refuse
all four read paths. This control is separate from a single final copy.

Refs #68 and #228 · SA-OBS-02 · 2027-01-01 PST · Codex · [Protected ACP export](acceptance-evidence.md#narrowing-a-protected-acp-export).
Open, offline checks only. Node 24.16.0, existing local dependencies, zsh.

```sh
node --test --test-concurrency=3 --test-timeout=30000 tests/{cmo-*,daily-agent-receipt*,nori-usage-*,bailian-receipt-pricing-native,ci-scope}.test.mjs
node scripts/check.mjs
git diff --check
```

On `c40449b9`, 4 of 54 dispatch comparisons failed. After the fix all 54
passed. The initial wider suite passed 3,099 with no failures. Independent
review then reproduced a second charge when the call was exactly 25 hours
past the checkpoint day's end. Of the 32 boundary cases, 24 failed before
the correction. All 32 and an additional unrelated-row control now pass.
The wider suite then passed 3,132. A second independent review found that
only one root might see a reset, separating matching records before the
window check. Twelve of 16 additional cases failed initially. All 16 pass
after aligning sequences across roots before selecting dates. The wider
suite passed 3,148 with no failures. A third review found that another
turn could trigger a daily selection and hide a distant ledger key from
a separate file. Twelve of 24 new checks failed before correction. All 24
and four reset controls passed with the enclosing keys retained. The
wider suite passed 3,176 with no failures. A fourth review reproduced
a second charge for a checkpoint visible only in a daily selection.
Eight of the initial 24 cases failed. The reader now checks identities
from every selection against the enclosing reset intervals. All 48 cases
with explicit zero and nonzero calls passed. The wider suite passed 3,224.
A fifth review found that neighbors outside the enclosing interval had
only opaque metadata. Ten of 24 new checks failed before retaining those
keys. All 24 and two private-time reset controls now pass. The wider suite
passed 3,250 with no failures. The sixth review reproduced a missed reset
when one file used a daily selection and another used its enclosing data.
Twelve of 32 checks failed initially. All 32 and another 32 with the call
and checkpoint dates exchanged passed after retaining the original time
and reset intervals. The wider suite passed 3,282 with no failures.
The seventh review found that a reset at least 25 hours after the end of
the day could separate a call from its checkpoint across files. Of 96
additional cases, 24 failed before the fix. Assigning both identities in
one pass across the daily and enclosing data passed all 128 reset cases.
The wider suite passed 3,378 with no failures.
The eighth review found that a neighboring copy of the same response
could override another file's time across a reset. Six of 36 cases failed
on `39a9b1f6`. Keeping each timestamp with its own reference passed all
36 across both file orders, both posting orders and the old ledger key.
The wider suite passed 3,414 with no failures.
The ninth review reproduced a duplicate when a separate export without
a daily selection held the distant key. The simulated ledger now filters
reported rows by the requested dates. Sixteen of 32 checks failed on
`33fbb406`. All 32 passed after checking both dated rows and opaque
neighbor keys against that query. Independent turns remained billable.
The wider suite passed 3,446 with no failures.
The tenth review found that a zero baseline in the call file could
exclude a valid increment from another file. On `b6ebdbe3`, 28 of 150
new comparisons failed. All passed after including the receipt dates
that can see the call, including the last millisecond on either side of
the window. The zero baseline has no billable row. The wider suite
passed 3,596 with no failures.
The eleventh review reproduced the same rejection with a nonzero
checkpoint beside the call. On `c38e943c`, 24 of 128 comparisons failed.
All 128 passed after selecting the affected dates for mixed turns across
roots. Four earlier tests expected a refusal even after a reset. Direct
and single-day reads confirmed independent IDs on either side, now
checked against the wide result. Without the reset, the duplicate remains
blocked. The wider suite passed 3,724 with no failures.
The twelfth review found that an exporter could discard both candidates
before another file supplied the intervening reset. Four of 16 cases
failed on `410420f0`. All passed after moving that decision to the reader.
Both file orders and both date orders preserve the direct-read IDs only
with a reset between charges. Earlier, later and absent resets produced
zero simulated writes. The wider suite passed 3,740 with no failures.
The thirteenth review found a false rejection when a call 24.5 hours
beyond the receipt date fell just outside the enclosing export. On
`c51f5549`, 60 of 90 cases failed. Using the nearest private observation
on either side to select visible days fixed all 90 without exporting
its timestamp. The dispatch comparison passed 54 of 54. The wider suite
passed 3,830 with no failures.
The fourteenth review found that a response after a reset could take
the anonymous interval of its earlier copy. On `cf0fe36f`, 90 of 108
new cases failed. A timestamp-only correction still failed eight earlier
direct and daily checks. Binding each reference to its own timestamp
or private window fixed all 108 cases across six file orders, both
reporting orders and prior ledger IDs. The original 54 comparisons
passed. The wider suite passed 3,938 with no failures.
The fifteenth review found that a daily reset interval could hide the
earlier part of the same interval in a wider file. On `45e44508`, 30 of
54 new cases failed. Combining overlapping spans for the same reset
restored prior-day ledger checks even when the daily view clipped both
ends. All 54 passed, as did 720 additional in-memory comparisons varying
the prior call and reset times. The wider suite passed 3,992 with no
failures.
The sixteenth review found a private copy borrowing the timestamp of a
visible copy in the same file when the export dates changed. Six of 108
cases failed on `63d6fa98`. Removing the time check also broke reset
alignment across files. Comparing private observations by ID and window
instead fixed all 108 cases without exporting the private timestamp.
Another 1,152 in-memory comparisons passed with the copies in separate
journals under one root. The wider suite passed 4,100 with no failures.
The seventeenth review found a second charge when two files ended on
different days. Either the call or the reset could be private in only
one file. On `6ed3a746`, 56 of 96 cases failed. Both sides now provide
matching opaque blocks when the enclosing interval spans dates. All 96
passed, including independent charges when the reset precedes the call.
Another 48 in-memory comparisons with different start dates passed with
the control call inside the lookup window. A control 26 hours before
the day was refused by the distant-key guard. An 850-call compressed
export narrowed successfully and a malformed block failed validation.
The original 54 comparisons passed. The wider suite passed 4,197 with
no failures.
The eighteenth review found that two complete copies with different
dates in one file blocked the first charge. All 36 fixed three-day
cases failed on `4ebe93c3`. Checking the evidence for each timestamp
separately preserves the whole-interval conflict while allowing the
daily reader to check reset boundaries and ledger keys. All 144 fixed
and moving interval cases passed. Fourteen controls rejected incomplete
or conflicting observations and malformed scans. Another 72 in-memory
cases passed with reversed copy order and six reset times. The original
54 comparisons passed. The wider suite passed 4,247 with no failures.
The nineteenth review found that a distant copy without a billable row
lost its ledger check. A copy after a reset could also block a valid
earlier charge. On `42dd6abe`, 16 of 52 cases failed. Retaining the
time and reset assignment of each in-range observation fixed all 52.
Another 100 in-memory cases passed with reversed event order and more
boundary times. Invalid indices, duplicate references, out-of-range
times and malformed blocks were rejected. All 54 original comparisons
passed. The wider suite passed 4,299 with no failures.
The twentieth review found that an already charged response beyond the
ledger query dates could be charged again as a checkpoint before a reset.
On `5eaf864e`, 28 of 96 cases failed. The reader now checks aliases of
the same response across resets without combining their counters.
All 96 passed, including one millisecond on either side of the ledger
cutoff, both reporting orders, legacy step keys and independent responses.
Another 288 in-memory comparisons varied the earlier copy's timestamp.
The original 54 comparisons passed. The wider suite passed 4,395 with
no failures.
The twenty-first review found that a second file could claim a private
call before an earlier reset. On `387d4067`, 30 of 96 cases failed.
Comparing the closing times of matching intervals fixed all 96 across
six file orders, including the reset instant and one millisecond on
either side. Another 288 in-memory comparisons passed with different
cutoffs and the call stored together with or separately from the later
reset. The original 54 comparisons passed. The wider suite passed
4,491 with no failures.
The twenty-second review found a valid call rejected when one reset
was visible and the other was after midnight. On `67a5d307`, 66 of 144
cases failed, including cases where both resets were clipped. The reader
now compares the resets that enclose each observation using receipt
boundaries and opaque blocks. All 144 cases passed across six root orders,
four read paths and matching or excessive usage. Another 960 in-memory
checks varied the second reset and the call time. The original 54
comparisons passed. The wider suite passed 4,635 with no failures.
The twenty-third review found that a call from a separate wide file
could escape the recovered checkpoint's limit. On `247db31c`, 12 of
80 cases failed. The reader now checks the preceding call's time block
against the recovery in the other file. All 80 passed across both file
orders and five read paths, including the recovery instant and one
millisecond on either side. Another 480 in-memory cases exercised zero
and nonzero baselines at three different distances from midnight.
All 54 original comparisons passed. The wider suite passed 4,715 with
no failures.
The twenty-fourth review found a visible row hiding an out-of-range
copy of the same response in a separate file. On `f10109e8`, 12 of
108 cases charged the same 10 tokens twice. The reader now checks the
ledger query window for each observation, keeping the private copy
separate from the row time. All 108 passed, covering both ledger
boundaries to the millisecond, both reporting orders, separate files,
reversed copies and historical keys. Another 576 in-memory checks varied
the spacing of the copies. All 54 original comparisons passed. The
wider suite passed 4,823 with no failures.
The twenty-fifth review found a third root could assign a call to a
reset interval without its checkpoint. On `a9c8b6a5`, 48 of 90 cases
failed, including reverse-order direct and daily ledger checks. The
reader now assigns both observations using the same boundaries.
All 90 cases passed across six file orders. A further test covered
old exports, hidden timestamps and invalid step windows. Another 900
in-memory comparisons varied the checkpoint and reset times. Two
1,900-step stress cases exceeded the transport limit during development.
Reusing recovery blocks brought all six staggered-call cases below
8,000,000 bytes. The 54 original comparisons passed. The wider suite
passed 4,914 with no failures.

Review 26 found that one file could bind a November 5 checkpoint to a
November 6 call before another file supplied the intervening reset.
On `904a172b`, 60 of 120 checks failed. Neighboring step IDs now travel
with their historical keys until the reader aligns all reset intervals.
All 120 passed across direct reads, daily exports, separate and combined
wide exports, both date and file orders and a pre-existing ledger key.
The original 54 passed. The wider suite passed 5,034 with three skips.
An independent control changes the call from (8,2) to (9,2) after the
reset. The first root rejects unequal totals before seeing the other
root's reset. Direct reads also reproduce this on `c40449b9`. This is
another case of the early rejection described below.

Review 27 found that a combined export could omit November 4 after
another root separated its checkpoint from a November 6 call. On
`6f9252d0`, 12 of 72 checks lost that day at or beyond the 25-hour
boundary. The exporter now selects the displaced increment's own date.
All 72 passed, including both ledger orders and the historical key.
Varying the checkpoint and reset times passed 576 more comparisons.
The original 54 passed. The wider suite passed 5,106 with three skips.

Review 28 repeated the November 4 checkpoint in the root with the reset.
On `25c2353f`, the merged inventory hid the local displacement and 12 of
180 comparisons rejected valid usage. Each root now records displaced
dates before reconciliation. All 180 passed across direct reads, daily
and wide exports, separate and combined files, and both ledger orders
and historical keys. Varying the times passed another 1,440 comparisons.
The original 54 passed. The wider suite passed 5,214 with three skips.

Review 29 found a reset file containing only the first (1,1) checkpoint
of a sequence ending at (9,3). On `06023df5`, 24 of 216 comparisons
rejected a valid (8,2) call because the reader applied the first step's
capacity to the whole sequence. The reader now preserves local interval
amounts and checks the full set of distinct steps together. All 216
passed across six file orders, including 120 cases that rejected excess
input, output, reasoning or cache usage without a write. Varying the
first step and the reset time passed 1,944 additional comparisons.
The original 54 passed. The wider suite passed 5,430 with three skips.

A separate invalid-export control still fails closed as on `c40449b9`.
Remove the local call from the checkpoint file, leaving a bad (11,3)
snapshot reporting 15, a zero recovery, then a valid (8,2) step on the
next day. Put the matching call in another root before midnight. The
invalid wide checkpoint export blocks narrowing even though a new daily
export can use the recovered baseline. With these inputs 20 of 80
controls still rejected valid usage, down from 26 mismatches on the
baseline where six mixed imports also admitted excess usage.
Two opt-in native checks and a Linux UID check skipped locally. Scaffold and whitespace
checks passed. Coverage includes 23/25-hour days, both ledger orders,
historical step IDs, missing versus zero input, and two roots exported
together or separately. A whole-interval export keeps its original rows.

Three independent synthetic controls still reproduce on direct reads.
For one thread, copy just the final checkpoint of (11,1) followed by
(22,2) into another journal. The reader counts 48 tokens instead of 24.
Separately, give one root a prior-day (11,1,0) step and today's independent
(8,2,1) call in the same turn. Put the matching prior-day call in a second
root. The first root rejects today's call before joining the second.
Moving the prior-day call into the first root restores it. Finally, put a call at
November 3, 23:30 PST and its matching step at November 5, 01:00 PST
in separate roots. On `c40449b9`, reporting the step first and then
reading the call directly counts 20 instead of 10. The step is exactly
at the excluded end of the reverse 25-hour window. Two direct reads
suffice to reproduce this. The protected wide reads now prevent the
second charge. These direct-read cases need separate follow-up. No deployment, backfill or live verification.

Refs #68 · SA-OBS-02 · 2027-01-01 PST · Codex · [Native usage counters](acceptance-evidence.md#native-usage-counters).
Node 24.16.0 with existing local dependencies, Bash or zsh.

```sh
node --test --test-concurrency=3 --test-timeout=30000 tests/{cmo-*,daily-agent-receipt*,nori-usage-*,bailian-receipt-pricing-native,ci-scope}.test.mjs
node scripts/check.mjs
git diff --check
```

The baseline failed 14 of 26 independent native and cache probes. The candidate
passed all 26 and the four overlapping CMO probe groups (5, 6, 6 and 6).
The first review reproduced invalid identity joins, cumulative overcounting,
unrelated historical failures and duplicated fragments during reconciliation.
All 16 added tests failed before correction and passed afterwards. A missing
reasoning count now leaves the two 111-token deltas at 222 tokens.
The second review found missing reasoning bounds and equal legacy deltas
colliding at one timestamp. Seven of ten added tests failed before correction.
The suite now checks both ends of each range, copied journals and compatibility
with previously reported IDs. The third review found that separate turns could
reuse the same reasoning allowance. Four of the first seven new cases failed
before correction. All nine now pass, including two interleaved cases. Joint
validation agreed with exhaustive enumeration on 14,826 small allocations.
The fourth review found that a shorter journal could hide a closed interval
and that checkpoints missed counters supplied by other sources. Eight of the
first twelve new tests failed before correction. All sixteen now pass, including
both file orders, profile rows, protected imports and CMO evidence.
The fifth review reproduced a duplicate charge when one checkpoint copy
omitted a zero reasoning count. Eighteen of 22 copy tests failed initially.
Both file orders also failed when a richer copy arrived after a synthetic
refresh. All 24 pass after joining the counters before subtraction and
checking prior keys against the local mock ledger.
The sixth review found duplicate charges after enriching equal steps or
repeating a protected import, plus silent loss of invalid timestamps.
Twelve of 14 initial cases failed. Two more tests reproduced double counting
across old and new exports. All 23 now pass, including checks against a
simulated pre-upgrade ledger and rejection of malformed ID pairs.
The seventh review found that a zero origin differed from an implicit start
and that overwriting a sparse journal could bypass the old ledger. All 16
added tests failed before correction and now pass. Six additional offline
probes populated a mock ledger using the baseline collector. Enriching cache
reads, writes or reasoning no longer creates another charge through either
direct reads or protected imports. Possible old IDs never supply usage.
The eighth review covered missing primary counts on old ledgers and late
per-call evidence. Ten new cases failed before correction and now pass.
Four further probes with the old collector confirmed that missing input or
output cannot lead to a second write. Late calls with or without a response
ID reuse an identical reported step. An ambiguous match stops the refresh.
The ninth review found duplicate or missing charges across roots and a
second charge for a late call across Los Angeles midnight. Ten of the first
twelve cases failed before correction. All 17 now pass, including conflicting
copies and matching CMO evidence. Adjacent dates in the existing query
are checked only for known checkpoint keys. A timestamp disagreement
prevents another write.
The tenth review found inconsistent reset origins and missed joins when
separate roots or adjacent dates exposed different evidence. Eighteen of
20 cases failed initially. Both tests for an ambiguous pair of steps also
failed before correction. All 23 pass, including the metadata boundary test.
The eleventh review found that a step could supply absent primary counters
across roots, missing reasoning became zero and adjacent old keys were lost.
Ten new probes failed before correction. All 14 pass, including explicit
zeros and a valid call the next day. Four additional cross-midnight probes
with the baseline collector confirmed no second write.
The twelfth review found that split roots lost shared reasoning constraints,
wide exports lost neighboring legacy keys and missing cache counts became
zero. Seven of 17 initial tests and four partial-overlap cases failed before
correction. All 23 now pass, including malformed and narrowed ranges.
The thirteenth review found incompatible overlapping intervals, lost single
steps and missing cumulative cache counts treated as zero. Eleven of 20
initial cases and one of two multi-call cases failed before correction.
The old cache conflict fixture now uses explicit zero, with a separate
compatible omission case. All 23 pass. Joint validation matched exhaustive
assignment on 10,000 small samples. Reversing the initial traversal fixed
a false rejection at 5,000 steps and the 10,000-step check passed.
The fourteenth review found cache gaps misallocated to the final step,
mixed turns losing their limits after export and an omitted OpenClaw total.
Eighteen of 32 initial cases failed. Four further failures covered interleaved
turns, matching cache evidence and narrower imports. All 42 additions pass,
including malformed metadata and valid controls. The updated interval checks
again matched 10,000 small examples and passed the 10,000-step stress check.
The fifteenth review found dropped bounds across midnight and incompatible
interleaved checkpoints in different roots. The final two-step reproducer
failed 18 of 34 cases before correction. Four more failures involved copies
reporting different endpoints. All 41 additions pass, including malformed
metadata, reverse ordering and valid controls. A separate baseline limitation
remains when a truncated log contains only the final cumulative snapshot.
The sixteenth review found a missed contribution from a separate turn
before midnight and incompatible allocations between checkpoints and calls.
Eight of the first 34 tests failed initially. All 50 additions pass after
checking both cache subsets and reasoning against shared allowances, including
later enrichment. The joint check matched exhaustive enumeration on 10,000
small two-copy examples (3,891 feasible and 6,109 infeasible).
The seventeenth review found two baseline gaps in scope. A prior-day
contribution from another root could escape checking, and two mixed copies
could spend the same increment on different responses. Sixteen of 44 initial
cases failed. Further probes caught five boundary failures, two unallocated
cache cases and two incompatible prefixes. All 63 additions pass, including
malformed metadata and direct and protected controls.
The eighteenth review found that equality checks lost known lower bounds
and included unrelated calls. Sixteen of 30 initial tests and three of six
turn-capacity tests failed. All 36 now pass. The protected export carries
explicit neighboring subset counts with opaque IDs for validation only.
It omits neighboring call rows, prompt and output totals, timestamps and text.
The nineteenth review found that missing counts could borrow capacity
from other calls in a neighboring turn. Earlier limits on a turn spanning
several intervals could also disappear. Eighteen of 36 new cases failed
before correction. The reader now checks the connected intervals together
and applies the upper bound for the matching call set. All 38 additions
pass, including duplicate copies and malformed metadata.
The twentieth review split the neighboring calls and the two cumulative
endpoints between roots. Sixty of 90 cases failed. The reader now reserves
capacity per opaque call ID and joins explicit endpoints on the same primary
transition. Protected bounds can reveal token capacities. They never add
neighboring rows to the receipt. All 100 additions passed, including malformed
exports and incompatible baselines.
The twenty-first review found a multi-step gap between split endpoints,
a capacity supplied separately from a subset and an unrelated invalid
neighbor blocking the day. Thirty of 54 new cases failed initially. The
reader now links increments across sparse steps, joins neighboring counts
by opaque ID and checks only participating calls. This supersedes the
earlier projection. The protected export includes neighboring input and
output counts as bounds, without timestamps, models or text. All 57 additions
passed, including a cyclic chain and related invalid neighbors.
The twenty-second review found that cache reads and writes could consume
the same input twice. The reader also missed earlier neighboring endpoints
and ignored limits when all neighboring subsets were absent. Forty-two of
84 cases failed initially. The reader now checks combined cache usage and
keeps numeric checkpoint constraints in the same bounded window. All 97
additions passed, including separate cache sources and invalid metadata.
The twenty-third review found that separate read and write intervals
could still spend one prompt twice. Thirty-six of 72 new cases failed
initially. A joint feasibility check now respects the step, turn and
interval bounds together. Three large valid controls first exceeded the
search limit and now pass with a checked allocation. All 75 additions
passed. A separate comparison against exhaustive enumeration agreed on
10,000 small synthetic cases (4,683 feasible and 5,317 infeasible).
The twenty-fourth review found that zero increments could skip the closing
check and that linked neighboring totals and conflicting aliases were lost.
Thirty-two of 60 new cases initially failed. Six more failed for all-zero
calls and six for narrowed exports. The reader retains the closing step,
checks neighboring totals and preserves linked conflicts without charging
a repeat. All 84 additions passed.
The twenty-fifth review found that a partial neighboring total left the
missing side unconstrained. Thirty-two of 64 initial probes failed. The
reader now bounds that side and checks calls sharing a total against the
same cache and reasoning allocation. All 76 additions passed. Exhaustive
checks agreed on 10,000 small cases with totals and 10,000 with optional
totals. An initial mixed probe required the fragments to exhaust both
primary counters. Two of 1,600 cases remained feasible only with unused
capacity. The final comparison allows unused neighboring capacity and
checks that no call exceeds its own limits. No inferred amount is priced.
The twenty-sixth review found that a total plus one primary count could
exceed the other side of a neighboring turn. Forty of 64 initial cases
failed. The reader now checks both primary capacities across linked calls.
Expanding the full allocation search to every call initially rejected three
large valid cases. Turns without a flexible total now check the primary sums
directly. Two wide-export controls also lacked required primary counts on
a selected day. Those exports still fail closed, and their complete controls
pass. All 80 additions passed. Another 25,000 cases with varying capacities
agreed with exhaustive checks.
The twenty-seventh review found that a selected step escaped rejection
when every call in its turn was outside the receipt. A mixed journal also
required neighboring calls to exhaust the cumulative counts. The reader
now keeps the selected step as a rejection target and applies capacity
bounds to neighboring fragments in the same journal. Of 76 initial cases,
38 failed. Reversing the dates exposed 12 failures in 32 more cases. Two
existing controls then showed that a neighboring step can belong to a
separate neighboring call. That step alone cannot constrain a different
selected response. All 108 additions and both controls passed.
The twenty-eighth review found that a broken cumulative step in another
root lost its link to the selected call. The reader now keeps an opaque
invalid-step marker across exports. It also separates an adjacent call and
its own step from a different selected response while retaining the ledger
guard. Of 74 initial cases, 54 failed. Two of four further cases retained
a duplicate of a disputed call. The fix excludes both copies while preserving
independent deltas. All 78 additions passed.
The twenty-ninth review found that neighboring copies could expose an
invalid delta only after import. The reader now rejects associated calls
and keeps an independent neighboring interval outside a narrowed export.
Of 96 initial cases, 52 failed. Two of eight additional prefix cases
depended on source order. A disputed endpoint now invalidates both uses
of that endpoint. All 104 additions passed. A separate pre-existing
limitation remains when a root pairs a selected call with a neighboring
step and only another root contains that step's own call. The first root
can still reject the selected call before the sources are joined.
The thirtieth review found that an invalid joined increment could supply
the next baseline, while an independent neighboring call's bad step could
block a selected response. Forty of 72 initial cases failed. The reader
checks the next delta and separates adjacent markers from selected markers.
Two earlier tests allowed a successor of a disputed checkpoint. Both failed
after correcting that expectation. The reader now distinguishes a broken
baseline from a checkpoint restoring it, including across protected copies.
All 88 affected cases passed, including 86 additions.
The thirty-first review found that a neighboring error could block a
separate response in the same turn even after baseline recovery. Earlier
calls and steps are now separated when validating the new interval. Later
calls still constrain it. Of 96 initial cases, 36 failed. Ten of 16 cases
with later calls and 36 of 48 cases with repeated recovery snapshots also
failed before correction. All 160 additions passed, including missing
recovery and conflicting current counts.
Review 32 found that a pre-midnight increment consumed the recovery
marker and that 1,900 neighboring snapshots exceeded the export limit.
Before correction 37 of 73 initial cases failed. A timing control also
shifted a selected response and correctly triggered the identity check.
The revised control shifts only earlier calls. Recovery now follows the
sequence across roots. Packing full legacy IDs keeps both 1,900-step
fixtures below 8 MB. All 74 additions passed, including reuse of a
pre-upgrade ledger ID and rejection of malformed groups.
Review 33 found that an independent bad step after a next-day reset
could invalidate the selected response. With nonzero cache writes the
1,900-step fixture also exceeded the transport and alias limits. Twenty
of 52 cases initially failed. The reader now separates subsequent calls
after a confirmed zero reset and indexes incompatible primary counts
separately for rejection only. All 48 reset cases and four volume cases
passed. With cache writes, exports measured 5,762,403 bytes for neighboring
steps and 7,151,637 for selected steps, including the final newline. Six
additional controls initially grouped two steps under a single late call
and correctly failed. With distinct turns all 12 legacy ledger cases
rejected incompatible counts before any simulated write.
Review 34 found that a bad checkpoint after the following day's zero
reset still affected an earlier confirmed response when no further call
was available. Eighteen of 48 controls initially failed. Both selected-day
mixed journals also exceeded 8 MB. The zero now separates subsequent
checkpoints independently of call availability. Compressing repeated
validation lists reduced 1,900-step exports from 9,272,643 to 6,565,071
bytes for a single turn and from 8,919,824 to 5,870,889 for separate
turns. All 60 additions passed, including neighboring journals and eight
compressed import checks. Larger exports remain subject to the byte limit.
Review 35 found that later responses could hide or invalidate a
checkpoint-only day before a zero reset. Of 54 initial cases, 36 failed.
Selecting evidence separately on either side of the reset fixed these
cases. All 54 controls with shorter copies initially failed until the
reader associated matching physical steps. Twelve repeated-zero probes
also failed before repeated resets were treated as a single baseline.
All 144 additions now pass, including both days, idempotent refreshes,
split sources, reversed order and wider exports narrowed at import.
Review 36 found that a neighboring call could suppress a selected
checkpoint in the same journal and hide an excessive total. Twelve of 36
total-only cases failed before correction. Both layouts now keep the
selected checkpoint and use the neighboring call only for validation and
ledger checks. Totals of 9 and 10 fit a capacity of 10. A total of 11
excludes the checkpoint and stops the write while preserving the unrelated
row. All 92 additions passed, including 48 same-root subset and primary
count cases and eight simulated ledger checks in both date orders.
Review 37 found that restored steps could borrow capacity from earlier
steps or lose it to earlier calls. Of 144 checkpoint-only cases, 48 failed
before correction. In another 24 cases without a prior response, 12 valid
responses failed. The restored sequence now determines which counts to
compare while retaining old ledger keys. All 168 cases passed with zero
and nonzero baselines. A separate pre-existing limitation remains when
a wide export is narrowed. A complete neighboring response in the same
journal can hide a selected cumulative step.
Review 38 found that an old response could mask a mismatch between a
restored increment before midnight and a response after midnight. Half of
72 controls failed. The reader now retains that increment when the day has
only the response. Four of 24 ownership checks also exposed a later invalid
step that the old response could mask. Twelve of 48 cross-day capacity
checks exposed stale capacity when the first increment came before midnight.
The reader now prefers a selected increment for the latest recovery and
uses the earlier increment when needed. All 144 additions passed.
Review 39 found that a prefix copy could restore capacity and reasoning
from before the latest recovery. Of 52 controls, 24 failed before the fix.
The reader now checks neighboring calls and continued steps against the
intersection of the recovery windows for their turn. With a capacity of 10,
totals of 9 and 10 pass, while 11, 16 and 17 block refresh in both orders.
All 56 additions passed, including two 1,900-step transport checks and two
malformed continuation checks.
Review 40 found that a neighboring ACP copy with the same response ID
could hide a contradictory total or excessive reasoning. All 24 groups
of cross-midnight checks failed before correction. Matching native copies
now constrain one response before cumulative checks, even without a
checkpoint. Explicit subsets can agree or conflict. Neighboring copies
cannot supply a missing input or output. All 32 additions passed, including
direct reads, protected imports, narrow reads of wider exports and the
OpenClaw net input convention.
Review 41 found that missing turn context could hide a contradiction
and different models could contribute counts to the same response.
Of 56 controls, 40 failed before correction. The reader now checks
provider response IDs independently of turn context and verifies model
agreement per subset. A local probe caught a duplicate charge during
development when a response and snapshot both lacked a turn. The fix
retains local grouping and isolates only cross-source references. All
64 additions passed, including missing and conflicting model evidence,
local deduplication and narrowed protected imports.
Review 42 reproduced a missing capacity check across midnight without a
turn ID and a delayed response taking the next turn's model. Of the first
36 cases, 20 failed before the fix. A separate probe caught double counting
when the snapshot and call were in different files. The reader now keeps
the thread's fallback group across files and checks the response against
its own turn's model. All 42 additions passed through direct and protected
reads.
Review 43 found that malformed response IDs could bypass neighboring
checkpoint checks and delayed snapshots could be charged again on
upgrade. Of the first 38 cases, 20 failed before correction. The reader
keeps an opaque marker for the conflict and checks historical context
keys even for copies of the same step. All 44 additions passed, including
six cases combining snapshots with per-call records.
Review 44 found that a neighboring response fragment could hide a
reported step from another root. Of 24 checks, 20 failed before the fix.
The reader retains the neighboring step keys and rechecks aliases when
another root selects a response from a wider export. All 24 passed with
both ledger formats and source orders. Retaining keys initially increased
the 1,900-step restored export to 11,565,343 bytes. Sharing time blocks
within a thread and matching by turn kept it under 7.1 MB with the
8,000,000-byte transport limit unchanged.
Review 45 found that a cache split with no model could satisfy the
initial comparison but disappear from the priced row. All 12 new groups
failed before correction. The final row now has to satisfy the neighboring
prompt, total and cache lower bounds for OpenClaw net input. All 12 passed,
including explicit zero, partial model evidence and trusted split controls.
Review 46 found that the collector checked call completeness before a
matching adjacent cache split could explain the OpenClaw total. All 12
new groups failed before correction. The collector now applies verified
subsets before linking calls and checkpoints, then checks the final owner.
All 12 passed across both days and source orders, including controls for
missing primary counts, explicit zero, unknown models and conflicting totals.
The wider suite passed 3,065 tests. Two opt-in integrations and a Linux UID test
skipped. Scaffold and whitespace checks passed. The previous duplicate test kept
the first disputed row. It now verifies that the collector excludes both copies.
See the PR for independent review and CI. Revert the collector change to roll
back. No data migration, replay, deployment or live call. Still awaiting
a complete day of live evidence and the next receipt.

Refs #68 · SA-OBS-02 · 2027-01-01 PST · Codex · [Image usage conflicts](acceptance-evidence.md#image-usage-conflicts).
Node 24.16.0, Bash or zsh.

```sh
node --test --test-concurrency=3 --test-timeout=30000 tests/{cmo-*,daily-agent-receipt*,nori-usage-*,bailian-receipt-pricing-native,ci-scope}.test.mjs
node scripts/check.mjs
git diff --check
```

Independent review found that merged image and reasoning counts could exceed
output and empty HTTP metadata could mask SDK usage. Both orders of the
conflict and the SDK fallback failed before the correction.
A second review exposed missing SDK identity and counter reconciliation and
a text versus reasoning conflict. Seven additional cases failed before the fix.
The third review found lost standalone modality and output counters and
incomplete validation against legacy totals. Six cases reproduced these
failures. The collector checks lower bounds without pricing from them.
The fourth review found a lost image-only constraint and a missing thought
subtotal. Four order-sensitive tests failed before the collector started
using the same reconciled evidence for validation and display.
Review five reproduced six failures around sparse and complete imported
conflicts and premature defaults. Matching gateway, CLI and imported image
cases also check the price split and independent tool count.
Review six found that a gateway match could mask a second source.
Eight tests reproduced multi-source, repeated gateway, missing counter and
served model failures. An ambiguous cache split stays unpriced.
Review seven reproduced six failures involving mixed text and image output,
rejected gateway attempts, one-hour cache writes and missing native reasoning.
A partial cache write count alone still leaves an explicit gap.
Review eight exposed mixed output that could not fit the reported image split
and missed native totals. Ten tests reproduced failures, including total-only
records and an SDK image without transport diagnostics. Three compatible
cases still count once. Only the presence of a visible image is retained.
Review nine found that a review row preceding an image could conceal their
shared identity conflict. Two orders failed before the fix. All three orders
now reject refresh before any write. Two more tests cover a pre-existing
Codex cache subset without input, which can corroborate or contradict a
matching operation but remains incomplete on its own.
Review ten found that an incomplete image count could hide a known text
count. Thirteen tests failed before the fix. Preserve each exact modality
and check partial sums as lower bounds. Incomplete details cannot trigger
image-only pricing. Five further cases cover compatible repeats, complementary
counts and lower bounds.
380 passed. Two opt-in native integrations and one Linux UID case skipped.
The restored tree needed local dependency links. A space in the Node executable
path broke the synthetic CLI shebang. Rerunning with the same version at a
space-free path passed. Scaffold and whitespace checks passed. Native plugin
loading stays in CI. No deployment or live calls. See the PR for independent
review and CI. Revert observer, caller and collector together if needed.
Keep existing evidence and sent receipts. Live image and retry acceptance remains open.

Refs #193 · SA2-TASK · 2027-01-01 PST · Codex · [Linked issue attachment changes](acceptance-evidence.md#linked-issue-attachment-changes).
Node 26.13.1, Bash or zsh.

```sh
node --test --test-concurrency=3 --test-timeout=30000 tests/{nori-acceptance,task-links,task-tracking,task-sync-observer,task-pair,ci-scope}.test.mjs
node scripts/check.mjs
git diff --check
```

106 passed, none skipped. Independent review of `788b1a57` found a false refusal for issue
lists and new issue forms. A second test exposed a missed issue link with repeated slashes.
Both failed before correction and passed afterward. Review still rejects extra issue routes. Scaffold and whitespace checks passed. The first failure report
was cut short by a closed output pipe. An untruncated rerun confirmed ten regression failures
before the fix. No deployment or live acceptance. Keep the previous receipts. Roll back the
reader and client together with the shared attachment check, and pause status writes if reverted.
Independent review and CI are recorded on the PR. Fresh acceptance awaits a new environment.

Refs #216 · SA2.1 · 2026-12-31 PST · Codex · [Linear review reads](acceptance-evidence.md#linear-review-reads).
The new test failed with `tracking_review_history_unavailable` before the fix. Only explicit null
and false now pass the trash check. Missing or malformed flags, trashed or archived issues and
incomplete pagination still block writes. Node 24.16.0 in Bash or zsh passed 91 tests, scaffold
and diff checks. Revert the guard change to roll back. CI and live acceptance pending. OCI stopped,
deployment and receipt pending recovery.

```sh
node --test tests/{nori-acceptance,task-links,task-tracking,task-sync-observer,task-pair,ci-scope}.test.mjs
node scripts/check.mjs
git diff --check
```

Refs #193 · SA2-TASK · 2026-12-30 PST · Codex · [Live failure and local fix](acceptance-evidence.md#concurrent-edits-on-a-linked-pair).
Node 26.13.1, Bash or zsh.

```sh
node --test --test-concurrency=3 --test-timeout=30000 tests/task-{tracking,sync-observer,links,pair}.test.mjs tests/ci-scope.test.mjs
node scripts/check.mjs
git diff --check
```

87 passed, none skipped. Review regressions reproduced legacy replay success and false conflicts
from late rows before the baseline on the previous head. The fixes preserve ordered acknowledgement,
keep same-second conflicts visible and reset confirmation across an outage. Scaffold and whitespace checks passed. The status writer and read-only
observer use the same bounded history checks. Delayed or incomplete evidence prevents success.
[Operator retirement](../reference/task-tracking.md#concurrent-edits-and-missing-evidence) releases a reviewed
unknown without another remote write. No deployment. Independent review, native CI and a new live
test remain pending. For rollback stop the caller and observer, retain all receipts and avoid
submitting new-format operations to older writers.

Refs #196 #199 · 2026-12-30 PST · Codex · [Local verification](acceptance-evidence.md#passive-slack-decision-owner).
Node 26.13.1 with cached OpenClaw 2026.11.13, Bash or zsh.

```sh
REIN_TEST_SQLITE_SDK=openclaw/plugin-sdk/sqlite-runtime node --test --test-concurrency=3 --test-timeout=30000 tests/{slack-text-window,slack-participation,slack-participation-review,router-split,scoped-router,plugin-boundaries,router-internal-turns,router-tool-call-guard,subscription-policy,router-development,assignment-budget,subscription-router,subscription-config,subscription-provenance,subscription-quota,ci-scope,usage-limits}.test.mjs
```

360 passed, zero failures or skips. Ten router manifest cases, scaffold and whitespace checks passed.
The public SDK resolved the fixed reviewer while main retained its floating model. Tested removal
without restoring a spent slot. No deployment, paid calls or Slack traffic. Independent review,
native CI, cost verification and live acceptance remain pending. Restore the mention gate, wait for
settlement, restore the original plugin settings and remove the temporary role. Retain both ledgers.

Refs #212 · 2026-12-29 PST · Codex · [Offline verification](acceptance-evidence.md#assignment-review-owner).
The initial four dedicated role tests reproduced rejection. After adding the paired opt-in, Node 26.13.1
and cached OpenClaw 2026.11.13 passed 328 tests in the Dec 28 assignment suite below with zero skips.
The first run lacked the Darwin ACL module for the cron store. Restored it offline and reran the suite.
Native roster validation, eight plugin schema cases, scaffold and whitespace checks passed.
No release, provider inference or live assignment. Await CI, independent review and separate acceptance.
Restore both plugin settings and remove the trial role after settlement without deleting either ledger.

R28 / Discovery · 2026-12-28 PST · Codex. Matched exact CMO catalog IDs, preserved search limits and added a next step on draft reads, a bounded retry where supported and an independent alert for silent incomplete runs. Scaffold and 226 Node tests passed with one Linux UID skip. Native CI pending. Check the next scheduled run against the CMO ledger. The current installed monitor recognizes the generic marker. Separately install the reviewed monitor for specific wording. No historical replay or manual deployment.

Refs #211 · v2.1 · 2027-01-02 PST · Codex · [Assignment decision deadlines](acceptance-evidence.md#assignment-decision-deadlines).
Open. With Node 26.13.1 and cached dependencies, two initial regressions failed on
`250729f1` (unchanged timeout and no deadline cancellation). All 199 offline tests,
the scaffold and whitespace checks passed after the fix.

```sh
node --test --test-timeout=30000 tests/assignment-*.test.mjs tests/slack-{task-loop,text-window,participation,participation-review}.test.mjs
node scripts/check.mjs
git diff --check
```

Nine isolated native loopback cases covered review, 64 candidates, progress, immediate
and late 421, delayed connection and response, external abort and an expired start.
Only explicit assignment windows gain cancellation. No real inference or Slack or
tracker changes. Leave funded trials off pending independent coverage of resends.

Refs #211–217 · 2026-12-28 PST · Codex · [Local verification only](acceptance-evidence.md#slack-assignment-limits).
Node 26.13.1 with cached OpenClaw 2026.11.13, `REIN_TEST_SQLITE_SDK=openclaw/plugin-sdk/sqlite-runtime node --test tests/{assignment-*,slack-text-window,slack-task-loop,scoped-router,usage-limits,plugin-boundaries,router-split,subscription-router,slack-participation,slack-participation-review,subscription-policy,router-tool-call-guard,router-internal-turns}.test.mjs`.
After supplying the offline SDK, fixing a missing simulated preflight and updating the exact dispatch-hook list,
321 passed, zero skipped. Scaffold and whitespace checks passed. Both options default off.
No deployment or live acceptance. Preserve both ledgers on rollback. Native CI, provider limits,
attribution of background calls and fresh Slack plus tracker evidence remain pending.

SA-OBS-02 · 2026-12-27 PST · Codex · [Daily API estimates](acceptance-evidence.md#daily-api-estimates).
Node 26.13.1, `node --test tests/{cmo-*,daily-agent-receipt*,nori-usage-sources}.test.mjs`.
Updated old pricing assertions. Reran synthetic CLI fixtures with a space-free Node path
after shebang failures. 268 passed, one Linux UID test skipped on macOS. Native CI and fresh image
metadata pending. Revert the code and attended bridge together, retaining usage and delivery state.
PR #612 review · 2026-12-27 PST · Codex. Gateway price alias regression failed before the fix and passed after it. Same suite, 269 passed and one Linux-only skip. Scaffold and whitespace checks passed. CI pending.

Refs #190 · SA2 scenario 1 · 2026-12-26 PST · Codex · [Synthetic only](acceptance-evidence.md#authorized-slack-execution-lookup).
Node 24.16.0 with workspace dependency links and cached OpenClaw 2026.11.13. Set `REIN_TEST_SQLITE_SDK`
to the file URL of its `dist/plugin-sdk/sqlite-runtime.js`. In Bash or zsh run
`node --test --test-concurrency=3 --test-timeout=20000 tests/{assignment-*,self-status,partnership-workflow,agent-profiles,trusted-slack-guidance,ci-scope,slack-task-loop,slack-trust,flow-store-sqlite,run-control-native,rein-acp-flow-store-selection,foundation-backend,backend-*,router-development,router-foundation-admin,sa-ops-cron-ingress,task-links,task-continuation,task-continuation-native,task-continuation-sqlite,continuation-adapters}.test.mjs`.
839 passed, 26 backend-specific skips, zero failures. Initial assertions missed the tool's ok flag and
matched the word thread in a fixed instruction. Corrected both. Linked missing Markdown and Lobster
dependencies before rerunning. Scaffold and whitespace checks passed. Pinned native checks remain in CI.
No activation or live verification. Remove executionGrants to revoke access. Keep registration and
continuation stores unchanged. Real evidence still required.
After merging ade89334, added slack-text-window, slack-participation, activity-delivery-native,
governance-write-tools and governance-rehearsal to the command above. The delivery tests initially
lacked @slack/web-api. Installed the pinned 8.10.0 offline and reran the combined set. 1,026 passed
(including all 33 execution cases), 26 backend-specific skips, zero failures. No live actions.

Refs #154 · AC05–07 · 2026-12-26 PST · Codex · [Private ingress blocked](../requirements/integration-contracts.md#private-events-ingress-remains-blocked).
Node 26.13.1 with local TypeBox and Foundation workspace links passed 226/226 using the 212-test command below plus `events-private-im`. Corrected the relay fixture's channel field and installed missing local links after a skip. Scaffold, whitespace and native fixture syntax passed. Compared the five synthetic callback and response pairs against the Zod schemas in Foundation `9f270db` offline. Eleven extra-field, extra-argument and projection mismatches were rejected. No signature or credential was generated. The pinned Slack queue probe needs CI. No listener, tool, account, config, deployment or real data change. Revert tests and documentation to roll back. Require a supported transport interception point and separately authorized private delivery verification.
After syncing b5b95be8, retained #190 and the other merged records. The initial Slack extension run lacked workspace links and SDK dependencies. Added local links and offline OpenClaw 2026.11.13 and @slack/web-api 8.10.0. All 437 passed with `node --test --test-timeout=15000 tests/{events-pilot,events-private-im,governance,governance-read-tools,governance-write-tools,governance-rehearsal,p0-rehearsal,request-context,vote-tally,ci-scope,foundation-backend,backend-adapter,backend-boundary,slack-text-window,slack-participation,activity-delivery-native,activity-reminders-native,poll-reply-guard,vote-reply-guard}.test.mjs`. The [previous head's SDK job](https://github.com/rein-protocol-foundation/nori-agent/actions/runs/52065064598/job/160986767304) passed 3,143 tests with 33 skips. CI checks the merged tree separately.

Refs #154 · AC05–07 · 2026-12-26 PST · Codex · [Partial](acceptance-evidence.md#events-pilot-policy).
Node 26.13.1 passed 212 synthetic tests with `node --test --test-timeout=15000 tests/{events-pilot,governance,governance-read-tools,governance-write-tools,governance-rehearsal,p0-rehearsal,request-context,vote-tally,ci-scope,foundation-backend,backend-adapter,backend-boundary}.test.mjs` (Bash or zsh), plus scaffold and diff checks. Used local TypeBox 1.3.30 and workspace links. The first context regression sent a vote argument to the result tool. Split the invalid-argument check from the valid context probe. Poll and vote reply guards could not import the absent OpenClaw SDK locally and await CI. No live action. Revert the patch to remove the checker and extra-argument guard. Verify backend snapshots, deadlines and private delivery before any authorized pilot.
After merging d6433fe8, the cached OpenClaw 2026.11.13 package enabled both reply suites.
In Bash, `node --test --test-timeout=15000 tests/{events-pilot,agent-profiles,plugin,proposal-*,proposals,governance*,foundation-backend,backend-adapter,backend-boundary,backend-runtime,identity-tools,request-context,p0-rehearsal,vote-tally,poll-reply-guard,vote-reply-guard,ci-scope}.test.mjs` passed 539/539, including rejection of proposal review claims at poll opening. CI verifies the pinned SDK.
After merging 0f0fddaa, the same command with `activity-reminders-native` added passed 557/557 synthetic tests. Both pilot contracts are preserved.

SA-M3 / Refs #237 · 2026-12-29 PST · Codex. [Administrator test thread](../reference/partnership-workflow.md#isolated-administrator-test) · Local only. Corrected a missing agent ID in the tool fixture. Node 24.16.0 passed 69/69 with `node --test tests/partnership-{mail,workflow}.test.mjs tests/slack-trust.test.mjs tests/{plugin-boundaries,ci-scope}.test.mjs`. Scaffold, fixture syntax, whitespace and two offline patch cycles passed. Native CI and real clicks pending. Remove only the administrator pin after each verified round. Preserve all records. No deployment or sends.

SA-M3 / Refs #237 · 2026-12-26 PST · Codex · [Synthetic checks](acceptance-evidence.md#fixed-draft-command-in-a-slack-test-thread). Node 24.16.0 passed 47/47 with `node --test tests/partnership-{mail,workflow}.test.mjs tests/slack-trust.test.mjs`, plus scaffold and diff checks. Missing Lobster and SDK dependencies were resolved with local package links and offline OpenClaw 2026.11.13. The standalone SDK probe needed a command description and absolute state directory before passing. No live calls, deployment or config changes. [Native CI on 30cb4a45](https://github.com/rein-protocol-foundation/nori-agent/actions/runs/52061207880/job/160974504131) passed the pinned gateway probe with synthetic transport. The suite had 3,123 passes, 33 skips and no failures. Human acceptance remains pending. Remove the thread setting after decisions and refresh to disable the command. Keep the ledger.

Refs #155 · M1 AC01–04 · 2026-12-26 PST · Codex · [Partial, synthetic only](acceptance-evidence.md#event-proposal-review).
The default-off Slack pilot uses dedicated Foundation prepare, submit and author status requests.
Old pilot tokens lack a website binding and require fresh preparation. A missing response permits only
same-ID reconciliation. Ordinary proposals retain their existing transport. Initial fixture runs lacked
a host run ID and a proposal guard also intercepted poll opening. Corrected the fixture and guard scope.
After syncing #605, installed the missing cached Slack Web SDK 8.10.0 and linked the local backend package.
Node 26.13.1 with cached OpenClaw 2026.11.13 and TypeBox 1.3.30 passed 643/643 in Bash with
`node --test --test-timeout=15000 tests/{events-pilot,agent-profiles,plugin,proposal-*,proposals,governance*,foundation-backend,backend-adapter,backend-boundary,backend-runtime,identity-tools,request-context,p0-rehearsal,vote-tally,poll-reply-guard,vote-reply-guard,ci-scope,activity-reminders-native,activity-delivery-native}.test.mjs`.
Scaffold and diff checks passed. The in-memory website route check used 16 synthetic requests,
mock authentication and mock RPC. No real database, Slack, vote, funds or configuration changes.
Keep the pilot off and preserve bindings and receipts on rollback. Do not redirect the reserved type.
Next verify the approved window, caller, reviewer assignments and redacted live receipts before closure.

Refs #155 · M1 AC01–04 · 2026-12-26 PST · Codex · [Partial](acceptance-evidence.md#event-proposal-review).
Node 26.13.1, cached OpenClaw 2026.11.13 and TypeBox 1.3.30, local Foundation package link.
In Bash, `node --test --test-timeout=15000 tests/{agent-profiles,plugin,proposal-*,proposals,governance*,backend-adapter,backend-boundary,backend-runtime,identity-tools,request-context,p0-rehearsal,vote-tally,poll-reply-guard,vote-reply-guard,ci-scope}.test.mjs` passed 527 synthetic checks. Scaffold and diff checks passed.
No live configuration, proposal, notification, vote, payment or manual deployment. CI checks the pin.
Disable the pilot to restore ordinary intake. Retain existing records. Real acceptance remains open.

v2 / #196 · 2026-12-26 PST · Codex · [Partial](acceptance-evidence.md#slack-text-window). Added optional restrictions to existing Slack participation and scoped router calls. The first locked-model fixture expected a send before a rejected peer settled. Corrected the fixture to assert refusal and subsequent release. Node 26.13.1 with the published OpenClaw 2026.11.13 SDK passed 320/320 synthetic tests using `node --test tests/ci-scope.test.mjs tests/subscription-{config,policy,router,provenance,quota}.test.mjs tests/router-{development,internal-turns,tool-call-guard,split}.test.mjs tests/slack-{text-window,participation,participation-review}.test.mjs tests/scoped-router.test.mjs tests/plugin-boundaries.test.mjs`. Shortened the plugin map after the word-limit check failed. Scaffold and diff checks passed. Pinned native checks go to CI. No live service, paid call, deployment or activation. Keep disabled pending independent transport, subscription, pre-binding and background cost controls. Restore the mention gate and drain before removing both markers. No source replay. After merging b72fbb43, the same suite plus `tests/slack-attachment-receipt.test.mjs` passed 322/322. At the registered hooks a mentioned attachment retained native dispatch, a passive one stayed silent and the next eligible text still had its slot. Earlier media processing and plugin claims remain outside this check. After merging 78877ef8, added `tests/partnership-{workflow,mail}.test.mjs tests/slack-trust.test.mjs` with Lobster 2026.9.13. Linking the local Slack trust package for ACP resolved one skip. All 369 tests passed. A synthetic slash command left the classifier slot intact. Its independent handler was exercised separately. After GitHub required an up-to-date head, merged 9f04dcd9 and added `tests/{activity-delivery-native,activity-reminders-native,agent-creation}.test.mjs`. With mocked requests, Slack SDK 8.10.0 and TypeBox 1.3.30, 472 passed. One built-CLI test was left to CI. After merging fc3f66db, the same command plus `tests/{agent-profiles,backend-boundary,governance-rehearsal,governance-write-tools}.test.mjs` passed 576 tests. The same CLI case was skipped locally.

Refs #197 · SA2 scenario 7 · 2026-12-26 PST · Codex. [Test-only handoff](acceptance-evidence.md#slack-thread-attachment-receipt). Node 24.16.0 passed 15 checks in tests/slack-attachment-receipt.test.mjs and tests/ci-scope.test.mjs, the native fixture syntax check, scaffold and whitespace checks. The submodule is absent locally. Native execution belongs to CI. No live Slack, model call or runtime change. Verify attachment provenance, binding lifetime and fallback safety before any live trial. Revert these tests and notes to roll back. CI on 52144408 reached the owner after denial and one-time approval, but the receipt rejected the local path also projected as a URL. Reproduced with the cached 2026.11.13 SDK. Permit only an exact local alias and never fetch it.

Refs #359 · 2026-12-26 PST · Codex · [Partial](acceptance-evidence.md#persistent-agent-approval). Node 26.13.1 passed six synthetic tests with `NORI_NATIVE_AGENT_CREATION_TEST=0 node --test --test-timeout=5000 tests/agent-creation.test.mjs`. Skipped the native CLI test intentionally. OpenClaw 2026.11.13 exposes a decision alone to this callback. Await host support and separately authorized channel evidence. No runtime changes.

Refs #359 · 2026-12-25 PST · Codex · [Partial](acceptance-evidence.md#task-control-denial). Initial imports lacked workspace links for reply presentation and Querit. After linking local packages, Node 26.13.1 passed 15/15 synthetic tests with `node --test --test-timeout=5000 --test-name-pattern='task stop is denied|continuation begin is denied|unavailable interactive context|nonmember and revoked member|a queued 11.13 Slack follow-up keeps human continuation|change history and intent share' tests/slack-task-loop.test.mjs tests/task-continuation{,-sqlite,-native}.test.mjs`. No runtime changes or live tests. The owner still needs to decide the plugin trust policy and confirm SDK support if independent origin evidence is required.

M3 AC10–11 / #156 · 2026-12-26 PST · Codex · [Partial](acceptance-evidence.md#activity-reminder-service).
Rebased on `7abe7b7e`, preserving the Events pilot. Node 24.16.0, cached OpenClaw 2026.11.13,
TypeBox 1.3.30, local Foundation package and Slack Web SDK 8.10.0. In Bash,
`node --test --test-timeout=15000 tests/{activity-delivery-native,activity-reminders-native,activity-rehearsal,events-pilot,plugin,agent-profiles,plugin-boundaries,backend-boundary,backend-adapter,backend-runtime,chat-notices,community-tools,governance-rehearsal,governance-read-tools,governance-write-tools,governance,identity-tools,member-status-tools,p0-rehearsal,poll-reply-guard,proposal-collect-reply-guard,proposal-collect-tools,proposal-feedback-tools,proposal-revision-rules,proposal-store,proposal-tool-bridge,proposals,vote-reply-guard,vote-tally,ci-scope}.test.mjs`
passed 684 checks including 78 intercepted delivery cases. The scaffold, frozen lockfile
and diff checks passed. pnpm rejected the initial fetch flags. The lockfile-only run succeeded
with environment settings and reported existing peer and deprecation warnings. CI verifies
the upstream pin. No host job, live notification, registration or manual deployment.
Keep delivery disabled pending approved provider verification. Preserve the ledger on rollback.
GitHub required fresh checks after #602. With `b72fbb43` merged, the same run plus
`slack-attachment-receipt` passed 686/686. Both sets of evidence are retained.
CI at `5b64663f` stopped before the synthetic post. A 175 ms delay reproduced it because
the wall clock was frozen while monotonic time advanced. The fixture now controls both clocks.
The delayed case passed and 100 ms of drift still blocks delivery. After syncing `78877ef8`,
687/687 tests passed locally, including 79 delivery tests. Production guards are unchanged.
Both checks passed on `d53164ce`. GitHub required fresh results after #606. Synced `7ab4bfc1`
and added `agent-creation` to the local rerun. Its first import lacked reply-presentation.
With workspace links restored, 693 passed and one pinned CLI test remained gated to CI.

M3 AC10–11 / #156 · 2026-12-26 PST · Codex · [Partial](acceptance-evidence.md#activity-reminder-service). The optional profile service derives two deadlines per activity and persists dispatch claims. A stale authorization test failed before the revision fix. Node 24.16.0 with the cached OpenClaw 2026.11.13 SDK passed 588 synthetic tests including 17 reminder tests after fixing the two review regressions for unseen snoozes on rescheduling and handoff. Bash command `node --test --test-timeout=15000 tests/{activity-reminders-native,activity-rehearsal,plugin,agent-profiles,plugin-boundaries,backend-boundary,backend-adapter,backend-runtime,chat-notices,community-tools,governance-rehearsal,governance-read-tools,governance-write-tools,governance,identity-tools,member-status-tools,p0-rehearsal,poll-reply-guard,proposal-collect-reply-guard,proposal-collect-tools,proposal-feedback-tools,proposal-revision-rules,proposal-store,proposal-tool-bridge,proposals,vote-reply-guard,vote-tally,ci-scope}.test.mjs`. Module syntax, scaffold and staged diff checks passed. Native host checks remain in CI. Disable activityReminders and preserve the private SQLite ledger to roll back. No production activation, real reminders, approval or site changes. Pending authorized server and delivery verification. After merging d6433fe8, the same command passed 598 tests including 18 reminder tests. The combined profile retained both proposal tools with reminder polling enabled or disabled.

M5 AC16–20 · #159 · 2026-12-25 PST · Codex · [Partial, pilot blocked](acceptance-evidence.md#governance-recovery-rehearsal). Node 26.13.1 passed 208 tests with `node --test --test-timeout=15000 tests/{ledger,proposal-store,proposals,governance,governance-read-tools,governance-write-tools,governance-rehearsal,p0-rehearsal,request-context,vote-tally,ci-scope}.test.mjs` in Bash. Initial imports lacked TypeBox and the workspace backend. Used the cached TypeBox 1.3.30 tarball and a local workspace link. Scaffold and diff checks passed. Separately extracted the operations modules and tests from 65d1dfe3 outside node_modules after Node skipped discovery there. All 82 activities, governance-store, outbox-runner and oversight tests passed. Additional probes found missing material access checks, incomplete overdue review and a failed second partial payment in that experiment. No live operation or manual deployment. Revert tests and records to roll back. Resolve #153–158 and obtain explicit authorization before the two fresh pilots.

#153 · AC01–07 · 2026-12-25 PST · Codex. [Release blocked](acceptance-evidence.md#slack-identity-and-proposal-decisions). Missing TypeBox and pnpm in the fresh worktree. Used local TypeBox 1.3.30 and cached OpenClaw 2026.11.13. Node 26.13.1 passed 440 checks with `node --test --test-timeout=15000 tests/{agent-profiles,plugin,poll-reply-guard,vote-reply-guard,proposal-collect-reply-guard,request-context,backend-adapter,backend-boundary,backend-runtime,governance-rehearsal,governance-read-tools,governance-write-tools,identity-tools,proposal-collect-tools,proposal-feedback-tools,slack-identity-usage-scenarios,vote-tally,governance}.test.mjs`. Both local PostgreSQL modes, scaffold and diff checks passed after supplying the vote-type fixture and dating verification before expiry. The separate internal Slack profile probe reproduced lost budget fields and failed poll reads. Align both contracts before authorized provider acceptance. Revert tests and records to roll back. No runtime change or manual deployment.

M4 AC12–15 / #158 · 2026-12-25 PST · Codex. Open. [Synthetic checks](acceptance-evidence.md#activity-outcomes) found gaps in closed PR #2. Its 47 tests passed separately. Six additional probes covered partial updates, revocation, revised drafts, timeout recovery with outstanding finance and two concurrency cases. Offline npm metadata was missing. With cached TypeBox 1.3.30 and OpenClaw 2026.11.13 tarballs, Node 26.13.1 passed 172 tests using `node --test --test-timeout=15000 tests/{activity-rehearsal,plugin,governance-read-tools,governance-write-tools,backend-adapter,governance,ci-scope}.test.mjs` in Bash. Scaffold and diff checks passed. Native checks await CI. Revert the selector, tests and records to roll back. No runtime change, live publication, financial operation or manual deployment. Pending authorized rights, provider receipts, correction and finance reconciliation. CI failed at b0d3dfc5 because the standalone job loaded the plugin entry without OpenClaw. Reproduced the missing SDK and a failing selector assertion. Routed activity rehearsal to the SDK suite. All 172 checks passed again, and 59 CI scope and governance read tests passed with the SDK removed. The selector change triggers full CI.

M3 AC09–11 / #156 · 2026-12-25 PST · Codex. Partial. The first seven activity checks failed before registration. Nine now exercise the [synthetic plugin timeline](acceptance-evidence.md#activity-rehearsal). Node 24.16.0 and the cached OpenClaw 2026.11.13 SDK passed 566 tests with `node --test --test-timeout=15000 tests/{activity-rehearsal,plugin,agent-profiles,plugin-boundaries,backend-boundary,backend-adapter,backend-runtime,chat-notices,community-tools,governance-rehearsal,governance-read-tools,governance-write-tools,governance,identity-tools,member-status-tools,p0-rehearsal,poll-reply-guard,proposal-collect-reply-guard,proposal-collect-tools,proposal-feedback-tools,proposal-revision-rules,proposal-store,proposal-tool-bridge,proposals,vote-reply-guard,vote-tally,ci-scope}.test.mjs` in Bash. An offline TypeScript extraction failed. After fetching 5.9.3, strict module type checking, scaffold and diff checks passed. Native loader verification stays in CI. Remove `activityRehearsal` to disable. No live actions or manual deployment. Provider receipts, durable retries, scheduled delivery and authorized downstream updates remain open.

M2 AC05–08 / #157 · 2026-12-25 PST · Codex. Partial. Node 26.13.1 passed 212 tests with `node --test --test-timeout=15000 tests/{governance,governance-rehearsal,governance-read-tools,governance-write-tools,vote-tally,proposal-feedback-tools,p0-rehearsal,backend-adapter,ci-scope}.test.mjs` in Bash. After supplying missing typebox and enabling pgcrypto in the disposable cluster, the [local PostgreSQL 17.12 check](acceptance-evidence.md#concurrent-poll-decisions), scaffold and diff checks passed. Two decisions exceeded the snapshot in aggregate without changing it. Pending #154, review evidence and an authorized finance reservation path. No runtime change or live action. Revert tests and records to roll back.

M1 AC03 / #155 · 2026-12-25 PST · Codex. Four new synthetic tests failed before the fix. The local proposal core checks policy time at submission, attendance and exception lists. After restart a retry retains its receipt and a fresh submission can qualify at the effective instant. Node 26.13.1 passed 196 tests with `node --test --test-timeout=15000 tests/{proposals,proposal-collect-tools,proposal-feedback-tools,proposal-revision-rules,proposal-store,proposal-tool-bridge,p0-rehearsal,governance-write-tools,ci-scope}.test.mjs` in Bash. Scaffold and diff checks passed. The wider run could not load the native reply guard test without OpenClaw. CI covers the SDK. No live operations or migration. Revert the change without rewriting the ledger. M1 awaits approved scope, an exception handler and real proposals.

SA2.1 / #217 · December 25, 2026 (PST) · Codex. Extended the synthetic intake fixture to capture tracker requests without headers and veto publication independently. Node 26.13.1 passed 105 tests with `node --test --test-timeout=20000 tests/assignment-*.test.mjs tests/task-{links,pair,tracking,sync-observer}.test.mjs tests/ci-scope.test.mjs` in Bash. Scaffold and diff checks passed. No runtime change, live operation or manual deployment. Pending CI and separately authorized scenario 7.

SA-M0-04/07 · #224 · 2026-12-25 PST · Codex. On Node 24.16.0, `node --test tests/{community-memory-deletion,community-session-memory-config,community-workspace,ci-scope}.test.mjs` (Bash) passed 22 checks. Syntax, scaffold and diff checks passed. CI runs `node scripts/probe-community-session-memory.mjs --deletion-only` with the pin. No local submodule, live account access, binding changes or manual deployment. The initial run lacked a background lifecycle owner. Once fixed, archive-only recall reproduced. Explicit forget cleared the marker, but passive replacement recall timed out. On 3a7d24af native CI passed before and after targeted replacement sync and restart. Reverting the probe leaves runtime state unchanged. Automatic indexing and authorized two-person acceptance remain open.

SA2.1 / #216 · December 25, 2026 (PST) · Codex. Added the opt-in operator review command. On Node 24.16.0 run `node --test tests/{nori-acceptance,task-links,task-tracking,task-sync-observer,task-pair,ci-scope}.test.mjs` in Bash (68 passed). Scaffold and diff checks passed. No live test, permissions change or manual deployment. Remove taskLinks.review to disable and retain the private ledger. Pending CI and authorized scenario 6.

SA2.1 / #215 · December 25, 2026 (PST) · Codex. Added opt-in append-only progress for one blocker and one administrator response per newly paired assignment. Shared the signed profile check with the router. Two suites initially lacked OpenClaw imports. Using Node 24.16.0 and the cached 2026.11.13 SDK, 220 tests passed across intake, Slack, backend, router authority, ACP, task links, tracking and CI scope. Scaffold and diff checks passed. Native plugin verification remains in CI. Disable progressComments and retain the ledger to roll back. No live operation or manual deployment. Next is authorized scenario 5.

SA2.1 / #214 · December 25, 2026 (PST) · Codex. A paraphrase created a second ticket when a legacy intent lacked a latest-creation binding. Check scoped acceptance bindings before scanning and in the transaction. Preserve intents.sqlite when disabling assignmentIntake. Initial runs lacked workspace dependencies and native source. With Node 24.16.0 and the offline OpenClaw 2026.11.13 SDK, intake, task loop, tracking, pairing, continuation, dispatch guard, stop, FlowStore, control and notice tests passed (656 passed, 26 conditional skips). The source-only participant stop test and plugin verification await CI. No manual deployment or live calls. Next step is authorized scenario 4.

SA2.1 / #213 · December 25, 2026 (PST) · Codex. Reproduced a blocked short Slack follow-up, then allowed lookup only for short messages and references. 679 passed, 27 backend or CLI skips. Native CI and live acceptance pending.

SA2.1 / #213 · December 25, 2026 (PST) · Codex. Added read-only tracker resolution to optional assignment intake. Disable by removing assignmentIntake and preserve intents.sqlite. A concurrent paraphrase initially created a duplicate in the fixture. The transaction now checks the latest creation against the scan. Fixed a missing fixture state and local SDK imports. Node 24.16.0, offline OpenClaw 2026.11.13 and REIN_TEST_SQLITE_SDK passed 677 tests across intake, task loop, tracking, continuation, dispatch, stop, FlowStore, native control and notices. 27 backend or CLI skips. Scaffold and diff checks passed. Native source verification awaits CI. No live tests or manual deployment. Next step is authorized scenario 3.

SA2.1 / #212 · December 25, 2026 (PST) · Codex. Added mutually exclusive syncLinearAppAuthorId and legacy syncBotId modes. Checked public issue and list contracts with @octokit/openapi-types 30.0.0 and the Linear issue, project and attachment types with @linear/sdk 104.3.0 after the raw GitHub schema endpoint returned 503. Node 24.16.0 passed 230 synthetic tests across assignment scenarios, task links, acceptance, pairing, tracking and Slack controls, plus six manifest/runtime cases, scaffold and diff checks. No live calls or production edits. Restore the prior mirror field without deleting the ledger to roll back. CI and live pairing pending.

SA2.1 / #212 · December 25, 2026 (PST) · Codex. Merged main at 73cf8950. Preserved #174 notices and named Nori in the new Linear thread receipt. The initial chat notice test lacked TypeBox. After providing the pinned 1.3.30 locally, the expanded synthetic suite passed 706 tests with 27 backend or CLI skips. CI and live acceptance pending.

SA2.1 / #212 · December 25, 2026 (PST) · Codex. Added optional [assignment intake](../reference/assignment-intake.md) to rein_task. The existing router-config package gates Jev. Remove assignmentIntake to disable and preserve the intent database. No live test or manual deployment. Initial hook ordering, delayed-read fixture, missing local SDK links and handbook length checks were corrected. Node 24.16.0 with the offline published SDK and REIN_TEST_SQLITE_SDK ran intake, task-loop, tracking, pairing, dispatch, stop, native control and continuation regressions. The multiline regression failed before the fix and passed after it, including slash-command and private-text refusals. 680 passed, 27 skipped for backend variants or the unbuilt CLI. Scaffold and diff checks passed. Native CI and authorized scenario 2 remain pending.

SA-M0-05/06/07 · SA-OPS-01 / #56 · December 25, 2026 (PST) · Codex. Extended the scoped routing fixture only. Node 26.13.1 passed syntax checks, 21 ledger and CI selector tests, three simulated wrapper sequences, scaffold and whitespace checks. On 56b11f2 all six runs ended in errors without a recorded provider entry. The probe now follows the last tagged user input at both boundaries, reports missing context fields and waits for inbound dispatch to return after cancellation. Five synthetic marker cases passed. The worktree has no upstream checkout. Run `node scripts/verify-scoped-routing.mjs runtime/magpie-fixture` in the pinned Router and Magpie job. On f7da72da the sequences, ledger and loopback assertions passed before a missing timeout warning failed the job. Two offline controls used the pinned stream guard, promise tracker and cleanup timer with synthetic logging and activity tracking. The revised probe distinguishes a late provider from a timed-out cleanup. The [pinned gateway job](https://github.com/rein-protocol-foundation/nori-agent/actions/runs/51804297722/job/160155103644) passed on 11d2ab68. The native cleanup timeout remains unconfirmed. See [remaining acceptance](acceptance-evidence.md#auxiliary-inference-and-run-ownership). No live accounts, inference, alerts or deployment. Revert the fixture change to roll back.

SA-M0-05/06/07 · SA-OPS-01 / #56 · December 25, 2026 (PST) · Codex. Two failures reproduced on the original router. Enforced native route eligibility for simple completions and kept their gateway metadata out of foreground results. Node 26.13.1 with cached OpenClaw 2026.11.13 passed 275 synthetic tests after including the scheduling fixture dependency and allowing loopback for the mock backend. Run `node --test tests/{scoped-router,usage-limits,router-internal-turns,router-tool-call-guard,community-session-memory-config,subscription-quota,community-gateway-config,subscription-router,subscription-provenance,sa-ops-cron-ingress,router-development,router-foundation-admin,magpie-spend-policy}.test.mjs`. Scaffold and whitespace checks passed. Pinned native suites left to CI. No live accounts, models, alerts or manual deployment. Revert the router change without resetting the ledger to roll back. Open for [late first dispatch and native acceptance](acceptance-evidence.md#auxiliary-inference-and-run-ownership).

SA-S07 / #221 · December 25, 2026 (PST) · Codex. Kept the scoped run through key verification and fallback. Recheck its shared lease before releasing events and recording usage. Enforce text input on native and locked turns. Reserve daily attempts after local stop checks and before consuming the final call. Roll back by reverting the router patch with the existing ledger retained. No schema, configuration, account or deployment changes.

Node 24.16.0 and cached OpenClaw 2026.11.13. Four new cases failed against the original router. A fifth caught a rejected reservation consuming the final call during development. Resolved missing SDK dependencies and TypeBox offline. 259 tests passed in scoped-router, usage-limits, router-internal-turns, router-tool-call-guard, subscription-router, subscription-quota, router-development, lark-development, community-session-memory-config, community-workspace, community-gateway-config, community-tools, sa-ops-cron-ingress and discord-router-selection. Two Feishu source tests failed to start without vendor/openclaw/scripts/tsx.mjs and were excluded from that count. Scaffold and diff checks passed. Native checks await CI. Keep #221 open for the [remaining acceptance](acceptance-evidence.md) and reuse #586 independently.

SA-ROUTE-01/02 · SA-COST-01 / #67 · December 25, 2026 (PST) · Codex. Two regressions reproduced the status view listing its new primary again in inherited fallbacks. Console and runtime now filter after all overrides. No route or deployment settings changed. Revert the projection change and tests to roll back. The fresh checkout lacked workspace links and SDK dependencies. Local links and cached npm OpenClaw 2026.11.13 resolved them. Node 24.16.0 passed 302 tests across 12 routing, console, admission and budget suites. Native CI pending. Keep open for channel and quota evidence.

NORI-BRANDING / Refs #174 · 2026-12-26 PST · Codex · Partial. Named Nori in partnership reports and approval cards. Added plain-language refusals and reused card status labels when edits fail. The full offline install lacked @slack/types@3.6.0. The filtered frozen install succeeded. Node 24.16.0 passed 53 workflow, mail, plugin boundary and CI scope tests, scaffold checks and diff checks. The native Gateway assertions run in CI. No live Slack or email traffic. Fresh recipient evidence and #237 human clicks remain pending. Revert the presentation and test changes to roll back. No migration.

NORI-BRANDING / #174 · December 25, 2026 (PST) · Codex. Updated fixed task and operations notices. Revert copy and tests to roll back. No migration. Offline frozen pnpm install and cached npm openclaw@2026.11.13, Node 24.16.0. The 160-test baseline and 186 expanded tests passed, along with scaffold and diff checks. Two local npm Gateway probes loaded rein-acp but omitted the synthetic Slack channel and were stopped before dispatch. Native source checks remain for CI. No manual deployment or live test. See [remaining acceptance](../reference/nori-branding.md).

SA-M1/M2 / #235 · December 30, 2026 (PST) · Codex. [Continuation](../../../plugins/rein-acp/continuation.mjs) now defers delivery during stop admission while retaining revision checks. Skipping all reconciliation failed the observer conflict tests and was discarded. The initial eight suites missed a lost native wait with direct delivery enabled. After independent review, human stops suppress deadline notices, posts and fallback links. Restart hints separate cancellation checks from reportable work. Eleven offline suites passed 598 checks with 26 backend-specific skips. Scaffold and diff checks passed. No production change or acceptance command. The pinned SDK has no plugin cancellation for an exact run ([upstream request](https://github.com/openclaw/openclaw/issues/209813)). A missing wait can leave cancellation pending beyond the rollback window. Require bounded native execution and cancellation without inference or outbound delivery before a fresh two-account test. Pending independent review and CI. Revert the controller change to roll back without migrating stored Flows.

SA-M1/M2 / #235 · December 25, 2026 (PST) · Codex. Added four [recovery checks](../../../tests/acp-recovery.test.mjs) and a fixture. Revert tests and records to roll back. No runtime change, historical replay, live accounts or manual deployment. Resolved missing workspace and Markdown imports with local links and cached npm dependencies including OpenClaw 2026.11.13. Corrected the child setup and asserted revocation at the tool gate. Node 24.16.0 with REIN_TEST_SQLITE_SDK pointing to the published dist/plugin-sdk/sqlite-runtime.js ran `node --test tests/{acp-recovery,task-continuation,task-continuation-sqlite,task-continuation-native,run-control-native,flow-store-sqlite,dispatch-guard}.test.mjs` in Bash. 506 passed, 26 existing backend skips, zero failures. Native CI and separately authorized second-account acceptance pending.

SA-M1 / #236 · December 25, 2026 (PST) · Codex. Added isolated tool checks to the existing continuation suite. Revert the tests to roll back. No runtime or deployment changes. Missing workspace imports and an npm exec cache miss were resolved with offline frozen pnpm 12.15.0 and cached openclaw@2026.11.13. On Node 26.13.1, set REIN_TEST_SQLITE_SDK to the absolute path of dist/plugin-sdk/sqlite-runtime.js in that package and run `node --test tests/task-continuation{,-sqlite,-native}.test.mjs tests/{host-guard,host-guard-read,querit-search,task-result}.test.mjs` in Bash. 589 passed, 26 existing mode-specific skips, zero failures. Scaffold and diff checks passed. Pinned source checks remain with CI.

SA2 / #200 · December 26, 2026 (PST) · Codex. On ade89334, added reviewScope, projected baselines and per-tuple registration evidence. Revert both new selector fields together by removing reviewScope and policySource, retaining the full configured policy and private history. Node 24.16.0 with cached openclaw@2026.11.13 offline and scripts disabled. Initial window suite lacked the foundation-backend workspace link. After linking it, Bash `node --test tests/slack-participation{,-review}.test.mjs tests/slack-{text-window,attachment-receipt}.test.mjs tests/router-{split,console,development}.test.mjs tests/subscription-router.test.mjs` passed 146. Eight schema cases, scaffold and diff checks passed. Native CI and authorized live acceptance pending. No live operation or submodule initialization. After merging main at `c8febf29` into #611, all 146 tests and eight schema cases passed again. The development scope retained its threshold through promotion and rollback. The direct cost guard still rejects review-store. Live verification requires separate cost protection.

SA2 / #200 · December 25, 2026 (PST) · Codex. Added registration IDs and generations to opt-in decision evidence and a read-only `verify-policy` command. Revert the additions without migrating private JSON. The initial SDK imports failed. Linked local workspace packages and installed cached openclaw@2026.11.13 offline with scripts disabled. Node 24.16.0 passed 118 tests via Bash `node --test tests/slack-participation{,-review}.test.mjs tests/router-{split,console}.test.mjs tests/subscription-router.test.mjs`, scaffold and diff checks. Native fixture awaits CI. No submodule initialization, real accounts, sends or manual deployment. Authorized live rollout and restoration checks remain open.

SA2 / #199 · December 25, 2026 (PST) · Codex. Added optional per-source Slack final receipt observation and nested inspection. Revert these code changes to roll back. Existing private JSON rows need no migration. Node 24.16.0 initially lacked OpenClaw. Linked the matching published SDK (2026.11.13) and workspace dependencies locally. Baseline 33 passed. `node --test tests/slack-participation{,-review}.test.mjs tests/router-console.test.mjs tests/subscription-router.test.mjs tests/router-split.test.mjs` passed 117. Scaffold and diff checks passed. Source-based fixtures and plugin verification deferred to CI with the submodule uninitialized. Read-only aggregate checked. No live test, message, replay or manual deployment. Keep #199 open for controlled Slack readback and terminal worker silence.

D02 / #539 · December 25, 2026 (PST) · Codex. Test-only Lark help. Remove the test to roll back. Node 24.16.0 baseline 114 passed using the existing toolchain after npm could not resolve the standalone binary. Fixed missing imports locally with workspace links and cached openclaw@2026.11.13 and Markdown packages (scripts disabled). Two native policy tests failed to load vendor/openclaw/scripts/tsx.mjs. Submodule left uninitialized for CI. Zsh `node --test --test-skip-pattern='^(pinned native Feishu policy|per-group exact caps)' tests/lark-{workspace,development,action-help,topic}.test.mjs tests/tool-{discovery,envelope}.test.mjs` passed 146 with those two excluded. Scaffold and diff checks passed. No live model, account or manual deployment. Verify installed plugin separately only on authorized rollout.

#357 · December 25, 2026 (PST) · Codex. Added the [read-only upstream report and opt-in watch](../runbooks/upstream.md#read-only-preview-and-weekly-watch). Node 24.16.0 passed seven automation and thirteen CI scope tests plus `node scripts/check.mjs`. Local pnpm 12.4.2 ran `pnpm upstream:update --extended-stable --report` with the repository script mapping in a disposable fixture. No pin change, submodule setup, deployment or live comment. Native integration awaits CI. Keep `OPENCLAW_WATCH_ISSUE` unset until authorized, clear it to disable, and revert the helper changes to restore the old CLI. Real weekly acceptance remains open. After syncing #574, the standalone job on b0b2085 failed because the Slack review suite now imports the native reply runtime. Its new scope assertion failed before classification and passed after routing it to the full SDK job. No native test was removed.

D04 / #541 · December 24, 2026 (PST) · Codex. Validate raw Gateway stdout after process checks. Remove `taskLinks.diagnostics` to disable extra stderr output. Node 24.16.0 passed 5 baseline and 10 updated task-link tests. Bash `node --test tests/task-{tracking,sync-observer,pair,links,links-native}.test.mjs tests/nori-acceptance.test.mjs` passed 50 with one opt-in native Gateway skip. Scaffold and diff checks passed. Submodule uninitialized, CI pending. No live operations or manual deployment.

D03 / #540 · December 25, 2026 (PST) · Codex. Local synthetic verification passed. Development ACP launch examples now follow authorized preparation. Checkout details travel in the worker assignment and review steps follow settlement. Direct mode keeps the minimum launch route. Revert the prompt and result changes without migrating Flow data. No execution or permission changes.

Node 24.16.0, pnpm offline and cached npm openclaw@2026.11.13 with scripts disabled. Point the ignored rein-acp and slack-trust dependency links at that SDK and REIN_TEST_SQLITE_SDK at its absolute dist/plugin-sdk/sqlite-runtime.js. Baseline task-loop 38 and continuation 153 passed. A fixture initially lacked the development channel. The first edit broke stale-wake recognition. Restored the recognized prefix and updated prompt assertions. After resolving missing SDK imports, the task-loop suite passed 39. Bash `node --test tests/task-continuation*.test.mjs tests/{task-summary-retention,continuation-adapters,run-control-native,flow-store-sqlite,slack-report-delivery,slack-task-loop,director-acp,rein-acp-flow-store-selection,wake-guard,steered-requests,tool-envelope,dispatch-guard,development-turns,codex-failure-handling,artifact-handoff,trusted-slack-guidance,host-guard-read,stop-cutoff}.test.mjs` passed 746 with 26 existing native RunControl and TaskFlow projection skips. Scaffold and diff checks passed. CI pending. No submodule initialization, live account tests, sends or manual deployment.

R03 / #532 · December 24, 2026 (PST) · Codex. Added optional development review views after the existing file and settlement checks. Default full reads and final delivery are unchanged. Remove the optional parameters and projection to roll back without migration. Node 24.16.0 with the rein-acp peer pin npm openclaw@2026.11.13 installed offline with scripts disabled. REIN_TEST_SQLITE_SDK points to the absolute dist/plugin-sdk/sqlite-runtime.js path beside file-access-runtime.js. No submodule initialization.

Default suite passed 150 before and 153 after. The native race fixture initially edited a task after the ledger froze its terminal observation. It now injects the conflicting resolve at the RunControl boundary. After linking the missing foundation-backend workspace dependency, Bash `node --test tests/task-continuation*.test.mjs tests/{task-summary-retention,continuation-adapters,run-control-native,flow-store-sqlite,slack-report-delivery,slack-task-loop,director-acp,rein-acp-flow-store-selection,wake-guard,steered-requests,tool-envelope}.test.mjs` passed 568 with 26 existing native RunControl and TaskFlow projection skips. Native integration awaits CI. No live accounts, sends or manual deployment.

R05 / #534 · December 24, 2026 (PST) · Codex. Human change stores optional reason (512 UTF-16 units), revision pair and request time with the pending scope in one Flow CAS. The newest 16 entries define the replay window. The request reference hashes owner, Flow, admitted session, sender, run and tool call. A different payload under the same reference fails. Supply scopeRevision to reject stale edits even after trimming. No migration. To roll back, stop recording changes and keep history excluded from general views until affected Flows expire.

Node 24.16.0, offline npm openclaw@2026.11.13 from the rein-acp peer pin. Initial SDK and caller imports lacked transitive packages. Installed the full cached release with scripts disabled and set REIN_TEST_SQLITE_SDK to its absolute dist/plugin-sdk/sqlite-runtime.js path with sibling file-access-runtime.js. Default continuation suite passed 145 before and 150 after. Bash `node --test tests/task-continuation*.test.mjs tests/{task-summary-retention,continuation-adapters,run-control-native,flow-store-sqlite,slack-report-delivery,slack-task-loop,director-acp,rein-acp-flow-store-selection,wake-guard,steered-requests,tool-envelope}.test.mjs` passed 559 with 26 existing native RunControl and TaskFlow projection skips. The overlapping host-guard-read, slack-task-loop and trusted-slack-guidance run passed 137/137. Scaffold and diff checks passed. Native integration awaits CI. No live accounts, delivery or manual deployment.

R02 / #531 · December 24, 2026 (PST) · Codex. Added opt-in `skill_page`. Remove `selfStatus.skillPaging` to roll back independently. Node 24.16.0 baseline 15 passed. Initial module imports failed in the fresh worktree. Linked workspace and Markdown dependencies, used cached public openclaw@2026.11.13, and reran `node --test tests/{self-status,status-answer,slack-task-loop,director-acp,tool-discovery,slack-trust,development-turns,ci-scope,agent-profiles,rein-acp-flow-store-selection}.test.mjs` in zsh. 129 passed, none skipped. Ajv config, scaffold and diff checks passed. Full suite and source-backed verification left to CI, submodule uninitialized. No live account, send or manual deployment.

R06 / #535 · December 24, 2026 (PST) · Codex. Added read-only trace with ten prior links at most. Node 24.16.0, Bash `node --test tests/task-{tracking,sync-observer,pair,links,links-native}.test.mjs tests/nori-acceptance.test.mjs` passed 45, with one opt-in native Gateway skip (submodule absent). Two initial fixture assertions were corrected for negative CLI arguments and canonical macOS temporary paths. Scaffold and diff checks passed. CI pending. No live operations or manual deployment. Stop invoking trace to roll back. Existing links, schema and sync observer are unchanged.

A07 / #529 · December 24, 2026 (PST) · Codex. Compiled administrator paths at registration. Node 24.16.0 passed 7 baseline tests and the same 7 with the old example and tests from 46497e26 against the new bridge. Bridge and CI scope passed 24/24. Ajv 8 accepted both examples and rejected malformed rules. Scaffold and diff checks passed. Full repository and native loader tests deferred to CI with the submodule uninitialized. No live calls or manual deployment. Disable affected operations before reverting.

A04 / #526 · December 24, 2026 (PST) · Codex. Added list_task_summaries behind taskSummaries (off by default). Node 24.16.0 workspace tests passed 106 before and 114 after. The expanded Lark run initially lacked workspace links and the SDK, including in the CLI subprocess. Offline frozen install and npm openclaw@2026.11.13 SDK resolution inherited through NODE_OPTIONS gave 132 passes across tests/lark*.test.mjs. Excluded two source-dependent tests (pinned native Feishu and per-group exact caps) for CI. Scaffold and diff checks passed. Disable the flag to roll back. Verify the separate host copy during authorized rollout. No live reads, delivery or deployment.

E02 / #537 · December 24, 2026 (PST) · Codex. Added opt-in receipt observation with atomic event and consumer progress. Node 24.16.0 baseline passed 18 tracking tests. Fixed six initial test assertions that required a space after a GraphQL query name. Run `node --test tests/task-{tracking,sync-observer,pair,links}.test.mjs` in Bash. All 39 passed, none skipped. Scaffold and diff checks passed. Native checks await CI. No live accounts, scheduled jobs or manual deployment. Stop invoking the observer and retain private state for rollback.

R04 / #533 · December 24, 2026 (PST) · Codex. Node 24.16.0 baseline passed 8 retention and 143 continuation tests. Retention now passes 9. Four caller files initially lacked package links. After linking local workspace packages and the offline npm release `openclaw@2026.11.13`, set `REIN_TEST_SQLITE_SDK` to its absolute `dist/plugin-sdk/sqlite-runtime.js` path (sibling `file-access-runtime.js` for file tests). Run `node --test tests/task-continuation*.test.mjs tests/{task-summary-retention,continuation-adapters,run-control-native,flow-store-sqlite,slack-report-delivery,slack-task-loop,director-acp,rein-acp-flow-store-selection,wake-guard,steered-requests,tool-envelope}.test.mjs` in Bash. 544 passed, 26 existing TaskFlow projection and native RunControl skips, zero failures. Scaffold and diff passed. Full native integration awaits CI. No live accounts or manual deployment. Omit view to restore full lists. No migration.

R01 / #530 · December 24, 2026 (PST) · Codex. Node 24.16.0 baseline 139 passed, updated continuation 143 passed. Four caller suites initially lacked workspace or Markdown dependencies. After linking local pinned packages, `node --test tests/task-continuation*.test.mjs tests/{continuation-adapters,run-control-native,flow-store-sqlite,slack-report-delivery,slack-task-loop,director-acp,rein-acp-flow-store-selection,wake-guard,steered-requests,tool-envelope}.test.mjs` passed 529 with 26 existing TaskFlow projection and native RunControl skips. Set `REIN_TEST_SQLITE_SDK` to the absolute path of `dist/plugin-sdk/sqlite-runtime.js` from cached npm `openclaw@2026.11.13`. Both that file and sibling `file-access-runtime.js` matched the offline npm tarball byte for byte. Scaffold and diff passed. Submodule uninitialized, source integration left to CI. No live delivery or manual deployment. Roll back with `continuation.startupOverview: false`.

A06 / #528 · December 24, 2026 (PST) · Codex. Only status reads project pending drafts as expired at or after the saved deadline. Roll back the projection and expired report label without migrating records. The original 25 workflow tests passed. With Node 24.16.0, 27 workflow, 4 mail and 11 Slack trust tests passed with zero skips. Slack trust initially lacked the SDK, then its dependencies. Resolved the public SDK imports against a temporary offline installation of npm openclaw@2026.11.13. Scaffold passed. Full suite and native plugin checks left to CI. No live actions or manual deployment. #237 remains separate.

A05 / #527 · December 24, 2026 (PST) · Codex. Added optional REST read error details. The baseline passed 5 tests and the expanded suite passed 7 with Node 24.16.0. Standalone tests initially lacked workspace dependencies. After offline frozen installation, 10 synthetic CLI fixtures failed because their interpreter path contained spaces. Rerunning `node scripts/ci-tests.mjs` with the same Node binary at a space-free path passed 1,795 and skipped two (built CLI and Linux UID). Scaffold and diff checks passed. Full SDK suite and native loader left to CI. No live actions or manual deployment. Remove optional error details to roll back.

E01 / #536 · December 24, 2026 (PST) · Codex. Added revision-checked review reservations and consumption. The initial crash reproduction failed as expected. An existing duplicate-write counter also counted retry metadata on three backends. It now measures the first settlement transition. Scaffold and diff checks passed. Node 24.16.0 ran `node --test tests/task-continuation*.test.mjs tests/continuation-adapters.test.mjs tests/run-control-native.test.mjs tests/{flow-store-sqlite,slack-report-delivery,slack-task-loop,director-acp,rein-acp-flow-store-selection,wake-guard}.test.mjs` with the cached npm OpenClaw 2026.11.13 SDK. 494 passed, 26 skipped for native TaskFlow projection and RunControl differences. Source build and native integration left to CI. No manual deployment. Roll back retries with `continuation.reviewRecovery: false`. Reproduced lost timer recovery during a concurrent status write. Retry the same reservation with at most three validation passes. Both required checks passed on e829fdc1. Strict branch protection required syncing #551. After sync, 139 baseline and 500 expanded tests passed with 26 backend skips. CI rerun pending.

A03 / #525 · December 24, 2026 (PST) · Codex. Added write_verified behind verifiedSheetWrites (default off). Unconditional PUT can overwrite intervening edits between comparison and write. Never retry or compensate. Disable the flag independently of native reads, writes and admission. Corrected two test fixtures for encoded ranges and a second authentication. Initial caller run lacked SDK imports. With cached OpenClaw 2026.11.13 and Node 24.16.0, `node --test --test-skip-pattern='pinned native Feishu policy|per-group exact caps:' tests/lark*.test.mjs tests/tool-{discovery,envelope}.test.mjs` passed 136/136. Standalone tests passed 1,851 with two skips (built CLI, Linux UIDs). Scaffold and diff checks passed. Two upstream Feishu cases and native plugin checks await CI. No live account, submodule setup or manual deployment. Check the separately installed /opt/nori-lark-workspace modules and manifest during authorized rollout. Both required checks and the native plugin suite passed on 8b27d96e. GitHub required a fresh run after #560 landed. Synced 77bd8ae9 and passed the 136 local checks again.

A02 / #524 · December 24, 2026 (PST) · Codex. Task create validates the serialized body after admission. Live access checks and action field restrictions remain in force. Scaffold and diff checks passed. After resolving missing SDK dependencies with cached OpenClaw 2026.11.13, two native Feishu tests could not load upstream scripts/tsx.mjs. Leave these and native plugin verification to CI. Run `node --test --test-skip-pattern='pinned native Feishu policy|per-group exact caps:' tests/lark*.test.mjs tests/tool-{discovery,envelope}.test.mjs` for the remaining 105/105. Ten synthetic CLI tests initially failed with spaces in the Node path. Using the same Node 24.16.0 binary at a space-free path, standalone tests passed 1,818 with two skips (built CLI, Linux UIDs). No live access or manual deployment. Check /opt/nori-lark-workspace separately at authorized rollout. Roll back the create mapping without deleting or replaying tasks.

A01 / #523 · December 24, 2026 (PST) · Codex. The Lark guard and tool factories read live configuration. Requests recheck the original caller and account after authentication and before returning success or failure. No write retries. Scaffold passed. Standalone tests passed 1,767 with two skips (built CLI and Linux UID). Initial router imports lacked the SDK. With the cached OpenClaw 2026.11.13 package available to child processes, 28/30 caller tests passed. Two native Feishu fixtures lacked upstream scripts/tsx.mjs locally. The pinned SDK job and both required checks passed on 89e5743c. GitHub requested fresh checks after main advanced. No submodule setup, live access or deployment. During authorized rollout verify the installed /opt/nori-lark-workspace version separately. Disable the affected optional tools before any unsafe rollback.

#343 · December 24, 2026 (PST) · Codex. Action descriptions and validation share one field list per operation. Node 24.16.0 scaffold and diff checks passed. Caller imports initially lacked SDK and Markdown dependencies. Used cached npm OpenClaw 2026.11.13 and the pinned Markdown packages. Two native Feishu cases failed to start without the upstream scripts/tsx.mjs. With those left to CI, `node --test --test-skip-pattern='pinned native Feishu policy|per-group exact caps:' tests/lark*.test.mjs tests/tool-{discovery,envelope}.test.mjs` passed 86/86. No live access, submodule setup or manual deployment. Merge leaves the installed /opt/nori-lark-workspace copy unchanged. Verify it separately during an authorized rollout. Disable affected tools before reverting to unrestricted inputs. Both required checks and the SDK plugin job passed on 4553666d. GitHub required fresh checks after #556 merged.

D01 / #538 · December 24, 2026 (PST) · Codex. Node 24.16.0 initially lacked workspace links for the envelope suite. Linked the local reply-presentation and slack-trust packages. Existing envelope and Lark regressions passed 53/53 before and after. Nine scorer tests (including a read before an authorized write that previously counted as an error), byte-for-byte baseline comparison and scaffold passed. No skips in these suites. CI pending. No SDK setup, online model, live tools or deployment. Remove the offline fixtures, script and tests to roll back.

SA-M2 / #551 follow-up · December 24, 2026 (PST) · Codex. Both required checks passed and 0672c029 deployed at 19:23 PST. The Slack request reached review verbatim. Both workers completed once with one shared delivery, but assignments and the answer still imported an unrelated premise from the automatic room window. Filter only that provider-side window for Main on matched new Slack thread roots. Scaffold and package checks passed. With the pinned SDK, 818 targeted tests passed and 27 skipped. A read-only reconstruction of the test projection preserved the other six fragments. CI and fresh Slack verification pending.

SA-M2 / #549 follow-up · December 24, 2026 (PST) · Codex. Both required checks passed and 29a69cfb deployed at 18:44 PST. Two single-attempt jobs shared one confirmed answer without a compliance disclaimer. Both assignments still imported a premise, and the answer mentioned agreement. The embedded runner omitted currentUserMessage and the returned tool state lacked the question. Added a bounded check against the received Slack text before using the embedded prompt. Scaffold passed, 715 tests passed and 27 skipped. SQLite with native run control passed 106 and skipped 24. CI and fresh Slack verification pending.

SA-M2 / #546 follow-up · December 24, 2026 (PST) · Codex. Both checks passed and 00e63eed deployed at 18:20 PST. Two independent workers shared a single confirmed Slack response. It carried an unrelated premise and an unrequested disclaimer. Bound the question to its human dispatch for assignment and review. After integrating #547, scaffold passed, 709 targeted tests passed and 27 skipped. SQLite with native run control passed 104 and skipped 24. CI and a fresh Slack test remain.

R28 / CMO · December 24, 2026 (PST) · Codex. Reproduced duplicate delivery across reviews. Initial test startup lacked workspace dependencies. With local dependencies, three new cases failed before the fix. Scaffold passed and 210 CMO tests passed with one Linux UID skip. Pending CI and a fresh Slack observation. No historical replay.

SA-M2 / #546 · December 24, 2026 (PST) · Codex. Reproduced the CI package manifest failure. Listed research.mjs and verified that npm pack includes the module byte for byte. The aggregate integration check failed on that plugin job. Scaffold and focused tests passed with the offline SDK in a clean export (630 passed, 27 skipped). Pending CI and a fresh Slack probe after deployment.

SA-M2 / #545 follow-up · December 24, 2026 (PST) · Codex. Both required checks passed. Deployed 8579eeeb at 17:46 PST. The explanation test passed. The independent workers shared a receipt, but a prior malformed supplement sent a separate internal report. Fixed the instructions, reference expansion and validation. First run exposed a stale process assertion and ten synthetic CLI fixture failures caused by a space in the Node interpreter path. Updated the assertion and ran the same Node build from a space-free path with the temporary offline SDK. Scaffold and whitespace checks passed, 616 tests passed and 27 skipped. Pending source CI and a fresh live test. Do not replay old requests.

SA-M2 / #543 follow-up · December 24, 2026 (PST) · Codex. Both checks passed. Production deployed 15093424 at 17:22 PST. Backed up and synced four CMO workspace instructions. Isolated Slack media passed. Live research exposed a direct yield acknowledgment and omitted review fields. The follow-up preserves private resume context and shares only confirmed identical answers in the same review turn. Scaffold passed. With the temporary offline SDK, 375 tests passed and 26 skipped. Pending CI and fresh Slack verification. Do not replay previous requests.

SA-OBS-02 / #68 · December 24, 2026 PST · Codex. Added host-only prospective metadata capture and explicit coverage gaps to the existing receipt. The first run exposed ten CLI fixture failures from a space in the interpreter path and a gateway-only wording regression. Used the same Node 24.16.0 binary in the isolated checkout and corrected the wording. Scaffold passed. Reproduced both #552 findings, merged 339f8a3e and verified cross-midnight identity reconciliation with either source arriving first. Standalone tests passed 1,735 with two skips for the built OpenClaw CLI and Linux UID changes. Native checks remain in CI. Pending authorized registration of the private sidecar and read-only reconciliation of a full subsequent Los Angeles day. No live calls, replay, historical refresh, sends or manual deployment.

R28 / Discovery · December 24, 2026 (PST) · Codex. Added a prompt hook for existing Discovery jobs and aligned new jobs, editorial guidance and field errors. Ten synthetic CLI tests initially failed with spaces in the Node interpreter path. With a space-free path both Node 24 and 26 passed 194 CMO tests with one Linux UID skip. Scaffold passed. After CI and deployment check the next scheduled run for invalid inputs and any expected reviewed card. No replay, live search, private workspace overwrite or cron edits. Merged main at 60c0053f and verified that Discovery keeps marketing standards alongside the tool examples. The combined suite passed 200 CMO tests with one Linux UID skip.

SA-M2 / CMO · PR #543 · December 24, 2026 (PST) · Codex. Integrated the marketing standards change from #542. A reviewed post retains unresolved requirements and the specific input needed. Questions followed by an explicit revision command admit the edit and keep the explanation alongside the verified text. Scaffold and 542 targeted tests passed, 27 skipped. Merged #544 while preserving both evidence records. Scaffold and 542 targeted tests passed on the combined tree, 27 skipped. Awaiting hosted checks and a fresh post-deployment Slack test.

SA-M2 / CMO · December 24, 2026 (PST) · Codex. Separated internal reports from successful member replies and retained failure recovery. Scaffold passed. Standalone tests passed 1,711 with two skips. The combined checkout passed 338 focused checks with one skip using a temporary offline SQLite SDK. The full local run had 54 failures without the pinned upstream build. A synthetic Slack test account delivered the isolated response. Its temporary adapter misread the nested receipt and thread readback confirmed one copy. Do not resend. Next verify source-build CI, deployment and a fresh live conversation.

SA-M2 / #519 follow-up · December 24, 2026 (PST) · Codex. Local only. The deadline
checker could backfill expired Slack replies even when startup skipped the recovery
wake. A controller-start cutoff also lost recent results during downtime. Reproduced
and corrected this using the original 24-hour recovery window. Mixed-age fixtures
verify one original-thread delivery and no historical post. All 42 focused checks
passed on three configurations, plus 17 task-result tests. Broader run across
continuation and callers includes 374 passes, 26 skips and 28 failures
from missing OpenClaw SDK modules. Native CI and deployment remain pending.

PR #542 · December 24, 2026 (PST) · Codex. Checked the rendered subject and planned post titles at review, claim and delivery. Both regression cases failed before the fix and passed afterward. Scaffold and whitespace checks passed. Native CI and live acceptance pending.

CMO marketing standards · December 24, 2026 (PST) · Codex. Added owner-scoped editorial revisions without filesystem grants. Scaffold and 198 CMO checks passed, one Linux UID check skipped. Ten synthetic CLI cases initially failed with spaces in the interpreter path and passed using the same pinned Node at a space-free path. Native checks run in CI. No live writes. Verify owner delegation, receipts and fresh drafts after rollout. Retain the editorial database on rollback.

R28 · December 23, 2026 (PST) · Codex. Video research uses an independent host ledger, separate from X growth. Native cron evidence is scoped to the video and weekly review jobs. Scaffold, 182 CMO tests and systemd verification passed. One Linux UID skip. After CI, back up and update the video and publishing reminder jobs in place, install timer and verify first digest. No live episode tested.

R28 / Search · December 23, 2026 (PST) · Codex. Added nori-web-search to shared discovery, the Main and Community instructions, and the CMO seed and skill list. Local checks passed (460 tests, one Linux-only skip). Hosted tests and Community reads passed. The CMO fixture denied the new file. Reproduced the failure locally, admitted only the guide in the synthetic reader and verified that three unrelated or escaping reads still fail. Native rerun pending. After deployment, sync the private indexes and CMO skill list without replacing local edits, verify native discovery per agent and keep Discovery on Firecrawl.

CMO native delivery · PR #519 · December 23, 2026 (PST) · Codex. Updated both native CMO checks after the obsolete opening sentence failed CI. Added standalone coverage for restoring a corrected draft after a terse acknowledgement. A sandbox failure must now reach its own thread despite the model returning an internal marker. Local checks passed on a temporary OpenClaw 2026.11.13 release with synthetic Slack, with 161 focused and 1,706 standalone tests passing and two standalone skips. No live messages. Next confirm the source build and authorized channel receipts.

Delegated results · PR #519 · December 23, 2026 (PST) · Codex. Replaced the old expectation that a failed turn should stay silent after external actions. Awaited the fallback and preserved recorded actions on lookup failure. Corrected the hook-order assertion and restored a missing local Querit workspace link from the frozen lockfile. Fixed same-kind CMO preview collisions and recovery overwrites. 1,703 standalone checks passed, two skipped. Updated refusal guidance and its old stop-only assertion after the native CI failure. Fixed the local CLI fixture path for workspaces containing spaces. All 158 targeted tests passed. No live messages. Native CI and provider acceptance pending. Merged main at 559c46cd, preserving both sets of verification records. All 153 targeted checks passed on the combined tree. Merged main at 8d3a2da4 and retained both the scheduled video evidence and shared result imports. All 161 focused checks passed.

Delegated results follow-up · December 23, 2026 (PST) · Codex. Added SDK-backed native recovery and an additive partner-request flag. Fixed missing advice triggering a formatter error and installed the matching Darwin ACL dependency only in the temporary SDK fixture. Targeted checks passed 798 with 27 skips. Scaffold and diff checks passed. Two pinned Feishu policy tests await CI. Verify real channel receipts only in an authorized test thread. No live sends or local deployment.

Delegated results · December 23, 2026 (PST) · Codex. Implemented the [result contract and delivery audit](../reference/delegated-results.md) locally. Fixed status-only overwrites, lost return races, a missing workspace dependency link and outdated hook-order assertions found during testing. Used the pinned Node toolchain and a temporary import resolver for the published OpenClaw 2026.11.13 SDK. The targeted suite passed 793 tests with 27 platform or backend skips. Scaffold, syntax and whitespace checks passed. Two Feishu source-policy fixtures failed to start without vendor/openclaw and were excluded from that total. Pending source-based CI and authorized testing on actual channels. Ordinary native timers are process-local. No production configuration, deployment or external messages changed.

CMO partner replies · December 23, 2026 (PST) · Codex. Fixed preview, revision, outcome and member handoff. Restored missing locked dependencies, moved guidance out of the size-limited index, updated the rejection assertion and reran the synthetic CLI fixtures with the pinned Node executable at a space-free path. 184 passed, one Linux UID test skipped. No live writes. Pending native checks, private workspace skill sync and Slack acceptance.

R28 · December 23, 2026 (PST) · Codex. Switched the isolated growth unit to a systemd credential and one fixed API Direct GET. Added safe diagnostics and updated the independent alert. Scaffold, five collector, 18 monitor and 180 CMO checks passed. One Linux UID test skipped locally. Pending CI, email activation, key installation, host switch and sample verification.

Group broadcasts · December 23, 2026 (PST) · Codex. Suppress Slack everyone/channel and Lark all-member replies before model dispatch. Native Slack acknowledgement can precede the hook. The frozen install succeeded online after an offline metadata miss. Scaffold and 38 local tests passed. Native dispatch requires the missing upstream dependencies and runs in CI. CI passed 2,578 tests, skipped 33 and failed one stale Slack ownership assertion. Reproduced the assertion in isolation without the SDK and verified the exact handler list after adding the Lark guard. Pending CI rerun, merge and OCI checks. No live broadcasts. Revert the change to restore previous dispatch.

NORI-AI-NEWS · December 22, 2026 (PST) · Codex. Added a fixed skill worker and one scoped tool for both schedules. The plugin map check initially failed and passed after documenting the package. Scaffold, 80 Python and 25 Node checks passed. Native loading needs CI because this checkout has no upstream source. Pending authorization to install the private skill and apply the two payload patches. Keep independent delivery checks and verify the next daily and weekly runs.

R28 / Lark quotes · December 23, 2026 (PST) · Codex. Look up the exact same-sender message for a Lark topic. Community roots have a bounded 30-minute in-memory fallback. Keep reading-only replies tool-free. No change to gateway permissions or native reply routing. Scaffold and 44 focused tests passed. Pending CI, deployment and a fresh two-turn quote in the internal test group.

R28 / Conversation context · December 22, 2026 (PST) · Codex. Resolve verified Slack review blocks before inference, check membership for queued reminders and reject conflicting native reply targets across Slack, Discord and Lark. The local SDK was unavailable. Native CI exposed stale composition and loader expectations in successive runs. The test suite passed on the second run (2,564 passed, 33 skipped). Both checks now share a static table verified against all three loader traces. Scaffold and 43 focused tests passed locally. Await native loader rerun and read-only deployment verification. No upstream or live approval changes. After merging #486, verified that the same queued review turn rejects unrelated planning and preserves reminder ownership. Local rerun passed 254 tests with one Linux-only skip.

R28 · December 22, 2026 (PST) · Codex. Added marketing work through existing CMO tools. Frozen offline install restored missing packages. Retried synthetic CLI tests from a Node path without spaces. Scaffold and 283 tests passed, one Linux UID skip. Local scheduler suite requires the absent OpenClaw SDK. Synthetic OCI scheduler, file isolation and mock ACP probes passed. Pending CI, deployment and real member verification per the [runtime guide](../reference/cmo-nori-runtime.md). Reproduced the CI failure on a checkout under /home/runner. Verified exact read-only mount pairs on both sandbox paths. The two fixture tests and 39 focused checks passed. CI rerun pending.

R28 / CMO Weekly Updates · December 21, 2026 (PST) · Codex. Replaced four independent drafts with English and Chinese fields. Kept legacy revisions readable without authorizing their publication. Frozen install succeeded online after an offline metadata miss. Scaffold and 186 checks passed with one Linux UID skip. Submitted a separate private Slack review for this week without replaying the email. Pending CI, private skill and host configuration, Discord channel permission and approved delivery evidence.

R28 · December 21, 2026 (PST) · Codex. Check daily X growth receipts from 11:22 Los Angeles time in the independent Slack monitor. 18 monitor tests and four offline collector tests passed, including interrupted delivery, missed runs and recovery. No live X read or test message. Pending CI, installation of the host monitor and first real sample on December 22.

Development credential access · December 21, 2026 (PST) · Codex. Scaffold, 158 Node and 13 monitor tests passed. Native loader, direct Slack transport and dependency checks pending in CI. Back up and install the separate monitor, verify timer and production hooks, then check Slack. No live token test or external test message.

R28 / CMO Weekly Updates · December 21, 2026 (PST) · Codex. Bound Discord, Slack and Lark destinations and four drafts to one approval. Shortened the workspace index and ran Node from a path without spaces after fixture failures. Scaffold and 176 tests passed, one Linux UID skip. Pending CI and authorized rollout. Follow the [runbook](../reference/cmo-weekly-updates.md) to sync the skill and host, verify channels, then check receipts and the private manual WeChat reminder. No live sends.

Development host access · December 21, 2026 (PST) · Codex. Corrected jq selector and checkout walk classification. Linked local workspace packages after a missing dependency. Scaffold and 137 tests passed. Slack trust suite needs the OpenClaw SDK in CI. Host gh 2.45 supports plain pr checks but rejected its JSON flag. Pending CI, merge, deployment and Slack verification. Revert the guard change to roll back. Reproduced and fixed both review findings on clustered search flags and wildcard reuse across commands. Both original queries still passed replay.

R28 · December 21, 2026 (PST) · Codex. Compare real discovery searches on the host. Fixed the missing shared package link found by CI scope tests. Frozen offline install and scaffold passed. PR #470 review reproduced a missing environment fallback. The public Querit resolver now checks provider and endpoint policy before using the gateway environment key and preserves explicit SecretRefs. 159 local checks passed, one Linux-only skip. After CI and rollout, back up settings, import the private pilot separately, verify the active primary and end date, retire the pilot timer and update the two scheduled reviews. Verify the first live pair independently of Slack delivery.

R28 / Slack weekly email status · December 21, 2026 (PST) · Codex. Routed delivery questions before social supervision and restricted aggregate receipts to the verified private marketing owner. Scaffold passed. After integrating video planning and community publishing, both Slack hooks now share the #476 classifier and ledger. Corrected merge syntax, missing-store expectations and a replay assertion that mistook uncertainty for confirmation. 289 local tests passed with one Linux-only skip. Verified community posts cannot use email receipts and subscriber emails reviewed in Slack retain email lookup. Reproduced both review findings and verified routing for newsletter promotions on X and unsupported dates, including in approval threads. All 38 synthetic channel and thread replays passed. Local Slack participation tests require the OpenClaw SDK, unavailable in this checkout. Pending native CI and production verification with captured replies. No live test posts or mail.

R28 · December 21, 2026 (PST) · Codex. Owner authorized the isolated growth timer only. One self-account GET per Los Angeles date, fail closed on interruption or incomplete response. Model jobs read stored counts. Scaffold and 149 tests passed, one Linux-only skip. Installed CLI with synthetic data and network disabled passed after correcting the test working directory. Pending native CI, operator installation and the first scheduled observation. No live X test.

R28 · December 21, 2026 (PST) · Codex. Updated nori-clear-writing, cmo-humanizer, Main's skill index and the isolated CMO reviewer. Scaffold and 159 local tests passed with one Linux UID skip. After CI and deployment, back up and sync both skills and examples into the private CMO workspace. Preserve custom edits, verify the live files and leave posting permissions unchanged. No live sends.

R28 / CMO Weekly Updates · December 21, 2026 (PST) · Codex. Scoped Slack queue replacement, verified scheduled report provenance and separated subscriber copy from review evidence. Checked Slack entity handling and unchanged approval gates. Scaffold passed. Reproduced the legacy summary overflow and verified five full summaries through Slack review and simulated delivery. CMO tests passed 132 with one Linux-only skip after moving Node to a path without spaces. Full local run improved from 107 to 97 failures (1,879 passed, 32 skipped), including missing native OpenClaw and sqlite-vec dependencies. Private writing guide backed up and updated. Both requested Slack corrections verified, no subscriber send. Native CI caught a missed colloquial Chinese queue question. Reproduced locally and added a paired origin question to guard against unrelated queue replies. All 132 local CMO checks passed again with one skip. Native checks passed on a6db69a. Integrated the Foundation layout and admin preview from main. Verified subscriber copy and review-only links with 134 local CMO passes and one Linux-only skip. All seven checks passed on 9a81a68. After integrating the writing changes on main, the CMO and workspace index tests passed 139 with one Linux-only skip. Pending refreshed CI, deployment and scheduled report verification.

CMO Weekly Updates · December 20, 2026 (PST) · Codex. Mandatory per-edition Slack approval by the designated Slack admin account replaces the CLI digest. Community consent, historical exclusions, per-recipient recheck and one-click unsubscribe are covered in the [runbook](../reference/cmo-weekly-updates.md). Cloudflare forwarding created and read back. Resend domain verified and send-only credential provisioned. 157 Nori cases passed, one Linux-only skip. Website 513 passed, one pre-existing admin layout assertion failed on both branches. 40 Go render cases passed. Website deployed and opt-out verified with a synthetic address. Resend hosted welcome template opt-out published and verified. Native CI passed before main advanced. Pending refreshed CI, OCI activation, live approval and delivery checks. No email sent.

R28 / CMO · 2026-12-21 PST · Codex. Added private owner queries before dispatch and preserved planning snapshots across weekly reviews. Fixed a query syntax error caught on rerun. Merged video planning routing, verified mixed stop requests and preserved both skill instructions. After a concurrent link-report CI failure, prepared the shared test configuration before starting either process and retained both concurrent operations. Merged community distribution support. Scaffold passed, 298 Node and four Python checks passed. One Linux UID check skipped on macOS. Next verify the deployed revision and compare actual Slack replies with the ledgers.

Cron reliability · December 21, 2026 (PST) · Codex. Fixed weekly skill reads, save parameters, receipt handling and Slack encoding. Added bounded operator-facing failure reasons and same-bot alert matching. Resolved missing local twitter-text and a missing channel in the journal-failure fixture. Scaffold, 140 Node tests and 12 Python tests passed, one Linux-only skip. After CI and deployment, back up and replace the installed monitor and preserve the updated private weekly skill. Check timer results and the pending review without approving or resending. The Lark community upload grant requires an authenticated console.

CMO Weekly Updates · December 21, 2026 (PST) · Codex. Pin the Rein gallery layout from website PR #65 and include the resulting HTML in the Slack approval digest. Live inspection found an unedited card with Slack-escaped sender brackets and no delivery. Verify exact encoded text as in the concurrent receipt fixes. After integrating #466, scaffold, 171 Node tests and 12 Python tests passed with one Linux-only skip. The narrative sample matched the admin preview byte for byte. Pending CI, deployment and a fresh owner decision. No community mail sent.

CMO weekly revisions · December 21, 2026 (PST) · Codex. Saved admin-requested revisions separately from scheduled evidence. The host checks all cards for the current run before review and again before claiming a send. Backed up the private store and stopped the review timer to protect the old draft. After CI and deployment, run review only, compare the HTML and Slack card, then restore the timer. The owner approves the new card. Scaffold and 177 tests passed, Linux UID case skipped on macOS.

CMO issue date · December 21, 2026 (PST) · Codex. Use the LA batch date and keep last week as the evidence window. Cover confirmed plans and the reviewed program link. After integrating the main branch, 182 tests passed, including delayed approval, and the Linux UID test was skipped on macOS. Verified both unsubscribe paths and removed two synthetic fixtures. Pending deployment and new card verification before admin approval.

CMO same-thread approval · December 21, 2026 (PST) · Codex. Revisions accept a standalone administrator decision in the original Slack thread. Verify the exact draft, audience and decision again before claiming. Scaffold and 187 tests passed, including immediate approval, deletion and audience changes. Linux UID test skipped on macOS. After CI and deployment confirm the inline notice and restore the timer. No administrator decision was made on their behalf.

CMO weekly CI · December 21, 2026 (PST) · Codex. The synthetic partnership cancellation fixture on f4ea217 lacked a second pending draft status. Added stage diagnostics without draft or approval data and retained the assertion. Scaffold and 85 related local tests passed after merging main. Native verification remains with CI.

CMO weekly delivery · December 21, 2026 (PST) · Codex. A reserved address caused a provider rejection before the original completion notice. Reconciled receipts and verified the existing approval, audience and content before continuing only untouched eligible addresses. Reported the outcome in the original thread. Filter reserved domains and queue Slack completion or interruption counts without retrying email. Scaffold and 192 tests passed. Linux UID test skipped on macOS. CI and deployment pending.

R28 · December 20, 2026 (PST). Codex limited discovery to indexed replies, with per-run evidence and a manual Slack handoff. Fixed a repeated skill reference. Ten CLI fixtures initially failed on spaces in the interpreter path. Running the same Node 24.16.0 binary from a space-free path yielded 116 passes and one Linux-only skip. Scaffold passed. After native CI and deployment, back up private settings and prompts, replace the old discovery news instructions, update the existing job, enable only reply discovery and verify the schedule. Keep publishing off.

R28 · December 20, 2026 (PST) · Codex. Slack updates use conversational prose. Review cards separate the copy, a future Los Angeles posting suggestion, a member-facing reason and the manual posting request. No recommendation comes from delivery time or internal notes. After resolving the isolated plugin dependency, native CI failed on an obsolete pause phrase in the simulated model. Reproduced locally and verified the actual confirmation, with native checks for the original thread, persistent pause and blocked follow-up. Merged indexed reply discovery, preserving the owner mention, original link and single delivery without inventing a posting time. Trimmed oversized workspace instructions. Scaffold and 154 local tests passed. One Linux UID test skipped on macOS. Pending native CI and deployment, then refresh private CMO instructions and existing job prompts without changing job enablement or publication permissions.

## Discord ingress · December 20, 2026 (PST) · Codex

SA-OBS · December 21, 2026 (PST) · Codex. Added eight copyable Axiom queries for production gateway traces and linked them from both observability guides. Verified the APL tokens against the recovered query set, both links and the scaffold. No live Axiom queries were run for this documentation change.

The native mention gate admitted a broadcast outside the community model allowlist. Refuse
guild-wide everyone broadcasts before durable intake and keep Discord route blocks internal.
Scaffold and four synthetic cases passed. Local router suites could not load the unbuilt SDK.
Pending native CI, merge and OCI hook and health checks. No community test sends. Revert the
change to restore previous handling without changing billing or channel scope.

The first native budget probe timed out waiting for a quota reply. Preserve the retry notice and assert its exact text alongside zero provider calls. Local rerun passed 21 tests. Native rerun pending.

SA-M2 · December 19, 2026 (PST) · Codex. Scoped follow-ups use an active goal index and per-flow status. Synthetic 100-turn restart and authority checks passed across three backends. 308 passed, 26 skipped in the local selection after excluding unavailable native SDK cases and resolving twitter-text. Pending CI, deployment and live Slack context measurement.

## R28 · December 19, 2026 (PST) · Direct manual cards

Codex separated Slack card eligibility from publication approval. Only new passing editions enter the marketing handoff. The originals job runs Tuesday, Thursday and Saturday at 10:15 Los Angeles time with no separate cron announcement. Private state and job settings backed up. Scaffold and 131 tests passed, one Linux-only skip. After CI and rollout sync the private editorial skill and prompts, enable originals, leave discovery and publishing disabled and verify the next run.

## R28 · December 18, 2026 (PST) · Pause reply research

Codex backed up OCI settings, schedules and workspace, disabled discovery and synced the static priority entry and pause guidance. One SSH connection timed out before the sync and the next succeeded. Scaffold passed, 117 local tests passed and one Linux permissions test was skipped. Verify the disabled job and default-off guard after deployment. Keep research off until explicit owner authorization.

Tool Bridge · December 19, 2026 (PST) · Codex. Optional scoped HTTPS reads, disabled by default. Eight checks, scaffold and local MCP fixture passed. Native CI, rollout and live service configuration pending.

## R28 · December 18, 2026 (PST) · Mobile Slack handoff

Codex split owner actions from completed work and kept draft variants, notes and credits available in a selected detail view. One approved card keeps the copy separate and asks for a URL after manual posting. Local scaffold passed, 115 tests passed, one Linux-only skip. After CI, verify the updater, back up and sync private CMO instructions and three Slack job prompts. Keep publishing disabled.

## R28 · December 17, 2026 (PST) · Isolated CMO reviewer

Codex found the gateway copy could not resolve the external reviewer instructions. The 20:01 PST run timed out with two unapproved drafts. Preserve both and the older pending receipt. Package the instructions with the plugin, bound research, keep art recommendations separate and enforce one draft per discovery run. Scaffold and 109 tests passed, one Linux-only skip. After CI and deployment, update the discovery job from its declaration and verify the approved text in Slack.
R28 · December 17, 2026 (PST) · Codex corrected the native Slack fixture after CI rejected the new source link. Single and batch rendering checks, all eight member-result tests and the scaffold passed. Await native CI before rollout.

## R28 · December 17, 2026 (PST) · Manual post receipts

Codex added opt-in delivery and owner reporting to the editorial ledger. The skill index check exposed a misplaced safety reference, now fixed. Scaffold passed. After review, Slack queue summaries and delegated results retain owner attribution. The first regression fixture omitted empty queue sections and was corrected. CMO and dashboard tests passed 111 with one Linux-only skip. Backed up OCI settings, jobs, workspace and queue, preserving the pending receipt. Next run CI, deploy, sync the managed files and verify a real handoff. Disable manualPostChannelId to roll back delivery. Keep X access disabled.

## R28 · December 17, 2026 (PST) · Web research and owner publishing

Codex retired automated X access and switched scheduled CMO work to a designated Slack channel. Backed up private guidance and jobs, confirmed the disabled CLI and timer, guarded the old service and resumed editorial work only. Verified that the plan arrived after a deployment restart interrupted the first attempt. Initial tests exposed stale receipt text and duplicate citations, now fixed. Scaffold passed, 107 tests passed, one Linux-only skip. Pending CI, code rollout and a reviewed copy handoff. Keep the historical pending receipt for owner reconciliation. Roll back by disabling delivery and restoring editorial settings without reactivating X access.

## R28 · December 17, 2026 (PST) · LA events and partner research

Codex moved the first event to an LA social and added recurring prospect research to the growth skill. The agent index has one pointer. The scaffold and 46 focused tests passed. A research return failed without an editorial action and exceeded the summary limit. Independent review remained unconfirmed. Live model retries stopped on a usage alert. After CI, sync only the changed guidance with a backup and preserve concurrent account controls.

## SA-OBS-02 · December 17, 2026 (PST) · Cron alert links open the failed job

Claude Code. Cron failure alerts linked to the automation list, which opens on the main agent, so a CMO Nori job could not be found without switching agents. Clicking the independent monitor's button also started a Nori turn: OpenClaw enqueues any Slack button click as an interaction unless its action ID is `openclaw:reply_link[:*]`. That turn had no owner message behind it, so the native automations tool stayed caller-scoped and listed no jobs, and the host guard blocked shell reads of runtime state as intended. Native alerts now link to `automations?job=<id>` from a read-only, unambiguous name lookup in the native store (a native `Inspect:` link for this dashboard wins); unresolved names keep the list link with a hint. Monitor cards link to the job and exact run and use a native link action ID. 22 focused tests passed. Pending: live click check after deployment.

## R28 · December 17, 2026 (PST) · Supervised profile publication

Codex added a dedicated editor command that checks the approved editions and banner, publishes through the existing coordinator and records observed profile and pin data. Scaffold and 98 CMO tests passed. One Linux root permissions test skipped on macOS. After hosted checks, deploy the editor bundle and verify the authorized profile in Chrome with background publishing off.

## R28 · December 16, 2026 (PST) · Short account safety instructions

Codex verified the initial deployment, private skill discovery and gateway reload. This follow-up keeps one sentence per agent index and moves the details into cmo-account-safety. Scaffold, skill validation and 106 tests passed. One Linux root fixture was skipped. After CI and deployment, back up and sync the private CMO index and both skills, then check discovery without contacting X.

## R28 · December 16, 2026 (PST) · Account safety

Codex added cmo-account-safety to the agent configuration and workspace instructions. The skill validator, scaffold and 106 local tests passed. One Linux root fixture was skipped. Use pinned pnpm 12.15.0 and a Python environment with PyYAML. Native discovery awaits CI. After deployment, back up private settings and workspace, merge the CMO instructions and editorial skill, install the new skill and add it to the existing agent skill list. Check a fresh session. Keep the timer disabled pending operator clearance. The skill cannot enforce limits on independent CLI calls.

## R28 · December 15, 2026 (PST) · Mixed campaign drafts

Codex unified batch counting and result selection and required dated options in the private event plan. Two new regressions failed before the fix. Scaffold and 98 focused tests passed, with one Linux root test skipped. Pending CI, check active runs before cutover, back up and sync both private skills, then verify one Slack retest and the usage alarm.

## SA-OBS-02 · December 15, 2026 (PST) · Development inspection

Codex backed up and validated the private guard config. The gateway accepted the reload at 15:23 PST and returned ready. Scaffold and 152 focused tests passed. The separate Slack trust suite needs the native OpenClaw package absent from this worktree. Verify CI, deployment and a private member request for the live job, source configuration and run history. Restore the root-only dev-cron config backup to reverse the guard change.

## R28 · December 14, 2026 (PST) · Event planning

CI failed at the first session RPC after the liveness check. The native probe now waits for gateway readiness. Synthetic startup and exit cases and 35 focused tests passed. Native verification remains in CI.

Codex updated the delegation and growth skills after the first live reply omitted the plan. Scaffold passed. After installing offline dependencies and running Node from a path without spaces for the editor fixtures, 96 tests passed and one was skipped. Verify hosted checks, back up and sync the private growth skill, then check one Slack run for the plan and five drafts.

## R28 · December 14, 2026 (PST) · Independent X editing and automatic publication

Codex implemented independent bilingual rewriting and a second fact check in fresh model contexts. The reviewer has no writer session or tools. Only the host can save the reviewed edition. It approves replies and requires owner approval of final originals. The dedicated twitter-cli service collects leads and publishes with a durable intent, receipt verification, pacing and pause controls. Local scaffold passed. CMO and dashboard tests passed 97 with one Linux UID skip. The OCI synthetic Qwen checks passed in both languages after testing rejection of unsupported copy. Google returned a billing limit and the pinned CLI reported not_authenticated. Token alarm OK. Hosted checks, deployment, restored identity, owner clearance of the exact first send and a verified URL remain pending.

## December 14, 2026 (PST) · CMO growth plan and AI review for trend replies

Claude Opus 5.5, for the supervisor thread. The owner approved an X growth plan for Rein and decided: trend replies may be approved by AI review; no human amplifier accounts yet, partners may mention the account; CMO plans the first online event; donation channels stay closed and gift inquiries go to the Foundation's contact; no ads. This change adds the `cmo-growth-plan` skill (member funnel and endpoints, five engines, reply program, partner mentions, event plan template, giving, weekly review, red lines) and the host-side reply review: after CMO saves or revises a `trend_reply`, local rules and an independent Gemini 3.8 Flash call review it, and a pass approves that edition as `ai-review:gemini-3.8-flash`. The subsequent R28 publication change supersedes the original delivery procedure. It also stops CMO reusing the X playbook's example hooks and steers self-chosen topics to today's news or a Nori receipt. Local checks: the CMO reply-review, images, store, member-results, runtime and workspace tests passed.
## R28 · December 14, 2026 (PST) · Local Codex art

Codex added optional workstation generation and independent review over SSH. The host received the reviewed synthetic PNG. Local scaffold and 88 CMO tests passed, with one Linux-only skip. Await hosted checks and deployment. After the active-run gate, back up the private profile, switch only CMO writing to the existing general route and artwork to the private socket, and sync trend and visual skills. The owner authorized one more Slack test. No quota change or publication.

## R28 · December 14, 2026 (PST) · Keep CMO replies scoped to the assignment

Codex verified #436 at a09e57e, backed up the private workspace and configuration and confirmed reload at 20:18 PST. A read-only Chrome preflight timed out. Slack acceptance used the authenticated owner connection once. The upstream monthly spending cap blocked writing. The token alarm was clear. A regression test exposed unrelated queue results replacing the failure. Local CMO tests passed after the fix with the Linux permission test skipped. Hosted checks and live acceptance of the fix remain pending. Do not replay the original message.

## NORI-AI-NEWS · December 14, 2026 (PST) · Discussion-led daily feature

Codex replaced safety keyword selection with the editor’s ranked lead and added a required bilingual long-form option. Scaffold checks and 62 Linux tests passed. Both Slack dry runs passed after isolating the renderer memory cap. After CI and deployment, back up the dedicated news runtime, install both skills and the daily prompt, enable requireFeature and verify the existing daily job and delivery check. First live post pending.

## December 14, 2026 (PST) · NORI-AI-NEWS offline posters

Codex replaced daily Chromium screenshots with one time-limited Pillow worker and added channel attachment checks to PR #431. Scaffold and 59 news tests passed. After the reported Mac freeze, rendering tests ran on Linux. No live send. Following hosted checks, activation requires updating the separate daily runtime and verifying the first scheduled readback. [Evidence](acceptance-evidence.md#nori-ai-news--offline-posters--december-14-2026-pst)

## December 13, 2026 (PST) · Bilingual daily news posters

Codex refreshed both NORI-AI-NEWS sample posters after integrating main into PR #431. Local verification passed all 54 news tests, including the browser render, and all 10 CI scope tests. [Samples and source](acceptance-evidence.md#nori-ai-news--daily-posters--december-13-2026-pst)

## R28 · December 13, 2026 (PST) · CMO images

Codex added private Gemini review on save, versioned bytes and native Slack media. Isolated generation and review passed. Local CMO tests passed with the Linux permission test skipped. Hosted checks and live image delivery remain pending. Check active runs, back up the private profile, apply the optional image settings and sync the two CMO skills. Verify a fresh member thread. No X send.

December 14, 2026 (PST). Codex reproduced and fixed missing foreground image receipts. On 2f01f03 the Magpie process cleanup test failed in CI, then passed locally and on a hosted rerun. Both required checks passed before the documentation conflict with #431. The merged branch still needs its own checks and live acceptance.

## R28 · December 13, 2026 (PST) · CMO search and draft delivery

Codex fixed sandbox provider selection for Querit hosts, removed the single-draft save and result filters, and separated post copy, bios and editorial fields. For PR #435 Codex also fixed assignment-wide counts and duplicate checks across supplements, added Article and thread saves, and verified that neither format can use single-post publication. The initial dependency install flagged a core-js build script. Explicitly disabling that script allowed a frozen install. Scaffold and focused CMO tests passed locally, with the Linux-only permission test skipped. Native integration stays in CI. After merge and automatic deployment, check for active runs, back up the private configuration and workspace, then update only the CMO entry and changed workspace templates. Verify reload and a fresh session. No Slack or X send.

## SA2 · December 13, 2026 (PST) · Development artifact handoff

Codex added per-attempt output directories, Slack file receipts, announcement suppression and PR evidence checks. The local checkout lacked built SDK assets. Reran with the existing 2026.11.13 SDK build and Node 24.16.0. Focused tests and scaffold checks passed. Hosted checks and an authorized live two-file rehearsal remain pending. No manual deployment or Slack send.

Definite refusals and failures before transmission allow a retry. Ambiguous outcomes remain lookup-only.

## December 13, 2026 (PST) · CMO Nori rewritten as a growth marketer

Claude Opus 5.5, for the supervisor thread. The owner judged the first CMO workspace unusable: it hedged, called Nori's site scenarios "illustrative", framed Rein as "people accountable" and asked for restraint where a marketer needs conviction. Production also showed why CMO drafts were thin: the CMO workspace still had OpenClaw's template SOUL.md, and its tool policy (`rein_cmo_editorial` only) means it cannot open its skill files or search the web. PR #433 added the read and web tools; image generation is still to come.

This change rewrites AGENTS.md and SOUL.md and replaces the skills with seven: `cmo-editorial`, `cmo-positioning`, `cmo-brand-voice`, `cmo-x-playbook`, `cmo-trend-jacking`, `cmo-visuals` and `cmo-humanizer`. `cmo-x-formats` and `cmo-prepublish-checklist` are retired. The X ranking mechanics, hook and format patterns, image workflow and AI-tell lists adapt coreyhaines31/marketingskills (commit `64d38bd`) and blader/humanizer v5.0.0 (commit `a7d8ee0`), both MIT; `workspace/skills/THIRD-PARTY-NOTICES.md` carries their licenses. Owner decisions recorded in the skills: Rein uses AI agents to make AI agents safe at runtime (transparency, stability, controllability, capability); Nori is Rein's open-source operations super agent across every nonprofit function; Rein is a US-registered nonprofit and actively seeks partners and funders, who may be named; English by default with Chinese posts allowed; emoji and hashtags encouraged; no X Premium, so 280-character posts, unnumbered threads and Articles; the Foundation account is the only account; images may use the Nori avatar and Rein mark and are attached when they help.

nori.rein-protocol.org is the public product website (served by Vercel). The admin dashboard is https://nori-admin.rein-protocol.org/. README, README-zh, the repository development reference and both dashboard guides now say so. The repository AGENTS.md now says development and fix PRs merge automatically once required checks pass, without waiting for owner approval.

## December 13, 2026 (PST) · R28 · CMO skill reads and web research

Codex implemented workspace-only reads, web research and recursive skill seeding. The pinned gateway rejected adding core tools through the plugin's launch grant, so only the editorial tool uses that grant. The agent and sandbox policies supply the native tools. Planning gets web access and offline checks retain their narrower scope. Image generation stays disabled pending private, versioned review.

Local CMO tests passed 72 with one Linux root-only test skipped. The scaffold check and native CMO verifier passed using an isolated npm runtime matching the pinned commit. Production inspection was read-only. The updater preserves the private profile. Apply the [upgrade procedure](../reference/cmo-nori-runtime.md) under operator authorization and verify a fresh SSH session before live acceptance.

## December 13, 2026 (PST) · CMO writes for X only, in the Foundation's voice

Claude Opus 5.5, for the supervisor thread. X is the Foundation's only social platform, so every CMO draft is now an X draft. The platform-confirmation gate is gone: no draft reaches `platform_confirmation_required`, Main no longer asks the owner which platform a draft is for, and the `prepare_platform_confirmation` and `confirm_platform` actions are retired. A request for another platform uses the new `unsupported_platform` deliverable, which replies that only X is supported for now and starts no CMO run. The owner still approves every edition before publication, and an edit still clears that approval. Drafts that were waiting for a platform choice publish once approved, with no migration required. For the audit trail the supervisor can run `scripts/cmo-mark-drafts-x.mjs` once after deployment. It previews by default, writes one `x_only_platform` audit row per edition with `--apply`, and does nothing on a second run. It has not been run in production.

The Slack queue reply repeated a draft's source URL when the body already ended with it (for example `Fix: <…/pull/409>`). The reply now skips the URL when the body already contains it, in `<url>`, `<url|label>` or bare form.

CMO Nori's workspace now has a lean AGENTS.md, a CMO-specific SOUL.md and four new skills: `cmo-brand-voice`, `cmo-positioning`, `cmo-x-formats` and `cmo-prepublish-checklist`. They draw on rein-protocol.org, nori.rein-protocol.org, the organization's public GitHub repositories and the in-repo requirements, and each skill cites its sources. The @reinfoundation timeline was not readable without login. The configuration seeds SOUL.md and every CMO skill, and lists the five skills for the agent. Existing workspace files are kept, so the upgrade notes in [CMO runtime](../reference/cmo-nori-runtime.md) apply.

Local checks: the CMO, workspace-index and migration tests passed 74 of 74. `node scripts/check.mjs` passed. The full suite ran without OpenClaw installed in this worktree, so 101 tests in files that import `openclaw` could not load. Every other test passed. The native CMO verifier (`scripts/verify-cmo-native.mjs`) was updated for the X-only scenarios and runs in CI. No Slack message, X post, deployment or production write was made.

## December 12, 2026 (PST) · Development Codex failures and the environment behind them

Claude Opus 5.5, for the supervisor thread. At 18:17 PST a member retried the Sam Liu profile task in #nori-development. Development Codex (flow `66d92f39`, run `5077379c`) stopped before editing anything. `gh` had no credential: the dedicated account receives only bound `NORI_*` values, and `NORI_LINEAR_TOKEN` is the only one configured. DNS failed because codex-acp 1.12.0 starts every session in its `agent` mode, a workspace-write sandbox with network off. This holds whatever `config.toml` says, and every development rollout since November 21 shows `network_access:false`. `$HOME` is root-owned, and the prompt sent Codex to `$HOME/dev-checkouts` instead of its writable workspace. The native run still ended "succeeded". In the settled-run wake, Main then made 21 model calls and ran 12 exec and 3 process calls. It redid the change in its own checkout, pushed it and opened PR #62, then reviewed the flow `complete`. The continuation transport did post the PR link in the thread at 18:22:33 PST (Slack receipt `1797128553.299359`). Main's `NO_REPLY` came after that report, as the prompt directs.

Changes. `rein_continuation status` reports a `failureAnalysis` (`environment` or `task`). Review refuses `complete` and `continue` for an environment-blocked attempt. Wake turns in development threads get their own host tool cap, `developmentTurns.wakeHostToolCalls`, default 2. A development thread run that pushes, opens a PR or deploys and then ends silent, with no continuation report, gets a fixed notice in its thread. The prompt sends the dedicated Codex to `<cwd>/dev-checkouts` over HTTPS. The launcher sets `INITIAL_AGENT_MODE=agent-full-access` and uses a private HOME when one exists. Continuation results stop repeating full assignments: the five results in the retry thread fall from 35,953 to 18,812 characters.

By owner decision later the same evening, development agents run with full access. The gated #nori-development entry is the boundary, not the Codex sandbox. Codex runs with `danger-full-access` and approvals `never`, both per session (launcher) and in `config.toml`. HOME is the worker-owned `/var/lib/nori-codex-development/home`, and checkouts go to `$HOME/dev-checkouts`. A later owner decision gives the worker passwordless root through a validated sudoers drop-in (Docker, test environments); the gated entry stays the boundary. The owner authorized the host change; the supervisor applies it after review with `deploy/acp/apply-development-codex-full-access --apply`. The script first checks for active runs, then backs up, writes a rollback script and verifies the result as the worker. By the owner's final decision on GitHub access, the worker shares the gateway user's existing gh login (`tempest2023`). The apply script copies it into the worker HOME with `git_protocol https`, runs `gh auth setup-git`, and verifies with `gh auth status`, `gh api user` and `git ls-remote`. `--sync-gh` refreshes the copy. No new token is needed. Live acceptance needs one development Codex run that clones, pushes and opens a PR after the apply.

## December 12, 2026 (PST) · Bilingual daily news posters

Codex · NORI-AI-NEWS. The daily publisher can select a safety-related item from its published text and render it with ClawHub xiaohongshu-note 1.0.0. A separate image ledger records the two native uploads. The example config leaves the feature disabled. Development checks passed for 54 news tests and 10 CI-scope tests. Production activation awaits authorization. [Samples and checks](acceptance-evidence.md#nori-ai-news--daily-posters--december-12-2026-pst)

## December 12, 2026 (PST) · Daily receipt and custom agent directories

Codex · SA-OBS-02. The main receipt now accepts a registered external database pinned by profile, agent ID and canonical path. Both CMO registrations remain in the scan. Local checks passed 43 tests and skipped two native integrations. A preflight after refreshing the isolated export covered all four sources with zero identity conflicts. Deployment and a scheduler retry with delivery confirmation remain pending.

## December 12, 2026 (PST) · CMO reply and accounting fixes

Owner: Codex. The previous Slack acceptance found four differences between the member's request, the queue and the reply. Main shortened the verified result and omitted credits. Slack appended its connector credit on the same line as the explicit X request, leaving the stored platform unconfirmed. The first worker finished after the foreground correction window. The dashboard counted one aggregate usage event for nine calls.

The final Slack reply now carries the saved copy and credits from the editorial queue. The intent parser recognizes the observed Slack footer. A missing draft receives one correction while the original invocation is current or an explicit failure in the original thread. Native call IDs count requests per route. Historical token totals stay available, with historical runs lacking per-call evidence shown separately.

English and Chinese member replies use the request language for queue status, attribution labels and retry guidance. The original draft text is preserved. The return record keeps the language for recovery after restart.

Local checks passed on the pinned gateway with synthetic accounts. The full suite passed 2,381 tests and skipped 33. Production acceptance requires a separately authorized write and queue query after rollout. Verify the shared history limit of five and compare each request with the router ledger.

## December 12, 2026 (PST) · Shared Slack history set to five

At 02:38 PST the gateway accepted the owner-approved change from the 50-message default to `channels.slack.historyLimit: 5`. This supersedes the December 1 #371 decision. It applies to #nori-development, the other 17 configured rooms and rooms reached through the shared account's wildcard. Initial context on entry to an existing thread is now capped at 5 (previously 20). Comparing the verified private backup with the live config showed this single change. The Slack socket reported ready. The protected backup directory contains the previous config and an executable rollback script that unsets this field.

The one authorized writing retry started before this change. It saved exactly one new edition and delivered its body in the original thread after a 91.6-second Gemini run. Requester and co-author were stored and the runtime recorded Gemini, but the reply omitted these credits. The draft still required platform confirmation despite the member explicitly asking for a tweet. Main's four prompt counts with the 50-message setting were 32,933 / 34,230 / 34,952 / 43,352 (147,117 tokens including output); Gemini consumed 72,975 tokens. The final burn check returned OK (220,092 tokens). A comparable writing run under the five-message setting has not been measured.

## December 12, 2026 (PST) · CMO production acceptance

OCI deployed #421–#423 at `0baaab3`. Preflight found no active human runs. Main retained its auto route. The CMO used a dedicated marketing credential. Its private workspace instructions were synced. The shared default Slack account retained the 50-message limit. The previous estimate for room context was approximately 5.8k prompt tokens per call, including its wrapper. Billing does not provide a separate history count.

Two real requests were posted in order. Slack received the writing message before the new socket connected and processed it after the query. The queue query reported two existing drafts with one tool call and no mutations. Its reply omitted credits. The writing request launched one Gemini 3.8 Flash worker, which inspected the queue and draft histories, searched tools, and ended after 95.8 seconds without saving copy. The original thread received a final failure report. No publication occurred. Neither reply mentioned source approval.

Main used four writing calls (33,300 / 34,641 / 35,165 / 43,418 prompt tokens; 147,734 total tokens) and two query calls (33,133 / 33,915; 67,759 total). Magpie billed nine marketing calls totaling 82,036 tokens. The editorial route counter recorded one output for those nine calls. The final 15-minute check returned OK at 297,529 tokens over 15 calls. The run met both call budgets; draft creation, reply credits and accurate per-route call counts remain open.

## December 11, 2026 (PST) · Bailian restored on every chat route

Owner Claude Opus 5.5, with the owner's approval. The #280 Gemini stopgap ended after the Bailian Token Plan reset at 08:00 PST. At 11:03 a direct Magpie request to `bailian-token-plan/deepseek-v4.1-flash` returned 200; no channel received it.

All changes went through the Router Console API under the updater lock, each with a dated backup, and hot-reloaded without a restart (`NRestarts=0`). Stage 1 at 11:03 moved `general` from Gemini 3.8 Flash `medium` to Bailian `high`. The Console rejected `medium` for this model, and the rejected save left nothing behind. Stage 2 at 11:04 moved `research` and `quick` to Bailian and set the community scope's `allowPaidUsage` back to `false`. The owner moved `quick` back from Gemini as well. `code` and `fallbackRoutes: []` did not change. Backups: `bailian-revert-281-stage1-20261211T190352Z` and `bailian-revert-281-stage2-20261211T190454Z` under `/var/lib/nori-updater/config-backups/`.

Stage 2 waited for Slack. A `[验收测试 #281]` mention from `rein-test-lead` in `#rein-agent-test` at 11:04:07 got a reply at 11:04:42. Magpie recorded the turn on `deepseek-v4.1-flash` `high`, status 200. The token check returned OK and the wake check HEALTHY. A read-only scan found no session, cron job or agent pinned to Gemini. Lark, Discord and iMessage share `general` and were not messaged.

Bailian is the standing route. When its quota runs out, Nori returns the quota error; by the owner's decision nothing switches to Gemini automatically. The CMO `marketing` route added later that day stays on Gemini 3.8 Flash, also by the owner's choice. [Route layout](../reference/unified-subscription-access.md#live-oci-route-layout-and-model-refresh)

## December 11, 2026 (PST) · CMO release and follow-up

PR #420 reached OCI main at `210b01e` after all seven checks passed. The pre-deploy check found no active human requests. The deployed revision and two CMO workspace instructions were verified. The post-deploy 15-minute burn window showed zero calls and zero tokens, status OK. No live Slack acceptance messages were sent.

The follow-up branch changes overdue return investigation, one bounded editorial supplement, runtime attribution and a dedicated Magpie marketing route. Its acceptance uses local SQLite fixtures and a pinned OpenClaw gateway with a scripted model. Live Slack delivery, Gemini quality and Magpie billing on the new route await a separate rollout.

## December 11, 2026 (PST) · Main token cost of simple development-channel requests

Owner Claude Opus 5.5. Read-only evidence from OCI: Magpie `usage.jsonl`, and the main agent's session transcripts and `systemPromptReport` snapshots for the 18:20 and 21:30 rounds.

- **Per call.** A Main call starts at about 35.4k prompt tokens: tool schemas about 7.7k, workspace files about 6.7k (`AGENTS.md` about 4.4k), deferred tool catalog about 4.0k (82 tools), skills list about 3.8k, other OpenClaw prompt about 3.9k, Slack channel prompt about 1.4k, runtime context about 5.8k (50 messages of channel history), current prompt with the task-loop prepend about 2.0k. Tool results then add 0.5–1k per call.
- **Call count.** OpenClaw's plan-completion check re-prompts every tool-using answer. Main then restarted work: 4 and 13 extra calls in round 1, 6 and 3 in round 2. In round 1 the follow-up to "which drafts await me?" created and corrected a draft. Fact finding used up to 14 host commands and searches, including two host-guard refusals of `grep -r` on the deployed checkout. Deferred CMO tools cost `tool_search`/`tool_describe` round trips, and supervision status took three to four section reads.
- **Cache.** Cache reads grow monotonically inside a run, and 27,392 prefix tokens were reused across threads, so no per-turn content breaks the cache. Magpie records cached input separately; the Token Plan's credit rate for cached input is not published.
- **Change.** `rein-acp` `developmentTurns` (default `completionCheck: answered`, `hostToolCalls: 6`) accepts an answer from a development-channel human turn instead of the follow-up; a reply that promises more work, a saved progress plan or an earlier check keeps native behavior. More than six host tool calls in one request are refused with a routing message. The development prepend names a one-call fact lookup and a single CMO delegation. The default `rein_cmo_supervise` status reports draft counts by state, account binding and authorized sources in one call. Both CMO tool descriptions start with the exact call.
- **Checks.** `node --test tests/development-turns.test.mjs` (6 pass), related CMO, status and host-guard tests (160 pass), `node scripts/check.mjs` passed. The full `node --test tests/*.test.mjs` run without the OpenClaw submodule had 97 failures: the same set as unchanged `HEAD`, except one timing test that passed alone. Native OpenClaw checks run in CI.
- **Remaining.** Live acceptance after deployment, scheduled by the coordinator: query ≤ 3 Main calls, writing ≤ 5. The per-call prefix needs separate changes: development-channel `historyLimit`, the `AGENTS.md` split and a narrower tool catalog for Main.

## December 11, 2026 (PST) · Runtime AGENTS.md becomes a skill index

`workspace/AGENTS.md` drops from 19,691 to 6,585 characters. It keeps the rules every conversation needs: authority and identity, the impersonation refusal, honesty about outcomes, information boundaries, reply language and the managed Trusted Slack development section. Scenario rules moved verbatim into eight new skills (`rein-discord-participation`, `rein-member-identity`, `rein-governance-proposals`, `rein-governance-voting`, `rein-funds`, `nori-activity-operations`, `rein-member-memory`, `nori-cmo-delegation`) and three existing ones (`nori-browser`, `nori-job-matching`, `nori-rsi`). `tests/workspace-agents-index.test.mjs` checks the 8,000-character budget, the index entries and each migrated rule. Per-turn injected text (AGENTS.md plus the workspace skill catalog) falls from about 26,900 to 17,100 characters, roughly 6,700 to 4,300 tokens at four characters per token. Local `check.mjs` passed. The full local test run fails in the same files as the unchanged base, all because local dependencies are missing; native skill discovery runs in CI. Not deployed: the live gateway keeps the previous file until the supervising thread schedules a deployment.

## R28 · 2026-12-11 PST

The local gateway fixture replays an addressed Slack writing brief with connector attribution, saves one reader-facing iMessage draft, and returns its copy. The model is scripted. This change also puts draft topics before blockers and limits diagnostics in the delegating turn while the child is pending. Production acceptance is outstanding.

## December 11, 2026 (PST) · R28 publication authorization

CMO can save copy when a member leaves the destination open. The queue records whether the original member request specified X. An ambiguous or pre-upgrade draft needs a configured owner’s agreement to publish that edition on X. The attended terminal checks the decision when preparing to send. A correction requires fresh agreement. The previous acceptance draft and its two editions remain in the production queue.

## December 11, 2026 (PST) · CMO production acceptance and usage review

Both replies reached their Slack threads. The X writing request started one Gemini worker and saved no draft. The subsequent queue inspection created one acceptance-test draft at 18:26:11 and corrected its repository URL at 18:26:41. This unpublished test draft remains in the queue with two editions.

From 18:20 to 18:27, 56 model response IDs matched the billing log to the two Main runs and their two CMO workers. Writing consumed 1,292,033 tokens in 29 Main calls and 4,235 in one Gemini call. Inspection consumed 692,678 in 17 Main calls and 48,193 in nine Gemini calls. The 2,037,139 total included 1,920,227 cached input tokens, 96,604 uncached input and 20,308 output. Main repeatedly inspected the host and redispatched tools. Neither Main transcript contained a return-event marker or an additional wake.

The follow-up requires a new release decision. Once token burn returns to normal and the owner approves, send the same two Slack requests in order. Compare saved drafts and model calls per originating thread: the first must save one X draft, and the second must return it without starting a worker or changing an edition. Check exact Slack replies for tracking details and measure token burn again.

## 2026-12-11 (PST) · R28

Main delegates social writing, campaigns and performance reviews to CMO. Queue, progress and correction requests use supervision. The main bootstrap has 19,592 characters against a limit of 20,000. Existing Slack channel prompts migrate in place. OpenClaw 2026.11.13 with synthetic Slack and model inputs returned a single saved draft in the initiating thread and read the queue without starting a second worker. Live Slack and Gemini require separate acceptance.

With a shortened wait in a temporary test copy, the same native gateway returned the draft to the originating simulated Slack thread after timeout. The dashboard distinguishes handoff to Main, host delivery, a Slack receipt and an unconfirmed send.

Known risk. A reworded retry in the same Main run reuses the assignment. If Slack redelivers the same message in a new Main run, OpenClaw 2026.11.13 may lack the identifiers needed to match it to the original assignment. That redelivery can create a second draft. Check the originating thread and editorial queue before retrying an ambiguous request.

## December 11, 2026 (PST) · R28 offline X status

Owner Codex. The account status, editor and supervisor tool results, discovery instructions and dashboard now distinguish a configured account from a live login check. Upgrade steps cover existing workspace instructions and installed cron jobs. Production verification is pending.

## December 11, 2026 (PST) · R28 CMO Nori

Owner Codex. Five design reviews covered account scope, delegation, operator supervision, publication recovery and the editorial desktop. The chosen production layout keeps the browser, foreground twitter-cli and authoritative SQLite queue on OCI. The authenticated admin dashboard reads operational reports.

Local tests exercised the plugin against SQLite, the foreground terminal in a pseudoterminal, concurrency, restart recovery and dashboard authentication. OCI desktop provisioning installed Chrome, a dedicated editor login and pinned twitter-cli 0.9.0. The remote desktop uses an SSH tunnel. The operator logged in. Foreground twitter-cli verified @reinfoundation, read an existing post and bound the queue to the verified numeric account. The production Nori app joined the new private marketing channel. Runtime activation, channel authority and a newly published Foundation post still need acceptance. [Acceptance record](acceptance-evidence.md#r28--cmo-nori--december-11-2026-pst)

The pinned gateway validator on OCI accepted a candidate built from the actual two Slack channels and the SSH sandbox. A dedicated member tool successfully started CMO in a local native run. Pausing now stops new runs and draft writes atomically while allowing supervisor corrections and in-flight accounting.

PR #415 was squash-merged as `eb2dd7050c5d` and deployed on OCI on December 11, 2026 (PST). The gateway became ready at 11:34 PST and reconnected to Slack. Both private channels are configured for current-member delegation and supervision. At 11:37 PST the native measurement job completed in 14,795 ms. SQLite recorded 29,741 input tokens, including 22,528 cached, and 1,530 output tokens. The production dashboard renderer showed the recorded usage. Discovery, planning, measurement and weekly review are enabled with channel delivery disabled. The publication window remains disabled pending the first approved original. Acceptance still needs a real member action in each channel, an authenticated dashboard visit and readback of a new Foundation post.

## December 8, 2026 (PST) · Querit becomes the default web search provider

Owner Claude Opus 5.5 · PR #410. Owner request: configure the Querit Search API key on OCI, add Querit as the default search method and test it in Slack. See [Querit web search](../reference/querit-web-search.md).
- **Change:** `plugins/rein-querit-search` registers the native `web_search` provider `querit` through the public SDK. It has no hooks or tools of its own.
- **Checks:**
  - `node --test tests/querit-search.test.mjs` (12 pass), `tests/ci-scope.test.mjs` (10 pass), `node scripts/check.mjs`.
  - Live API: one call per filter type (freshness, site include, language and country, date range with site exclude) returned HTTP 200 with matching results.
  - Pinned OpenClaw 2026.11.13 on OCI, isolated config: `config validate` passed. `infer web providers` listed `querit` as available, configured and selected. `infer web search` returned wrapped results using the env-var key.
- **Live change, 19:13:25 PST:** planned restart under the updater lock. Before it, no active runs, token burn OK and wake check HEALTHY.
  - Backup at `/var/lib/nori-updater/config-backups/querit-20261209T031325Z`.
  - Plugin installed at `/opt/nori-querit-search/ddf503d6` (root, 0755/0644; `node_modules/openclaw` links to the checkout's `vendor/openclaw`). Merging does not update it.
  - Key at `runtime/openclaw/nori-querit.key` (ubuntu, 0600; `nori-dev` cannot read it), referenced through the `querit-key` file secret provider.
  - `tools.web.search.provider` changed from `firecrawl` to `querit`. The Firecrawl entry and key remain; the gateway reports its SecretRef as an inactive surface.
  - Gateway loaded the plugin (`loadFailedCount=0`) and Slack socket mode reconnected at 19:14:19 PST.
- **Slack acceptance, `#rein-agent-test`, 19:16:46 PST:** the test account asked for Querit's monthly free quota with a source and the provider used.
  - `main` called `web_search`, and the tool result came from `"provider":"querit"` (5 results, 1,649 ms).
  - The answer, 19:17:06: 1,000 requests per month, source querit.ai, provider `querit`. Slack logged `delivered reply` at 19:17:44.
  - Not yet confirmed: the text of the delivered message, because no thread read was available. After the answer, the native plan-completion check started a further round of `exec`/`read` calls (one credential read was blocked by the host guard) that ended in `NO_REPLY`.
- **After:** token burn OK, wake check HEALTHY, staging directory removed. `/tmp/probe-id` (ubuntu, 0664, Dec 7) is readable by `nori-dev`; it predates this change and was left in place.
- **Rollback:** stop, restore the backup's `openclaw.json`, start; or set `tools.web.search.provider` back to `firecrawl` as a planned restart.
- **Pending:**
  - Review and merge #410.
  - After merge, optionally move the load path to the checkout's `plugins/rein-querit-search`.
  - Confirm the delivered Slack text.

## December 8, 2026 (PST) · iMessage replies replaced by the completion-check status

Owner Claude Opus 5.5. At 17:55 PST the owner asked over iMessage for tonight's event details. Nori searched, wrote the full answer and finished the turn. OpenClaw's completion check then asked whether anything could still advance. The model answered with a status line ("活动信息和路线已经齐了…"), and only that status line reached iMessage. At 18:43 the owner asked again. That time the reply to the check was `NO_REPLY`, and the answer was delivered.
- **Cause:** the pinned OpenClaw follows every user turn that used tools with one `openclaw.plan-completion-check`. The reply to that check becomes the final reply. Slack's development channel covers this in its prompt and finalizes status answers itself (#408). Photon had no such coverage. Over the last 7 days on the gateway, read-only: `main` iMessage had 2 checks, 1 of them replaced the answer. `main` Slack had 13 checks: 10 led to more tool work and 3 replaced the answer. `nori-community` Discord had 1 check, answered silently. Because the check often leads to more work, it is kept.
- **Change:** `rein-reply-presentation` adds an opt-in `keepAnswerAfterCompletionCheck.channels` setting. When the model did no tool work after the check, a status-only reply is replaced by the earlier answer. A short addition or correction is appended to the earlier answer, and a full new answer is delivered unchanged (Codex review of #409). See [Reply formatting](../reference/reply-presentation.md#answers-replaced-by-the-completion-check).
- **Checks:** `node --test tests/completion-check-answer.test.mjs tests/reply-markdown.test.mjs tests/reply-presentation-config.test.mjs` (27 passed; 7 new, including a synthetic replay of the incident). Local checks installed only this plugin's dependencies and had no OpenClaw build, so native gateway checks are left to CI.
- **Deployment:** at 19:29 PST no runs were active and token use was normal, so #409 was merged as `0348cd4`. The updater deployed it at 19:33. At 19:35, in a planned restart under the updater lock, the plugin entry gained `"hooks": {"allowConversationAccess": true}` and `"config": {"keepAnswerAfterCompletionCheck": {"channels": ["photon"]}}`. Before the restart, OpenClaw validated the candidate config, and the plugin loaded with all three hooks. The gateway was ready at 19:36:20, Photon reconnected, and the token-burn and stale-wake checks were clean. The backup and `rollback.sh` are in `/var/lib/nori-updater/config-backups/reply-pres-409-20261209T033524Z/`.
- **Acceptance:** around 21:11 PST the owner asked a question on iMessage that needed a web search, and received the search results in full. The gateway logged `sent its answer from before the completion check` for that run at 21:11:37 PST, so the reply to the check was status-only and the earlier answer was delivered in its place. Token burn stayed OK afterwards. The Slack baseline message from the restart runbook was not sent; the owner's iMessage test served as acceptance.

## December 7, 2026 (PST) · Slack development-channel status replies

Owner Codex · #380, #394, #395. The patch covers standalone status questions, preserves the admitted turn's grounded answer and distinguishes Slack receipt file IDs from message timestamps. The existing profile migration now has a read-only registration check. `pnpm check` and focused synthetic tests passed. Local native checks lacked the pinned OpenClaw build and are assigned to CI. **PR #408 merged at 15:05 PST (`04a7403`) and deployed at 15:08:47 PST; live config written in a planned restart at 15:11:16–15:11:21 PST.** The owner authorized the merge and config write on Dec 7.
- **Pre-merge:** no active run, token check OK.
- **Config write (one planned restart):** only four keys changed. The candidate builder asserted that.
  - `rein-reply-presentation` added to `plugins.entries` (`enabled: true`), `plugins.allow` and `plugins.load.paths`. Before this the #387 formatter had never loaded on the live profile, so Slack replies were not reformatted.
  - `rein-acp` `selfStatus.receiptReplyChannelId` set to the development channel. This is the channel whose threads may receive the recorded receipt PNG as a reply in the requester's own thread. It is not a destination channel.
  - The other `configureReplyPresentation` defaults (table mode, typing reaction, per-channel `full` usage footers) were left out because they change replies in every channel.
  - Steps: active-run check clear, updater lock, sha check against the prepare snapshot, dated backup, stop → install → native `config validate` → start. Config sha `fb7b9ab6` → `e66ad84f`. Backup and rollback script: `/var/lib/nori-updater/config-backups/reply-pres-408-20261207T231116Z`.
  - Before the write the candidate passed native validation, `--check-registration`, and `plugins inspect --runtime` for both plugins (imported, loaded).
- **Post-restart (15:12:11 PST gateway ready):** startup resumed no session. `rein-reply-presentation` and `rein-acp` loaded with 0 load and 0 register failures. No error lines since the restart. Token check OK. Wake check healthy (0 wake or resume turns). The baseline message in `#rein-agent-test` was skipped; the owner's re-test served as the baseline.
- **Owner acceptance (confirmed Dec 9):** the re-test in `#nori-development` passed for token usage, the scheduled-job list, the receipt image in the original thread and Slack formatting. #380, #394 and #395 are closed.
- **Rollback:** run the backup's `rollback.sh` (stop → restore → start). Reverting #408 alone also requires removing `receiptReplyChannelId`, which the older `rein-acp` schema rejects.

## December 7, 2026 (PST) · Daily receipt: OpenClaw transcript rows no longer show "Price unavailable" (SA-OBS-02)

SA-OBS-02, owner Claude Opus 5.5. Owner question: what is the `openclaw` row marked "Price unavailable" on recent receipts, and what model does it use. See [Daily receipt](../reference/daily-agent-receipt.md).
- **Cause:** since the Nov 30 OpenClaw pin, `main` transcripts hold rows OpenClaw writes itself under provider `openclaw`: `automation-result` (a background or cron result posted back to the chat) and `command` (a slash-command reply). Both carry zero usage. The source reader excluded only `delivery-mirror`, so these became direct rows Magpie could not price: 18 on Dec 1, 2 a day Dec 2–5, 6 on Dec 6, all 0 tokens. There is no model behind them. For Dec 6, the background work before those rows ran through `rein-magpie` on `gemini-3.8-flash` and is already in the Google line.
- **Change:** `scripts/nori-usage-sources.mjs` excludes zero-usage `openclaw` provider rows as placeholders; a nonzero one is reported as a coverage gap.
- **Checks:** `npm run toolchain:pnpm -- exec node --test tests/daily-agent-receipt.test.mjs tests/daily-agent-receipt-delivery.test.mjs tests/nori-usage-sources.test.mjs`: 42 pass, 1 new. Read-only production preview with the new reader (no refresh, no send): Dec 6 from 166 attempts / 6 unpriced to 160 / 0, $1.1928 unchanged; Dec 1 Google line identical (608, $5.2525), no `openclaw` line. The preview's ACP import was stale, so Dec 1's 6 OpenAI attempts were outside it; the sender exports fresh data first.
- **Recovery:** revert the PR. Sent receipts and the Magpie ledger are unchanged.
- **Pending:** merge is scheduled for 09:40 PST, after the morning jobs; the Dec 8 07:30 receipt is the first scheduled delivery with the change.

## December 6–7, 2026 (PST) · Scheduled jobs: access pre-check and refusal alerts (NORI-CRON-ACCESS)

NORI-CRON-ACCESS, owner Claude Opus 5.5. Owner request: make sure no scheduled job is silently stopped by a permission rule again, and check every Nori scheduled job. **Live configuration written at 23:27:30–32 and 23:35:39–41 PST; PR #405 merged as `0597540` and deployed at 23:56:14 PST; end-to-end alert accepted at 00:44 PST Dec 7.** See [Trusted Slack host access → Scheduled jobs](../runbooks/trusted-slack-host-access.md#scheduled-jobs).
- **Inventory (Dec 6, 23:00 PST):**
  - 10 enabled native Cron jobs. Six are `command` jobs, which run without model tools and are outside the guard and the run budget: `nori-seo-slack-daily`, `nori-seo-daily`, `nori-daily-agent-receipt`, `discord-daily-onboarding`, and the two AI news checks. Their last runs were `ok`, apart from the deliberate failing test of `nori-ai-news-daily-check` at 16:15.
  - Four are `agentTurn` jobs: `Memory Dreaming Promotion` (no tool calls), `nori-ai-news-daily`, `nori-ai-news-weekly` and `nori-seo-weekly`.
  - Disabled: three heartbeats, two finished acceptance jobs. The six weekly `skill-collection-review` jobs were removed by the 2026.11.13 state migration (Dec 1); `nori-community`'s had failed every week with `sandbox workspace is not read-write`. The retired Lark, Discord and ACP-pilot profiles still hold old cron stores, but no gateway runs them.
  - Host timers `nori-cron-monitor` and `nori-lark-notifications` run every minute without failures.
  - A transcript audit of every cron session since Nov 20 found guard or budget refusals only in the AI news daily runs of Dec 1–6.
- **Gaps found by replaying the last runs against the live rules:**
  - Even after the Dec 6 fix, current rules refused 5 daily and 16 weekly AI news commands: wildcards over snapshots and editions, and inline Python run from `runtime/ai-news`, where the guard reads `d['key']` as a wildcard walk.
  - `runtime/seo` was walkable for both guards, so a wildcard such as `cat runtime/seo/*` reached `bing-api-key.txt` (and `google-service-account.json`). `runtime/ai-news/backups/20261116T112307Z` held two gateway configuration copies.
  - `nori-seo-weekly` has its failure alert off and ran under `main`'s budget; its Nov 23 run read `runtime/seo/jobs.json`, which is refused.
- **Change:**
  - `scripts/check-cron-access.mjs`: a read-only pre-check that replays each enabled `agentTurn` job's last runs against the live (or a candidate) guard configuration and run budget, and lists credentials in directories walkable for both guards. Exit 1 on any refusal, budget overrun or exposure.
  - rein-host-guard and rein-router log `rein_cron_blocked {source, agentId, jobId, tool, rule}` for each refusal or budget stop in a cron session, with no arguments.
  - `deploy/nori-cron-monitor.py` reads those lines from the `nori-slack.service` journal (`blockJournal` config) and posts one notice per job and 30 minutes to `#nori-alerts`. A journal failure does not stop receipt alerts.
- **Checks:** `node --test tests/check-cron-access.test.mjs` (8 pass), `python3 -B tests/nori-cron-monitor.test.py` (11 pass, 5 new), `node --test tests/host-guard-read.test.mjs tests/host-guard.test.mjs` (pass), `node scripts/check.mjs`; the full suite runs in CI.
- **Live changes (Dec 6, PST):**
  - Read-only pre-check against the live configuration before the change: AI news daily and weekly FAIL, Bing key exposed. Candidate configuration, 23:26: all four jobs OK; the only remaining finding was the AI news gateway backup, moved below.
  - 23:27:30–32: planned restart under the updater lock (no active run). Config sha `4220f4ae` → `ecf62453`, backup `/var/lib/nori-updater/config-backups/cron-access-20261207T072730Z`.
    - `walkablePaths` of both guards: `runtime/seo` replaced by `runtime/seo/reports` and `runtime/seo/reviews`; `runtime/ai-news` added.
    - `credentials.globExceptPaths`: `runtime/seo/reviews` and `runtime/seo/jobs.json` added.
    - `runBudget.sessions`: `nori-seo-weekly` (`832f366e`) at 120 / 6M / streak off, like the AI news jobs.
    - `runtime/ai-news/backups/20261116T112307Z/{openclaw.json,discord-catalog-prod.json}` moved to `/var/lib/nori-updater/config-backups/ai-news-backups-20261116T112307Z`.
  - After the restart: the pre-check against the live configuration passes (exit 0) for all four jobs. No new error was logged, and no session was woken or resumed.
  - Token check ALERT at 23:28 (4.45M tokens in 60 minutes). This was not a scheduled job: a development-channel thread made 57 calls from 23:11 to 23:17, ending when Gemini returned 429. Nothing called a model between then and the restart.
- **Follow-up, same night (review on #405 and a 30-day replay):**
  - Codex review: the pre-check now counts a compact dispatch (`dispatch_action`, `tool_call`) as its target in the exec/read streak, as the live budget does, and reads native cold archives (`{kind: 'event', row: {event_json}}`, SQLite or file-backed). A run whose archive cannot be read fails the check instead of passing as empty.
  - rein-host-guard ignores shell special parameters (`$?`, `$#`, `$*`, `$@`, `$$`, `$!`, `$-`) when it looks for wildcards. `echo "EXIT=$?"` from the checkout root read as a wildcard walk and was refused in an SEO weekly run.
  - Replaying 30 days showed AI news commands that name `skills/ai-news/sources.json` or build paths from shell variables (`$ED/draft.json`). 23:35:39–41 PST: planned restart; `credentials.globExceptPaths` lists `runtime/ai-news` as a whole instead of its three entries. Config sha `ecf62453` → `fb7b9ab6`, backup `/var/lib/nori-updater/config-backups/cron-access2-20261207T073539Z`. After it the default pre-check passes for all four jobs; wake check healthy, token check OK, no new error.
  - Remaining refusals in the 30-day replay come only from install-day runs (AI news weekly Nov 16 03:29, SEO weekly Nov 17 13:54, inline scripts in `runtime/seo`); they are outside the default window, and the in-run alert covers a recurrence.
- **Pending:**
  - first clock-triggered runs on Dec 7: pre-check 06:45, SEO weekly 07:15, AI news 09:00 and 09:15, checks 09:30 and 09:45.
- **After merge (Dec 6–7, PST):**
  - 23:56:14: the updater deployed `0597540` and restarted the gateway; both plugins log `rein_cron_blocked`, no new error.
  - 23:57:25: `deploy/nori-cron-monitor.py` installed in `/opt/nori-updater`; `/etc/nori-cron-monitor.json` gains `"blockJournal": {"unit": "nori-slack.service", "profile": "slack"}`. Backup `/var/lib/nori-updater/config-backups/cron-monitor-20261207T075725Z`. The first scan read the journal without error.
  - 23:57: `nori-cron-access-precheck` (`36b58dc6-8133-4869-bc5d-462930bc4906`, daily 06:45, command, 300 s, inherits the failure alert) created; a manual run succeeded with all four agent jobs OK.
  - 23:58: the first end-to-end probe failed before any tool call. Gemini returned 429 `Your project has exceeded its monthly spending cap` from 23:17 PST, so every `general`-route call failed. The owner raised the Google AI Studio cap to $20 at about 00:40 PST. Magpie's ledger shows about $11.7 of Gemini use since Nov 30 at list price ($7.1 in December), excluding thinking tokens.
  - 00:43:39: a disabled `TEST-cron-block-probe` agent job made one `read` of the gateway config. rein-host-guard refused it and logged `rein_cron_blocked {"source":"host-guard","rule":"credential",…}` at 00:43:46. The monitor posted "🟠 定时任务被规则拦下｜TEST-cron-block-probe 凭据保护 · 1 次" to #nori-alerts at 00:44:33 (`1796633073.343329`, read back). The probe job was deleted, and the monitor incidents of the deleted probe and retired `skill-collection-review` jobs were cleared.
  - 00:46–00:52: owner-authorized catch-up of `daily-2026-12-06` through a one-off copy of the daily job with `collect --now 2026-12-06T09:00:00-08:00`, so the 09:00 edition is unaffected. The no-send rehearsal from Dec 6 16:16 had used that edition directory; it moved to `editions/rehearsal-nosend-daily-2026-12-06-20261207T0016Z` first. 4 stories, 5 messages per platform (zh 2, en 3). No refusal or budget stop. `news.py verify --now 2026-12-06T09:30:00-08:00` read back 5/5 on Slack and Discord. The one-off job was deleted. The Dec 7 weekly (09:15) covers the week of Dec 1–6. Token check OK, wake check healthy.

## December 6, 2026 (PST) · AI news delivery outage and delivery check (NORI-AI-NEWS)

NORI-AI-NEWS, owner Claude Opus 5.5. **PR #402 merged as `76b6779` and deployed at 16:10:34 PST; live configuration written at 16:12:34–35 PST; first clock-triggered run pending.** No AI news edition was delivered from December 1 through December 6. Native Cron recorded every run as `ok`, so `#nori-alerts` stayed silent. See [AI news](../reference/ai-news.md#december-2026-outage-and-delivery-check).
- **Causes:**
  - `main`'s per-run budget (30 tool calls / 1.5M tokens / exec-read streak 20, since Nov 30 20:42) stopped runs on Dec 1, 2, 3, 5 and 6. This followed #280's Bailian → Gemini stopgap, after which the model ran every step through `exec`.
  - The #396 credential glob `runtime/**/*.json` refused the job's own config, snapshots and ledgers (Dec 4, 5).
  - The Discord launcher still pointed at the retired standalone profile, which fails after the OpenClaw 2026.11.13 upgrade.
- **Change:**
  - rein-host-guard `credentials.globExceptPaths`;
  - `news.py verify`, a ledger check plus a native channel readback;
  - Discord launcher in the example config;
  - docs.
- **Live plan:**
  - `main` budget 80 / 4M / streak 40, with overrides for the two news jobs (120 / 6M / streak off);
  - `globExceptPaths` for the job's `config.json`, `state` and `editions`;
  - the shared-gateway Discord launcher;
  - reinstalling the skill bundle;
  - the command checks `nori-ai-news-daily-check` (daily 09:30) and `nori-ai-news-weekly-check` (Mondays 09:45).
- **Checks:**
  - `python3 tests/ai-news.test.py`: 46 passed, 7 of them new;
  - `node --test tests/host-guard-read.test.mjs tests/host-guard.test.mjs`: all pass;
  - `node scripts/check.mjs` passed;
  - the full suite runs in CI.
- **Live changes (Dec 6, PST):**
  - 15:19: `runtime/ai-news/config.json` sends Discord through `runtime/oci-deploy/slack.mjs`. Backup `runtime/ai-news/backups/delivery-fix-20261206T231935Z/`.
  - 16:12:34–35: planned restart under the updater lock. Base config sha `79d16be4`, written `69cad72a`, backup `/var/lib/nori-updater/config-backups/ainews-fix-20261207T001234Z`. The candidate diff held only the six planned keys. Native validation of base and candidate: valid, 0 issues. Effective budgets: news jobs 120 / 6M / streak off, other cron and channels 80 / 4M / 40, development channel unchanged. No error logged after the restart. Token check OK, both before and after the restart.
  - 16:13: skill bundle reinstalled from `76b6779` (`news.py` `720ffc28`, `SKILL.md` `9c2df646`). Previous files and manifest are in the same backup directory.
  - 16:15: `nori-ai-news-daily-check` (`31832d44-898e-4839-96cd-c4d539624a40`, daily 09:30) and `nori-ai-news-weekly-check` (`85a47838-3914-4879-94b2-fa47a5a7bf90`, Mondays 09:45) created. Both are enabled, exact, `delivery.mode: none` and inherit the failure alert.
- **Live evidence:**
  - Manual `verify` passed the Nov 25 and Nov 30 dailies (7 and 12 messages read back per platform) and the Nov 30 weekly (9 per platform). The first weekly attempt, about two minutes after the restart, failed one Discord read; six later reads passed. The follow-up adds read retries.
  - A manual run of the daily check failed correctly at 16:15:38 (`daily-2026-12-06` has no ledger). `#nori-alerts` received `🔴 定时任务失败 · nori-ai-news-daily-check`. The alert's cause reads `command exited with code 1`; the specific line is the run summary.
  - A disabled temporary rehearsal job (deleted afterwards) ran the bilingual prompt with `--send` removed, 16:16:34–16:20:15, on Gemini under `main`'s new budget. It made 33 tool calls (exec/read streak 29) and used 1.02M prompt tokens, with no guard refusal. Preview and `publish` preview passed for three stories. It made no send and wrote no ledger.
- **Pending:**
  - the first clock-triggered daily (Dec 7 09:00), weekly (09:15) and checks (09:30, 09:45);
  - `nori-seo-weekly` (Mondays 07:15) names `runtime/seo/config.json` and reads `runtime/seo/reports/*.json`, which the #396 credential globs refuse. Its failure alerts are disabled by design. Owner decision (Dec 6): add both to `globExceptPaths`. Applied with a planned restart at 18:21:07–08 PST (config sha `69cad72a` → `4220f4ae`, backup `/var/lib/nori-updater/config-backups/seo-exception-20261207T022107Z`); the first run under it is Dec 7 07:15;
  - the same write closed a gap from #396. `runtime/seo/bing-api-key.txt` matched no credential glob or name, so any session could read it. It is now in the credential `paths`. The SEO collector reads it inside its script and is unaffected. The guard probe confirmed the SEO config, the reports and the collector command are allowed, while `google-service-account.json`, the Bing key and `installation.json` are refused;
  - #403 (`59faf83`) deployed at about 18:18 PST; the skill bundle was reinstalled from it at 18:21 (backup `runtime/ai-news/backups/delivery-fix-retry-20261207T022117Z`). Token checks OK; no error logged after the 18:21 restart. The 16:13 PST CLI timeout in the gateway log (`OpenClaw took too long to respond`) matches the one failed Discord read right after the first restart;
  - the #281 revert to Bailian.

## December 2, 2026 (PST) · Remove the deprecated rein-router fields (#354)

#354 (follows #264), owner Claude Opus 5.5. **PR #398 merged at 11:53 PST (`f3e9d38`) and deployed at 11:55:16 PST.** The live config was migrated first, at 11:30 PST, under the updater lock with a dated backup (sha `b4f40ba4`); the deploy didn't change it.
- **Removed:** the Slack participation and Slack scheduling fields that #264 moved into `rein-slack-participation` and `rein-slack-scheduling`. `rein-router` no longer accepts them, and the Router Console refuses a host that still carries them (`router_split_unmigrated`).
- **Post-deploy check (11:55–11:59 PST):** none of the moved fields is in the router config; no `rein_router_deprecated_config`, config-invalid or unmigrated lines since the restart; router, participation and scheduling loaded with no load or register failures and 9/4/3 hooks under the real loader and live config; `nori-router` running without errors; token check OK, wake check healthy.
- **Rollback:** reverting #398 alone needs no config change. A rollback past the router split uses the config backup from the 11:30 write.

## December 1, 2026 (PST) · Stalled-turn recovery after a stop cutoff (#330 follow-up to #368)

#330 follow-up, owner Claude Opus 5.5. **PR #374, merged on 2026-12-02 at 11:19 PST (`53dccb4`) and deployed at 11:24 PST.** It restores the stalled-turn recovery handling that the final review of `d9f2f94` split out of #368, with that review's fix. The upstream request for a veto hook is [openclaw/openclaw#210257](https://github.com/openclaw/openclaw/issues/210257).
- **Restored:**
  - a dedicated `stalled-turn-recovery` run of a stalled cancelled turn is cancelled. Its source must be the session's most recently started run, cancelled, with no notice delivered, unused, of the recovery's sender, and within 60 min of ending; a senderless recovery fails closed;
  - the handoff counter-instruction;
  - the recovery's reply enforcement;
  - the tests.
- **B-1, fixed:** the source is matched first. Only a same-sender record dispatched after the source ended exempts the recovery; a record steered into the source itself doesn't. With no known end, the recovery is cancelled. Tested in notice and silent mode.
- **Documented:**
  - the ordering race isn't reachable under the default queue modes, because a new message is enqueued behind the front-queued recovery. Under `interrupt` or a reset any run can come first; see the review fixes below.

Rebased onto `main` `b7eca87` on 2026-12-02 (#383–#386, #391–#393). The rein-acp changes since `8f1caca` leave the stop cutoff's ordering intact. The stop-cutoff block comes first in `before_tool_call`, `before_prompt_build` and `reply_payload_sending`, ahead of the new cron-receipt reply and the self-status and scheduler read admissions. A cancelled or recovery-cancelled turn can therefore neither use `rein_self_status`, scheduler list/status or `cron_diagnosis`, nor get a cron receipt prepended to its notice. None of the changes adds a human-shaped, collected or `stalled-turn-recovery` turn kind. C1 gained a variant with a stalled cancelled source, and A2 a counterfactual, so both exercise the B-1 rule rather than passing because no source exists.

Checks: 2026-12-02 02:20–02:23 PST, OpenClaw v2026.11.13, pin `4325eea`. `pnpm check` passed. `pnpm test`: 2270 tests, 2238 passed, 0 failed, 32 skipped. `pnpm verify:slack-task-loop` and `pnpm verify:director-acp` passed. `tests/stop-cutoff.test.mjs`: 34 tests.

Independent review of `170543a` (one blocker; the coordinator rebased onto `497a426`, #387, which doesn't touch the stop cutoff). Fixes in one commit:
- **Blocker, fixed.** A cancelled turn that stalls after its verdict but before `before_agent_run` had a recovery with tools, because `lastStarted` was set only in `runStarted`. The cancel verdict now also records the turn as the session's most recently started run; turns are serialized per session. The reviewer's probe is a test, in both modes.
- **1, fixed.** Only a direct turn's own dispatch arms a recovery on 11.13 (`agent-runner-run.ts`, `owner === replyOperation`; the enqueue and worker-lost paths don't). The docs and module header now limit the pre-prompt-build stall to direct turns, and the unreachable queued "wrong cancel" is removed.
- **2, fixed.** The limit now says *any* run that starts between the stall and the recovery, under `interrupt` or after a reset, moves `lastStarted`. A sturdier signal is added: a recovery is matched to an undelivered cancelled run when that run's own Slack ID is the newest message from the recovery's sender in its history. It uses the newest message from that sender, not the newest overall, because another member's message can land after it. The case is tested.
- **3, fixed.** Mutation testing:
  - "the latest cancelled run" instead of `lastStarted`, no `handoff.recovered`, no newest-message source, no pending recovery reuse and no `lastStarted` at the verdict each now fail a test.
  - Dropping the `endedAt !== undefined` guard alone is an equivalent mutation, because `item.at > undefined` is already false. Rewriting it as "fall back to the verdict time" fails the B-1 "no observed end" test.
- **4, fixed.** The counter-instruction adds: "If this newest message asks for it again, handle it as a new request."
- **5, fixed.** `lastStarted` and `neutralise` are pruned with the other per-session state.
- **6, fixed.** A cancelled recovery is kept pending, so a re-adoption under a new run ID before it starts is cancelled too. Tested.

Checks after the fixes: 2026-12-02 02:36–02:38 PST, OpenClaw v2026.11.13, pin `4325eea`. `pnpm check` passed. `pnpm test`: 2297 tests, 2265 passed, 0 failed, 32 skipped. `pnpm verify:slack-task-loop` and `pnpm verify:director-acp` passed. `tests/stop-cutoff.test.mjs`: 39 tests.

Option Y (re-review of `0eb7edc`: two wrong-cancel blockers; the coordinator ended matching changes here). One commit that only removes code and updates docs and tests:
- **Removed:**
  - the newest-same-sender Slack ID signal and its helper;
  - the reuse of a cancelled recovery through `pendingCancel`. The recovery path is back to its `687cbff` form;
  - the interleaving test and the recovery-reuse test.
- **Kept:**
  - `lastStarted` at the cancel verdict, with its blocker test;
  - the direct-turn-only docs and the silent-mode resend sentence;
  - pruning of `lastStarted` and `neutralise`;
  - the last-started and handoff guard tests;
  - B-1, C1 and A2, unchanged.

  Each kept guard still fails a test when mutated.
- **Known limits:**
  1. **Double-fault wrong cancel, fail-closed, at most once.** A cancelled turn X is aborted after its verdict and before `before_agent_run` (11.13 emits no `agent_end` there). If the same sender's post-stop direct message then stalls before its prompt build within 60 minutes, its recovery is wrongly cancelled once. In notice mode the sender gets the notice and can resend; in silent mode, nothing is sent. It takes two failures in a row.
  2. **Interleaving.** If any run starts between a stalled cancelled turn and its recovery, the recovery isn't matched and runs with tools (fail-open). It's safe under the default queue modes, because the recovery is queued at the front; only `interrupt` mode or a reset lets a turn jump ahead.

Checks: 2026-12-02 02:51–02:53 PST, OpenClaw v2026.11.13, pin `4325eea`. `pnpm check` passed. `pnpm test`: 2295 tests, 2263 passed, 0 failed, 32 skipped. `pnpm verify:slack-task-loop` and `pnpm verify:director-acp` passed. `tests/stop-cutoff.test.mjs`: 37 tests.

## December 1, 2026 (PST) · Native reply formatting

SA2, owner Codex. The three native adapters retain delivery ownership. The outgoing formatter uses positional CommonMark/GFM parsing so a serialized paragraph marker can be corrected without unescaping a code example. Managed reports use Slack's Markdown field. Local fixtures cover incoming configuration overrides, outgoing text, native card construction and receipt identity. Pinned plugin inspection reports the formatter loaded with one message hook. Existing profiles can be migrated using a separately generated candidate. Production rollout and client acceptance are pending. [Configuration and rollback](../reference/reply-presentation.md)

## December 1, 2026 (PST) · Community event guidance

R01 / UC09 · Owner Codex. Updated both community and social media roadmaps, onboarding references, the community workspace template and the shared operations skill. The public reply evaluator defaults to the revised event questions. Local scaffold checks and 40 focused tests passed. Production rollout and live acceptance are pending. [Evidence](acceptance-evidence.md#community-event-formats)

## December 1, 2026 (PST) · Super Agent self-status in the development channel (#380)

#380 (tracking #265), owner Claude Opus 5.5. **PR open, not deployed.**
- **Background.** On 2026-12-01 at 19:49 PST the owner asked Nori in the development channel for yesterday's token usage, without regenerating anything. Nori's host tools are blocked there, so it delegated to the `nori-development` sandbox. The sandbox could not read the receipt directory, searched the host, and hit the 4M run budget at 20:00:43.
- **Owner decision.** Option (a): a read-only self-status tool for the channel agent, plus `tool_search` and `skills_search` in the development-session policy. The sandbox mount (b) and read/ls for main (c-lite) were rejected.
- **Change.** `rein_self_status` in rein-acp has three actions: `usage_summary` (daily gateway usage aggregates), `receipt_status` (recorded receipt state; job failure reasons for owners only; never regenerates) and `self_overview` (workspace entries, skills, operator jobs). It reads fixed configured sources, takes no path argument, caps its output, and exists only in development-channel sessions and `agent:main:main`. See [Self-status](../reference/slack-development.md#self-status-380).
- **Owner principle.** In the development channel, permission disputes default to allow; only credentials and destructive operations are blocked. The goal is that Nori can iterate on its own harness.
- **Policy.** The development-session policy admits:
  - `rein_self_status`, `tool_search` and `skills_search`;
  - `skills_read`, refusing companion paths with a dot segment or any credential-like segment;
  - native `automations`/`cron` `list` and `status`, with native parameters only. They return Gateway-wide jobs in OpenClaw's compact form: no payload, command, environment or delivery target. They do include each job's last result summary, error text and owner session key.

  Native `get`/`runs`, which return full payloads, keep the thread rule. `exec`, `read` and other host tools stay with the sandbox.
- **Runbook.** `oci-operations.md` gains the operator-scratch rules (`umask 077`, `mktemp -d`, cleanup) and a read-only `/tmp` exposure check.
- **Tests.** `tests/self-status.test.mjs` covers:
  - config validation;
  - eligibility, including look-alike channel IDs and subagents;
  - Los Angeles day boundaries and the yesterday default;
  - ledger redaction;
  - receipt state, image containment including symlinks, and owner-only failure reasons;
  - the #380 case (no receipt for 11-30);
  - credential-name filtering;
  - output capping;
  - `listCronJobs` scoping without payloads;
  - the development-session policy, including dispatch by catalog id.
- **Review.** An independent Opus 5.5 High review found nothing blocking. Fixed before merge:
  - dispatch by the catalog id `openclaw:rein-acp:rein_self_status`;
  - the per-line formatter cost, and a bounded tail read instead of a hard ledger cap;
  - counting that matches the receipt's gateway rows;
  - the host owner bit required for failure reasons;
  - a mandatory invocation assertion;
  - bounded, no-follow reads;
  - "unavailable" instead of "no receipt";
  - `sessionTarget` parity in the cron listing;
  - more credential name patterns;
  - `selfStatus` refused without the task loop.
- **Deployment (pending).** Needs `plugins.entries.rein-acp.config.selfStatus` and `rein_self_status` in `agents.entries.main.tools.alsoAllow`, written with the F3 `userTimezone` change in one planned restart.

## December 1, 2026 (PST) · Escaped line breaks in a continuation report (#380 F2)

#380 (tracking #265), owner Claude Opus 5.5. **PR #384 open, not deployed.** On 2026-12-01 at 20:01:24 PST the development channel's report was delivered, but every line break showed as a literal `\n`, because the model escaped them twice in `finalReply`. rein-acp now restores real line breaks before storing and posting the report, but only when the text has none of its own and its escaped breaks show markdown structure. Paths, LaTeX, JSON strings, regexes and inline code stay as written; a fence escaped with the rest is restored. Tests: `tests/task-continuation.test.mjs` replays the incident text through the Slack report path and covers those cases. An independent Opus 5.5 High review found nothing blocking; its points (escaped fences, the structure gate, escaped backslashes, trimming) were fixed before merge.

## December 1, 2026 (PST) · Refused input, stop cutoff and delivery target on OpenClaw 2026.11.13 (#330)

#330 (refs #296), owner Claude Opus 5.5. **PR #368 merged at 20:11:46 PST (`8f1caca`) and deployed at 20:15:00 PST. Live acceptance passed 20:17–20:20 PST, with the stop cutoff covered synthetically because it can't be built live; see [acceptance evidence](acceptance-evidence.md#refused-input-stop-cutoff-and-delivery-target-330--december-1-2026). Stalled-turn recovery handling moved to draft PR #374.**

Findings, from the 11.13 source at `v2026.11.13` and a gateway probe (verifier harness, 10:09–10:12 PST, probe since removed):
- A human message is stored at reply admission (`reply-input-admission.ts`), before `before_agent_run`. A refused message therefore stayed in history.
- A `reply_dispatch` claim ends the dispatch before that admission, so only the reply is stored.
- `before_prompt_build` edits, transcript rewrite and pending-input withdrawal can't help. The first only changes a per-dispatch clone; the other two are host-internal.
- A queued follow-up is stored only when its own turn is adopted (`queue/lifecycle.ts`).
- `before_agent_run` history excludes the current turn. A stored turn carries its Slack message ID in `__openclaw.transport.messageId`.
- `before_prompt_build` on the embedded runner gets only `prompt` and `messages`, not the current turn's message ID. The second review's probe found that `before_message_write` does see it for a direct turn. A queued follow-up is written under the host's source-turn hash.

Changes:
- **Item 1: refusal before storage.**
  - `plugins/rein-acp/dispatch-guard.mjs` refuses a non-member at `reply_dispatch` (priority -999) for the task loop and the Director. It runs after Slack participation (200) and the router fallback (199), and before the acknowledgement (-1000) and steered-request (-1001) observers.
  - `before_agent_run` stays the backstop.
  - Every controller prompt and tool-time membership refusal carries "A refused request must not be retried or investigated; after an authorization refusal, end the turn."
- **Q1: membership cache.** The dispatch refusal reuses a confirmed membership for 30 s, keyed by (account, channel, user). Refusals, errors and timeouts are never cached. The backstop and tool-time checks stay uncached.
  - Within 30 seconds of revocation, at most one message enters history, and that turn does not run.
  - After the review this became stricter: a cached entry is used once, and is re-armed only when the backstop admits that sender's turn. The cache is bypassed while the session has an active run.
  - The owner was informed, and `dispatchMembershipCache: false` switches the cache off.
- **Item 2: stop cutoff.** `plugins/rein-acp/stop-cutoff.mjs`, task loop only, cancels human turns queued before an admitted participant's stop word.
  - Q5: rein-acp detects the stop itself with `isAbortRequestText` at `before_dispatch` priority 1001. It shares no state with rein-run-stop.
  - Options `stopCutoff.scope` and `stopCutoff.cancelledTurn` are validated in `runtime.mjs` and the plugin schema. Unknown values are rejected, with no `sender` alias.
  - Owner decision (Q2, Q3): `scope` defaults to `requester`, meaning only the stopper's own queued turns; the other value is `session`.
  - `cancelledTurn` defaults to `notice`, with the one line 「已被 stop 取消，如仍需要请重发」; the other value is `silent`.
  - This differs from native fast abort, which is session-wide: other members' queued turns still run, with tools.
- **Item 3: delivery target.** `rein_task` checks the invocation's `deliveryContext` against the admitted task channel.
- **Director.** No delivery-target check (Q4: `before_tool_call` has no `deliveryContext` on 11.13). It relies on the session key plus admission until [openclaw/openclaw#210147](https://github.com/openclaw/openclaw/issues/210147) adds a delivery route to that context.

Checks (OpenClaw v2026.11.13, pin `4325eea`, Node 24.16.0):
- Items 1 and 3, 10:02–10:07 PST:
  - `pnpm check` passed;
  - `pnpm test`: 2196 tests, 2164 passed, 0 failed, 32 skipped;
  - `pnpm verify:slack-task-loop` passed. Before the Q1 cache, it asserted that no later model request contains the non-member's or revoked member's text; the non-member got no run.
- With Q1 and item 2, 10:22–10:24 PST:
  - `pnpm check` passed;
  - `pnpm test`: 2209 tests, 2177 passed, 0 failed, 32 skipped;
  - `pnpm verify:director-acp` passed;
  - `pnpm verify:slack-task-loop` passed. It asserts that a non-member's text never reaches a later model request, and that the revoked member's change and stop texts never do either. Only the first revoked message, inside the cache window, may be stored. The revoked member gets no run.
- New tests:
  - `tests/dispatch-guard.test.mjs`: 10 tests, including the cache, a member revoked inside the window being refused at `before_agent_run`, and the cache entry cleared after that refusal.
  - `tests/stop-cutoff.test.mjs`: 10 tests covering both values of each option, rejected values (including `sender`), the owner's cases (a) B runs with tools, (b) A's own queued turn gets the exact notice and (c) `session` cancels both, steered and collected turns, the stopper's membership, idle expiry and the wiring.
  - The native composition test (`tests/fixtures/router-split-composition-native.ts`, sections 6–7) runs the real hook runner with participation, the router fallback, rein-run-stop, the guard and the observers.
- No gateway scenario sends a real stop with queued follow-ups yet; the race depends on timing.

Review fixes (independent review of `daf47a2`, 10:30–10:50 PST):
1. **Fixed: the verdict now comes before the prompt.** On 11.13 `before_prompt_build` runs before `before_agent_run` (embedded `attempt-prompt-phase.ts`, and the CLI runner).
   - The stop-cutoff verdict is now made in `before_prompt_build`, once per run ID, with `before_agent_run` as the fallback.
   - The reply is enforced without depending on a run ID: by the run ID when present, otherwise by the cancelled message's ID (inbound `messageId`), or on `routeReply` by the session's cancelled turn and requester.
   - Tests call the hooks in the host's order.
2. **Fixed: cutoffs are kept per session, one per stop.** A cutoff is removed only when its own stopper fails membership, or its own message is not claimed. A test covers a member's stop followed by a non-member's stop word and an unclaimed stop word.
3. **Fixed: the cache can't carry a message into a running turn.** It is bypassed while the session has an active operation, used once, re-armed only by an admitted backstop turn, and dropped by a refused one. Within 30 seconds of revocation, at most one message enters history, and that turn does not run.
4. **Fixed: stale records can't match.**
   - Records seen in history are consumed at every controller turn.
   - Candidates are limited to the stopped run's busy period: from 30 s of idle, allowing for the trigger message's latency.
5. **Fixed: verifier assertion.** Every later request that contains the revoked member's stored message must also contain its refusal. In the verifier the revoked messages arrive while the research run is active, so the cache is bypassed and none is stored (0 requests); the one-stored-message path is covered by `tests/dispatch-guard.test.mjs`.
6. **Fixed: queued Director context.** `forget` and `confirm` now normalize a queued follow-up's context inside the guard, for the task loop and the Director. A test passes the raw 11.13 queued shape for both.
7. **Answered: room history.** The repo's files set neither `channels.slack.historyLimit` nor `contextVisibility`. The production config isn't in the repo, so 11.13 defaults apply, including a 50-message group history. Documented as an unfiltered path.
8. **Documented:**
   - continuation is covered through the controller agent;
   - the Director has no stop cutoff;
   - (Corrected by the second review: `resolveActiveEmbeddedRunSessionId` reports any session-controller operation, so a CLI controller does record a cutoff.)
9. **Fixed:** the stop-seen `reply_dispatch` observer now has `eligibleDispatchKinds: ['agent']`.

Also fixed: a brittle source-shape test in `tests/restart-resume-gates.test.mjs` that searched a fixed window after the first `});`.

Checks after the fixes, on the head rebased onto `main` `10ba52f` (#364, #365), 10:51–10:53 PST:
- `pnpm check` passed.
- `pnpm test`: 2219 tests, 2187 passed, 0 failed, 32 skipped.
- `pnpm verify:slack-task-loop` and `pnpm verify:director-acp` passed.
- `tests/stop-cutoff.test.mjs` now has 14 tests, and `tests/dispatch-guard.test.mjs` has 11.

Second review (`98e7a00` approved; non-blocking fixes, 11:00–11:16 PST). A gateway probe (verifier harness, 11:09 PST, since removed) showed two things. `before_message_write` sees a direct turn's Slack ID just before its prompt build. A queued follow-up is written under the host's `channel-user:v1:` source-turn ID. That ID is deterministic, but its inputs are host-internal, so rein-acp does not depend on its format (public-SDK rule).
- **N1, fixed.** The `routeReply` fallback needs a sender, and ends 30 s after the cancelled run ends. Tests cover a private command route, a reset reply and the grace period.
- **N2, fixed.** An unknown run ID falls back to the message ID, and a run decided not cancelled is never touched. The verdict uses the turn's actual Slack ID from `before_message_write` when the host provides it, and the override is keyed on that record. Both are tested.
- **N3, fixed.** A same-sender collected prompt (`[Queued messages while agent was busy]`) takes all of that sender's records, so the resend runs. Tested.
- **N4, fixed.**
  - A cutoff now ends only once every record it covers is consumed, with a 6 h memory cap. The 30 s idle and 30-minute expiries are gone.
  - Every human turn consumes its own record even without a cutoff, because a queued turn's history entry is the hash.
  - Restart and the cap are documented as fail-open limits.
  - Tests cover a 31-minute drain plus a 1-minute idle gap, and the cap.
- **N5, fixed.** The task-loop `before_prompt_build` keeps the host's default 15 s timeout. A source test checks it.
- **N6, docs and config.**
  - 11.13's defaults (`historyLimit` 50, `contextVisibility: "all"`) bring non-member text back into the next member turn.
  - `channels.slack.historyLimit: 0` closes this, at account level only. An allowlist `contextVisibility` without a users list allows everyone.
  - `config/slack-task-loop.example.json` now sets `historyLimit: 0`.
  - Production: see the owner's decision below. Production keeps the 11.13 defaults ([#371](https://github.com/rein-protocol-foundation/nori-agent/issues/371)).
- **N7, fixed in docs.** `resolveActiveEmbeddedRunSessionId` aliases `resolveActiveSessionRunId` and reports any session-controller operation, including one being prepared. The "CLI records no cutoff" claim is removed.
- **N8, documented.** A residual cache race remains: a cache hit while no operation is active, then another sender's run is admitted first and the message is steered into it. The remedy is `dispatchMembershipCache: false`.
- **Verifier.** It now asserts that the revoked member's message is in 0 later requests, because the run is active and the cache is bypassed. The optional idle-session gateway case was not added, because it isn't cheap with this fixture.
- **Docs accuracy.** If the prompt hooks are skipped, the model may see the original prompt, but every tool is still blocked at call time.

Checks: 11:14–11:16 PST. `pnpm check` passed. `pnpm test`: 2224 tests, 2192 passed, 0 failed, 32 skipped. `pnpm verify:slack-task-loop` and `pnpm verify:director-acp` passed. `tests/stop-cutoff.test.mjs` now has 19 tests. All four were re-run with the same results on the head rebased onto `main` `d4adb38` (#370, docs only), 11:17–11:18 PST.

Third review (`3210fd9` approved; non-blocking fixes, 11:24–11:34 PST):
1. **Fixed: the floor advances before the verdict.** The busy-period floor now advances at the verdict, before the turn starts, not only at `runStarted`.
   - A busy period ends after 5 min idle, up from 30 s. A queued turn slow to reach prompt build stays cancelled, as N4 requires, while a dropped record no longer cancels a much later direct turn, as F1 requires.
   - Tested: a dropped `.030`, a stop, 10 minutes idle, then a direct `.060` that runs.
2. **Fixed as defense in depth: re-runs under a new runId.** A cancelled verdict that never started stays pending for its (session, sender) for 5 minutes. A re-run under a new runId reuses it instead of consuming a post-stop record, and `before_agent_run` refusals settle it. Tested.
   - The fourth review established that on 11.13 re-adoption under a new runId never happens after prompt build. Every retry-before-execution path fires earlier (`followup-turn-execution.ts`, `queue/drain.ts:323-356`), and after `followup-runner.ts:293` sets `executionEntered` a failure is final (`:478-486`).
3. **Fixed: dropped records.** Records below the current floor no longer keep a cutoff alive. Tested within finding 1.
4. **Documented: per-session caps.** The 64-record and 16-cutoff caps per session are now listed as fail-open limits.
5. **Fixed: fallback cap.** The `routeReply` fallback is capped at 10 minutes even without `agent_end`. Tested.
6. **Fixed: verifier and wording.** `verify-slack-task-loop` asserts that a direct turn's `before_message_write` carries its Slack ID and session key. The docs now describe the queued-turn hash as deterministic but host-internal.
7. **Fixed:** a stale "active embedded run" comment.

Checks: 11:33–11:34 PST. `pnpm check` passed. `pnpm test`: 2227 tests, 2195 passed, 0 failed, 32 skipped. `pnpm verify:slack-task-loop`, with the new write-shape assertion, and `pnpm verify:director-acp` passed. `tests/stop-cutoff.test.mjs` now has 22 tests.

Fourth review (`40298f6` approved; non-blocking fixes, 11:50–11:52 PST):
1. **Fixed: the busy period ends after 30 min idle (was 5 min).** 11.13's preflight compaction runs before a queued turn's prompt build and can take up to 30 min (`compaction-safety-timeout.ts`). Only turns without an exact Slack ID are affected, and the cost is at most one extra cancel notice. Tested: a 25-minute compaction is still cancelled, and past 30 minutes the turn runs (fail-open limit).
2. **Fixed: stalled-turn recovery.**
   - A dedicated recovery run (`internal_system`, `sourceTool: "stalled-turn-recovery"`) of a cancelled turn that delivered nothing is cancelled too: no tools, with the cancelled turn's reply mode.
   - When the host hands the recovery guidance to the next queued request instead, that request keeps its tools and gets a counter-instruction at prompt build. No public hook can strip the guidance, so this is documented as a prompt-level, fail-open limit.
   - Tests cover both paths, and the cases left untouched: a recovery for a turn that wasn't cancelled, a cancelled turn whose notice was delivered, and another sender.
3. **Fixed: collected turns and pending verdicts.** A collected turn reuses only a collected (no-sender) pending verdict, never another sender's. When a same-sender collected prompt reuses a verdict, it also consumes the records it drained. Tested, including the `scope: "session"` same-sender case.
4. **Docs.** Re-adoption is described as defense in depth, with the evidence above, and the stalled-recovery note is added.
5. **Docs.** The slow-preparation case for the first turn after idle (`BUSY_START_SLACK_MS`) is listed as a fail-open limit.
6. **Fixed: verifier ordering.** The verifier also asserts that the direct turn's write comes before that run's prompt build, by comparing it with the fixture's first `before_prompt_build` entry for the session.

Checks: 11:50–11:52 PST, before the rebase. `pnpm check` passed. `pnpm test`: 2230 tests, 2198 passed, 0 failed, 32 skipped. `pnpm verify:slack-task-loop`, including the ordering assertion, and `pnpm verify:director-acp` passed. `tests/stop-cutoff.test.mjs` now has 25 tests. All four were re-run with the same results on the head rebased onto `main` `3078449` (#372), 11:53–11:54 PST.

Fifth review (`1e7b008`, changes requested; fixes in a separate commit, finished 14:18 PST):
- **B1, fixed: a recovery now matches only its own stalled cancelled turn.** A stalled-turn recovery is matched only to a cancelled turn that meets all of these:
  - it is the session's most recently started run (recovery is queued at the front);
  - it delivered no notice and hasn't been used;
  - it has the recovery's sender (11.13 keeps the source's sender).

  The source is used once, by its recovery or by a neutralised handoff. Tested, in both notice and silent mode: Alice's stalled cancelled turn is recovered and cancelled once, and Bob's later uncancelled stall gets its normal recovery. Also tested: a silent-cancelled turn that finished normally isn't the source of Alice's later real stall.
- **N1, fixed.** Only a returned notice counts as delivered. A payload rein-acp cancels doesn't. Tested.
- **N2, fixed.** The recovery window (60 min) is measured from when the cancelled turn ended. Tested with a 40-minute stall abort plus 15 minutes of compaction.
- **N3, fixed.** The guidance-marker check is removed, because 11.13 puts the guidance into the inbound context, which hooks don't see. The counter-instruction now goes to the sender's first turn after the stalled cancel, once. Docs are corrected. This handoff stays a prompt-level fail-open limit; the upstream request for a hook that can veto stalled-turn recovery is [openclaw/openclaw#210257](https://github.com/openclaw/openclaw/issues/210257).
- **N4, fixed.** The cancelled recovery's `routeReply` is enforced too. Tested.
- **N5, fixed for direct turns.**
  - A direct cancelled turn that stalls between its user-turn write and prompt build is cancelled at recovery: its Slack ID first appears in history, covered by a verified in-scope cutoff. Tested.
  - The queued variant is documented as a fail-open limit, because its history entry is the host's hash.
  - The restart limit now says 11.13's restart recovery reruns an in-flight cancelled turn with tools.

Checks: 14:16–14:18 PST. `pnpm check` passed. `pnpm test`: 2235 tests, 2203 passed, 0 failed, 32 skipped. `pnpm verify:slack-task-loop` and `pnpm verify:director-acp` passed. `tests/stop-cutoff.test.mjs` now has 30 tests.

Sixth review (`cdc24f6`, a recovery-run blocker; the coordinator chose to simplify; fixes in a separate commit, finished 17:19 PST):
1. **Fixed: the pre-prompt-stall history path is removed.** It cancelled a recovery when any covered same-sender record first appeared in history, without checking that the record was the stalled turn's own message. In C1, Alice's steered pre-stop `.030` cancelled the recovery of her post-stop `.050`. A cancelled turn that stalls between its user-turn write and prompt build, direct or queued, is now a fail-open limit; it affects only the stopper's own request.
2. **Fixed: the `lastStarted` match is guarded.** If a record of the recovery's sender first appears in history, the recovery isn't cancelled. The source's own record was consumed at its verdict, so a newly stored one means a later write. This fixes A2: Alice's cancelled X ends without a notice, then her post-stop `.070` stalls before prompt build while `lastStarted` is still X.
3. **Tests:** C1 and A2, in notice and silent mode, assert that the legitimate request is not cancelled.
4. Non-blocking:
   - **N-a, fixed:** a recovery without a sender fails closed against a stalled cancelled turn. Tested.
   - **N-b, documented:** in silent mode the counter-instruction follows every silent-cancelled turn of that sender (the docs say "after a cancelled turn that delivered no notice"); it is harmless without a stall.
   - **N-c, fixed:** the handoff no longer waits for `agent_end`, because turns are serialized. Tested.

Checks: 17:17–17:19 PST, before the rebase. `pnpm check` passed. `pnpm test`: 2238 tests, 2206 passed, 0 failed, 32 skipped. `pnpm verify:slack-task-loop` and `pnpm verify:director-acp` passed. `tests/stop-cutoff.test.mjs` now has 33 tests. On the head rebased onto `main` `4b54df8` (#373), 17:20–17:22 PST: `pnpm check` passed; `pnpm test`: 2239 tests, 2207 passed, 0 failed, 32 skipped; both verifiers passed.

**Split (final review of `d9f2f94`, option b).** The final review found another recovery-run blocker (B-1). In B-1, Alice's own message is steered into her cancelled turn X, X stalls, and the "newly stored same-sender record" guard then lets X's recovery run with tools. Per the coordinator's rule, recovery-run handling leaves #368.
- **Removed from #368, in one new commit:**
  - cancelling `stalled-turn-recovery` runs: source matching, used-once marking, the 60-minute window, the newly-stored guard and the senderless fail-closed;
  - the handoff counter-instruction and the recovery-only reply enforcement;
  - their tests.
- **Everything else stays:**
  - the dispatch refusal, and the 30 s cache with its active-run bypass and `dispatchMembershipCache`;
  - per-stopper cutoffs, the verdict at prompt build, the pending verdict for re-adoption, the 30-minute idle bound and the collected-turn rules;
  - the `delivered` field, set only by a returned notice (N1), is kept for #374. #368 has no reader of it and no test for it;
  - the `rein_task` `deliveryContext` check, the #371 docs and the F6 verifier assertions.
- **New fail-open limit:** if a cancelled turn stalls before producing output, OpenClaw 11.13's stalled-turn recovery can continue the cancelled request with tools, through a dedicated recovery run or a guidance handoff to the same sender's next queued request. This is handled in the follow-up PR; the upstream request is [openclaw/openclaw#210257](https://github.com/openclaw/openclaw/issues/210257). Under `scope: "requester"` it affects only the stopper's own request.

Checks: 17:32–17:34 PST. `pnpm check` passed. `pnpm test`: 2230 tests, 2198 passed, 0 failed, 32 skipped. `pnpm verify:slack-task-loop` and `pnpm verify:director-acp` passed. `tests/stop-cutoff.test.mjs` now has 24 tests; the 9 recovery tests moved to #374.

**Owner decision on [#371](https://github.com/rein-protocol-foundation/nori-agent/issues/371) (2026-12-01 PST): keep the current configuration.** Production keeps 11.13's defaults (`channels.slack.historyLimit` 50, `contextVisibility: "all"`) as an accepted known risk.
- The original text of a refused message, and any non-member text in the channel or thread, can still reach later prompts through native room history. It arrives without the refusal notice.
- #368 closes only the transcript path.
- The upstream request (option D) is [openclaw/openclaw#210182](https://github.com/openclaw/openclaw/issues/210182).
- `config/slack-task-loop.example.json` keeps `historyLimit: 0` as the recommended stricter setting. Production deliberately keeps the default.
- This is a docs-only change; code, tests and the verifier are unchanged.

Remaining:
- live acceptance against the current configuration: a refused message never enters the transcript, and a queued change after `@Nori stop` is cancelled. It records the accepted room-history risk ([#371](https://github.com/rein-protocol-foundation/nori-agent/issues/371), [openclaw/openclaw#210182](https://github.com/openclaw/openclaw/issues/210182));
- the Director's upstream request, [openclaw/openclaw#210147](https://github.com/openclaw/openclaw/issues/210147) (Q4).

## December 1, 2026 (PST) · Development channel per-run budget (#376)

#376 (tracking #265), owner Claude Opus 5.5. **Merged, deployed and live; one acceptance item pending.** PR #377 merged as `6f555f3` at 19:26:22 PST and was deployed at 19:31:46 PST. The session override was written by a planned restart at 19:35:14–19:35:15 PST. See [acceptance evidence](acceptance-evidence.md#development-channel-per-run-budget-376--december-1-2026). Owner decision: the development channel `C0CD97XD6CA` gets its own per-run budget, and `main`'s global budget (30 tool calls / 1.5M prompt tokens / exec-read streak 20) is not raised. The owner revised the values before merge: the channel keeps only a token cap and every count limit is turned off.
- **Change:** rein-router `runBudget.sessions` adds overrides keyed by session-key prefix. A key matches exactly, or when followed by `:`, using the same rule as host-guard `exemptSessionKeys`. The longest prefix wins. Precedence per field is session > agent > defaults. See [Per-session overrides](../reference/unified-subscription-access.md#tool-call-ids-and-per-run-budget).
- **Off value:** `0` turns off each of the three count limits (`maxToolCalls`, `toolCallsAfterToolFrameworkError`, `maxConsecutiveExecRead`), with the same meaning in defaults, agent and session entries; `null` is rejected. `maxToolCalls` previously required at least 1. `toolCallsAfterToolFrameworkError: 0` previously meant "block the next tool call"; the live config never used it (read-only check, live sha `8dac86c3`, 12-01 PST). The token cap has no off value. Token-cap exhaustion still ends the run with `finalModelCalls`, then the local stop reply and the restart-resume hold.
- **Planned live value:** `agent:main:slack:channel:c0cd97xd6ca` → `maxPromptTokens` 20,000,000 and `0` for the three count limits. The cap is the run's summed prompt tokens, including cache reads. ACP/Codex usage is not counted and has no per-run protection. Other channels, Lark, cron and subagents keep `main`'s budget. Written by a planned restart (stop → write → start) from live sha `8dac86c3`, backup `runbudget-376-20261202T033514Z`. Baseline, token and wake checks passed.
- **Pending:** confirm that prompt tokens accumulate in the next real development-channel run. There was no real traffic during the slot.
- **Known limitation:** a subagent's parent session is visible only to the `subagent_*` lifecycle hooks in OpenClaw 2026.11.13, not to the `before_model_resolve`/`before_agent_run` context the budget's session key comes from. Subagents started from the development channel keep `main`'s budget.
- **Tests:** `tests/router-tool-call-guard.test.mjs` covers:
  - an exact key;
  - a thread key (prefix + `:`);
  - case-insensitive matching;
  - the longest prefix winning;
  - no match for `c0cd97xd6cax`, a shorter id, another channel or a subagent;
  - precedence in a real run, including a field falling back to the agent override;
  - ten validation rejects;
  - the longest prefix applying whole, with no field merge across prefixes;
  - Router Console publication keeping `sessions`;
  - `0` turning each count limit off at the defaults, agent and session layer, with 100+ consecutive `exec` calls after a schema error and the token cap, one final model call and the local stop still applying;
  - a lower layer turning a limit back on;
  - `null`, negative and fractional values, and a zero token cap, rejected at every layer;
  - the manifest and runtime ranges matching for every limit at every layer;
  - token-cap exhaustion (cache reads included) with all counts off still setting the restart-resume hold (`tests/restart-resume-holds.test.mjs`).
  A mutation check (removing each `0` guard) fails these tests. The pinned OpenClaw's `config validate` accepts the planned value and rejects `maxPromptTokens: 0` and `maxToolCalls: null`.
- **Review:** independent Opus 5.5 High review of the first version found nothing blocking; its low-severity doc and test points were fixed. A second independent review of the off-value change found nothing blocking; its test and doc points were fixed. Two points carry into deployment:
  - **Token counting:** with counts off, the token cap is the channel's only brake. After deploy, confirm that development-channel runs report growing prompt tokens.
  - **Rollback order:** remove `sessions` and the count-limit zeros before reverting the plugin, because a pre-#376 router rejects them.

## December 1, 2026 · Photon direct-message routing

Owner Codex. The community routing policy had no Photon origin. Enroll the allowlisted project in the gateway and router console after the code deploys. Verify a real sender receives a model response. Restore both configuration backups to withdraw the origin.

## December 1, 2026 (PST) · #264 test-channel follow-up and #369 diagnosis

#264 and #369 (tracking #265), owner Claude Opus 5.5. The owner asked for the skipped acceptance items to be redone in test-only channels.
- **Channels:** created `#nori-test-public` and `#nori-test-participation`, test accounts and Nori only. PR #364 (`cf75e51`) added them to the harness allowlist and accepts unmentioned probes in the participation channel.
- **Attempts:** both the hot-reload attempt (10:40) and the stop/write/start attempt (11:05) got no reply in the new channels, and both were rolled back.
- **Root cause (#369, closed):** `bot-disabled`, found in the gateway file log. Messages posted with the harness's user tokens count as bot messages, and those entries used `allowBots: false`. A diagnostic at 11:30 (explicit `allowBots: "mentions"`) confirmed the @mention path, then was rolled back.
- **Not a regression:** not caused by 11.13 and no real user was affected. All 20 channels showed no real-user messages in the reload windows.
- **Acceptance:** participation acceptance and the non-member case are recorded as skipped.
- **Runbook:** `oci-operations.md` now has a section on which config writes restart channel accounts, the planned-restart rule, the file-log drop reasons and the harness bot-message caveat.

## December 1, 2026 (PST) · Lark development opt-in: live attempt in rein-agent-test rolled back (#278, #367)

#278 / #367 (tracking #265), owner Claude Opus 5.5. **The live acceptance failed, and the change was rolled back. The owner has put #367 on hold.** The opt-in stays off in production. #278 itself is done: the #360 code is live with the opt-in off.

The owner asked for the opt-in in two internal groups: rein-agent-test (internal#3) and nori-development (internal#2). The current code supports one group, so the coordinator chose to open rein-agent-test first (plan A) and to add several-group support in #366. A read-only member check through the internal app found that both groups have only the one allowlisted admin, plus the bot. The owner later confirmed that "nori-development" is internal#2.

Plan A, in the coordinator's 10:15–10:35 PST slot:
- **10:15:10, pre-checks.** Token and wake checks passed, Magpie was idle, the live config sha was `ee87c4a5`, and production was at `c76afd4`.
- **10:15:20, write.**
  - The updater lock was held.
  - Backup (root-only): `/var/lib/nori-updater/config-backups/lark-dev-opt-in-278-20261201T181520Z`, holding `openclaw.json`, `candidate.json` and `rollback.sh`.
  - The deployed CLI generated the candidate. Native `config validate` passed, and the diff was exactly the six agreed changes.
  - The candidate was installed (sha `4efae36c`), followed by a restart. At startup the gateway rewrote the file; only the formatting changed.
- **Post-checks.**
  - All 14 plugins loaded, and both Lark accounts connected.
  - `assertLarkDevelopmentRuntime` and `assertRuntimeConfig` passed on the live config.
  - The digest of the other 26 groups stayed `71e4dfa5caa5408f`.
  - Native resolution: 52 of 54 sessions were unchanged.
- **10:17:29, acceptance (a) failed.** An @mention through the owner's Chrome asked Nori to delegate `uname -s && pwd` to the sandbox. The Router accepted `sessions_spawn` to `nori-development`, but OpenClaw 2026.11.13 refused it natively: "This sender may only start hidden helpers of the same agent." In `requester-tool-policy.ts:432`, any group tool allow list marks the requester as sender-restricted. `spawn-requester-policy.ts:9-12` then allows only hidden helpers of the same agent. Every other attempt was refused as designed (`exec`, `read`, `process`, an ACP spawn, and spawns with wrong parameters). Nothing ran on the host.
- **10:20:45, acceptance (b) passed.** An unmentioned message got no reply.
- **10:23:56, rollback.** `rollback.sh` restored the live config byte-for-byte (sha `ee87c4a5`). After the restart, all 14 plugins loaded, `larkDevelopmentGroup` was absent, and the other groups' digest was unchanged.
- **10:24, token and wake checks.** The token check passed: 953,589 tokens in 14 calls over 15 minutes, mostly the acceptance turn, with 0 prompts over 150k. The wake check was HEALTHY.

Follow-up:
- #367 tracks the fix. The recommended option 1 binds each development group directly to `nori-development` (a Feishu `match.peer` binding with `replyInThread`). A read-only check found that only `rein-router`'s Lark development code assumes Main.
- The owner put #367 on hold.
- #366 (several development groups) passed review and CI at `e092c4a` and is now a draft on hold.

Evidence: [acceptance evidence](acceptance-evidence.md#lark-development-opt-in-live-attempt--december-1-2026), #278 and #367.

Token usage (#278 thread, session cumulative, not this task's increment): input 62,935,123 / cache 62,934,593 (subset of input) / output 222,158 / total 63,157,281; as of 2026-12-01 10:58:14 PST, excluding the two reviewer child sessions and the final reply.

## December 1, 2026 (PST) · Counting #361 resend notices for the #363 observation week

#363 (refs #329, #296), owner Claude Opus 5.5. **PR open on `main` after #361 merged; not merged or deployed.** Collaborative steering was turned off in production at 09:46:53 PST, so #361's notice now covers only a requester steered into their own run.

Change:
- `plugins/rein-acp/steered-requests.mjs` logs one line per notice event: `rein_steered_notice {"event":"armed|sent|cancelled|expired|failed","run":…,"at":…,"reason":…}`. `run` is a 12-hex SHA-256 prefix of the run id, because an 11.13 completion-announce run id embeds a child session key (review finding).
  - Cancel reasons are `own_turn`, `batch` and `gateway_stop`; `expired` carries `max_wait`, and `failed` carries `send_error`.
  - Lines carry no user id, session key, channel or message text. The existing warning lines no longer name the sender either.
  - Logging only: behaviour is unchanged, and the existing #361 tests pass unchanged.
- New `scripts/steered-notice-report.mjs`: read-only. It reads the lines on stdin and prints daily counts in Los Angeles time, labelled PST or PDT (armed, sent, cancelled by reason, expired, failed), and totals. A marker line without a valid event is skipped and counted as malformed. It exits 0, or 2 on a usage error. The wrapper `~/.nori-hygiene/check-steered-notices.sh [days]`, in `slack-task-loop.md`, runs on the owner's Mac and reads the OCI journal over SSH with `sudo -n journalctl`; `NORI_REPO` defaults to `/home/ubuntu/rein-agent`. It is not installed by this PR.
- New `tests/steered-notice-log.test.mjs` (5 tests): each event is exactly one line, no line names an id, session key, channel or text, and the report runs on synthetic journal input (PST day boundary, PDT label, totals, skipped malformed lines, exit codes). Independent review (Claude Opus 5.5 High, 09:56 PST) requested the SSH wrapper fix; its non-blocking findings (hashed run id, tolerant report, PDT label) are also applied.

Checks (09:49–09:51 PST, OpenClaw v2026.11.13, pin `4325eea`, Node 24.16.0): `pnpm check` passed; `pnpm test` 2194 tests, 2162 passed, 0 failed, 32 skipped; `pnpm verify:slack-task-loop` passed.

## December 1, 2026 (PST) · Steered human requests on OpenClaw 2026.11.13 (#329)

#329 (refs #296), owner Claude Opus 5.5. **#361 merged 09:55:21 PST (`c76afd4`); the coordinator started the deploy. Live acceptance skipped:** during the #363 live check the requester's own correction almost always became a queued follow-up, because rein-router overrides the model to `general` and native steering then refuses with `model-fallback-changed`. A steered request is therefore very hard to reproduce live, and the notice rarely fires; CI and the native composition tests cover it.

Findings, from the 11.13 source at `v2026.11.13`:
- **When 11.13 steers.** With a run active in the session, a message is steered when all of these hold (the requester condition is lifted by `allowCollaborativeSteering`, which 11.13 defaults to `true`, as the third review found):
  - the resolved queue mode is `steer`. That is the default, resolved from inline, then session `queueMode`, then `messages.queue.byChannel`, then `messages.queue.mode` (`get-reply-run-admission.ts`);
  - it is not a room event or reset;
  - the Slack thread matches;
  - the sender's requester principal equals the active run's (`session-controller.message-join.ts`).

  Otherwise the message becomes a queued follow-up (`requester-mismatch` or authority/route changes), unless `allowCollaborativeSteering` is on. 11.13 turns it on by default (`src/config/defaults.ts`), and our config leaves it unset, so any member's message can be steered. The steering decision itself is made after dispatch (`runActiveReplySteer`).
- **What plugins see.** There is no `before_agent_run` and no new run. `message_received` fires at ingress for steered, queued and consumed messages alike. Background runs carry no sender in their hook context, so tool hooks show no requester sender and no per-message provenance. A steered message does reach `reply_dispatch`, which the current design observes.
- **No plugin-level prevention.** `before_dispatch` can only consume a message, `queueMode` is a reserved session key, and there is no steering hook. Only the host setting `messages.queue.byChannel.slack: "followup"` changes it, for every Slack message; that is an owner decision.

Decision (owner rule in effect until 09:00 PST; findings sent to the parent first): option 3, fail closed with a clear notice.
- Option 1 is not available to the plugin.
- Option 2 is unsafe, because a steered message and a message queued behind the run look the same while the run is active.

Change:
- New `plugins/rein-acp/steered-requests.mjs`. It records human Slack messages that reached agent dispatch in task-channel sessions, through a lowest-priority `reply_dispatch` observer. It also records each admitted controller run and whether it is a current trusted human turn. Background runs carry no sender on 11.13 (pinned in `verify-director-acp`).
- When task-loop (`rein_task` stop/change, ACP spawn) or continuation (`rein_continuation` begin/stop/change) refuses task control in a non-human run, and a person's message reached dispatch in that session after the run started, the refusal tells the model not to retry or report it.
- The notice is decided by session boundaries. If that person's own next turn reaches `before_agent_run`, admitted or refused, there is no notice. Otherwise, after the session has been idle for 30 s, Nori sends one notice through the host Slack adapter (no report metadata) to that thread: "<@U…> your message arrived while I was finishing a background update, so it wasn't handled. Please send it again." Without an idle window in 30 minutes, the notice is dropped and logged. A restart loses pending notices.
- Authority and membership checks are unchanged, and identity never comes from message text. `index.ts` shares `agent_end` and `gateway_stop` between continuation and the new module.

Checks (08:29–08:33 PST, OpenClaw v2026.11.13, pin `4325eea`, Node 24.16.0):
- `pnpm check` passed. `pnpm test`: 2172 tests, 2140 passed, 0 failed, 32 skipped.
- `tests/steered-requests.test.mjs` (new, 4 tests):
  - a steered stop is refused, then one notice goes to the right thread;
  - a queued message that gets its own human turn produces no notice;
  - no widening: child output without a human message, another sender, another channel/account/sender form, a message from before the run, and a human turn all keep the plain behaviour;
  - continuation refuses stop with the same guidance.
- The source-shape test for `message_received` registration was updated for the shared hook.
- `pnpm verify:plugin`, `pnpm verify:director-acp`, `pnpm verify:slack-task-loop` and `verify-acp-settlement.mjs --flow-store=sqlite --slack-report-restart` passed.
- No gateway-level steering scenario: the race depends on timing, and the fixture's Slack shim has no `chat.postMessage`.

Remaining: live acceptance (the task's requester sends "stop" while its completion turn runs and gets either a handled stop or the resend notice), and an owner decision on `messages.queue.byChannel.slack: "followup"`.

Review fixes (08:36–08:48 PST, independent review of `6594806`). Checks: `pnpm check` passed; `pnpm test` 2177 tests, 2145 passed, 0 failed, 32 skipped; `pnpm verify:plugin`, `pnpm verify:director-acp`, `pnpm verify:slack-task-loop` and `verify-acp-settlement.mjs --flow-store=sqlite --slack-report-restart` passed on 11.13.
- **B1.** The fixed 15 s timer is replaced by session boundaries, as described above. The person's turn cancels the notice even when it is refused at `before_agent_run`. New tests cover a follow-up that starts 40 s+ later behind relay turns, and a refused follow-up.
- **B2.** The notice goes through the host Slack adapter, not the managed-report `chat.postMessage` with `nori_task_report` metadata (decision under the owner's 01:22 rule).
- **N1.** `verify-director-acp` asserts that 11.13 relay and announce runs carry no sender. (Superseded: detection then used `message_received`; it now uses the `reply_dispatch` observer.)
- **N2.** Only a refused stop/change/spawn/begin leads to a notice.
- **N3.** Pending notices expire after 30 minutes, and `gateway_stop` cancels them.
- **N4.** A restart loses pending notices.
- **N5.** The registration test covers `observe` (superseded by `reachedDispatch`), `humanTurn`, `runStarted`, `runEnded`, `gateway_stop` and the adapter send. The timer tests advance time in order. The session-boundary guards were mutation-checked.
- **N6.** `wake-guard.mjs` is added to the package files, with a test that every relative module reachable from `index.ts` is listed.
- **N7.** The refusal text says "the task requester".

Second review fixes (08:50–09:04 PST, re-review of `3f04be5`, decision under the owner's 01:22 rule). Checks: `pnpm check` passed; `pnpm test` 2179 tests, 2147 passed, 0 failed, 32 skipped; `pnpm verify:plugin`, `pnpm verify:director-acp`, `pnpm verify:slack-task-loop` and `verify-acp-settlement.mjs --flow-store=sqlite --slack-report-restart` passed on 11.13. (Corrected in the third round: only `gateway_stop` had been registered twice, from `3f04be5`; the real host runs every handler, so only the test fixture was affected.)
- **F1.** `message_received` fires before `before_dispatch`/`reply_dispatch`, and 11.13 background runs never name a requester. Every sender seen during the run was therefore a candidate, including messages consumed without a turn (silent Slack participation, rein-run-stop). Candidates are now only the task's requesters, from rein-acp's own records: the sender of a current trusted human turn whose `sessions_spawn` was accepted in that session, and the `source.senderId` of the session's continuation Flows. New test: Bob and Carol chat (consumed, no turn) while Alice's steered stop is refused; only Alice gets a notice. A further test covers the case with no known requester, and recording at an accepted spawn. Removing the requester filter makes both fail.
- **N-a.** The comment and docs no longer imply that a run-named requester protects 11.13; protection now rests on the recorded requester.
- **N-b.** The model text says "A person's message arrived…".

Third review fixes (09:05–09:15 PST, review of `dc92b00`, coordinator decision (b)). Checks: `pnpm check` passed; `pnpm test` 2179 tests, 2147 passed, 0 failed, 32 skipped; `pnpm verify:plugin`, `pnpm verify:director-acp`, `pnpm verify:slack-task-loop` and `verify-acp-settlement.mjs --flow-store=sqlite --slack-report-restart` passed on 11.13.
- **B1.** 11.13 defaults `messages.queue.allowCollaborativeSteering` to `true`, so any member's message can be steered, and the requester lists from the second round are removed. A person is now a candidate when their human Slack message actually reached agent dispatch. A lowest-priority `reply_dispatch` observer (-1001, agent dispatch, never claims) records it. Source check at `v2026.11.13`:
  - fast abort and fast approval end in `prepareDispatchOperation`, before both dispatch hooks;
  - `before_dispatch`, then `reply_dispatch`, run in `chooseDispatchRoute`, each claiming in descending priority and stopping at the first claim. So rein-run-stop (`before_dispatch` 1000) and Slack participation (`reply_dispatch` 200, router fallback 199) consume messages before the observer;
  - participation runs in `reply_dispatch`, after `before_dispatch`. A `before_dispatch` observer would therefore have recorded silenced messages, which is why the observer is on `reply_dispatch` below them;
  - native and text slash commands reach dispatch but get no agent turn, so they are excluded by the host's `CommandTurn`/`CommandSource` and the SDK's `hasControlCommand`.

  Tests cover each consumer, and a steered non-requester (Bob's stop during Alice's announce) gets exactly one notice. A further test checks that the observer has the lowest `reply_dispatch` priority of every plugin in the repository. Removing the command exclusion makes tests fail.
- **N1.** Flow-source requesters are no longer used.
- **N2.** Records are memory-only and expire after an hour; pending notices expire after 30 minutes.
- **N3, correcting the second round's note.** On main, `after_tool_call` was registered once. Only `gateway_stop` was doubled, introduced at `3f04be5`. The real host appends and runs every handler, so nothing was dropped in production; only the test fixture, which keeps one handler per hook, was affected. `after_tool_call` and `message_received` are back to main's registrations, and `gateway_stop` is a single handler.

Fourth round (09:20–09:33 PST, after approval of `6fd1ec6`). Checks: `pnpm check` passed; `pnpm test` 2189 tests, 2157 passed, 0 failed, 32 skipped; `pnpm verify:plugin`, `pnpm verify:director-acp`, `pnpm verify:slack-task-loop` and `verify-acp-settlement.mjs --flow-store=sqlite --slack-report-restart` passed on 11.13.
- Rebased onto `origin/main` as one commit (the review rounds were squashed). The record conflicts kept both sides' entries.
- The reviewer confirmed in the 11.13 source that steering is decided after dispatch (`runActiveReplySteer`), so a steered message reaches the observer.
- **Mixed-sender batch.** 11.13 drains queued follow-ups from several senders as one collected turn with no sender (`queue/drain.ts` `resolveCollectedRun`). A `trigger: "user"` turn with no provenance and no sender now cancels every pending notice in its session, a fail-safe miss. This is tested and mutation-checked.
- An explicit `/steer <text>` is excluded as a command and gets no notice (fail-safe miss); this is documented.
- **`allowCollaborativeSteering: false` (#363).** Other senders are queued and cancel their own notice even when their turn is late or refused; the requester's steered request gets one notice. Both are tested. `collaborativeSteeringFallback: "reject"` would give a refused sender both the host refusal and the notice; this is not configured and is documented.
- **Native composition.** `tests/fixtures/router-split-composition-native.ts` now runs rein-acp's observer, registered with the priority and kinds read from `index.ts` and using the real handler, together with the real participation, router fallback and rein-run-stop logic on OpenClaw's hook runner. A participation-silenced message and `@Nori stop` never reach it; a mention does, and it runs last.
- Corrected in place: the stale statements about `allowCollaborativeSteering`, the requester carried by relay runs, the tool-hook requester and `message_received` detection; also the `verify-director-acp` comment.

## December 1, 2026 (PST) · rein-router split into routing, Slack participation and Slack scheduling (#264)

#264 (tracking #265), owner Claude Opus 5.5. **Merged, deployed and accepted.** PR #349 was squash-merged as `6050549` at 08:04:21 PST and deployed at 08:09:19 PST.

**What changed**
- `rein-router` now owns model routing only.
- `rein-slack-participation` owns `reply_dispatch` 200 and the evidence hooks.
- `rein-slack-scheduling` owns the wildcard membership gate and cron ingress at 110.
- **Shared resolvers:**
  - `@rein-protocol/slack-trust/host-config` now has two owners: development channels come from rein-router, scheduling channels from rein-slack-scheduling.
  - `@rein-protocol/router-config` resolves the console's paid-Jev switch and participation scopes.
- **Fail-closed fallbacks in rein-router:** `before_tool_call` 109, `before_agent_run` 109 and `reply_dispatch` 199. Each one stands down only when the owning gate recorded a pass in the same hook dispatch (`split-presence.mjs`).
- **Hot reload:** cross-plugin values are read on every call from `runtime.config.current()`, because a hot reload re-registers only plugins whose own entry changed.
- **Deprecated router fields:** `participation`, `participationPolicySource`, `trustedSlackChannels` and `scheduleInPublicChannels` stay accepted for rollback, and the fallbacks also read them.

**Checks**
- **CI on `759c43f`:** all green.
- **Local:** unit 2136/2136, `pnpm check`, boundaries, both native suites, `verify-router-split` (real loader with priorities), and the partnership and task-loop verifiers.
- `verify-sa-ops-cron` fails the same way on main. It is a known 11.13 issue and is not run in CI.

**Reviews**
- Four independent reviews (A, B, C, D). The blocking findings from A and B were fixed.
- C and D approved, and C2, D2, C3 and D3 re-approved `fe03c84`.
- Coordinator review: approve.
- The merge used the owner's one-time bypass of the review requirement, as for #340.

**Live config**
- Migrated before the merge under the updater lock at 07:43:36 PST. It was a hot plugin reload, not a restart.
- Backup: `/var/lib/nori-updater/config-backups/router-split-20261201T154307Z/`.
- Rollback: revert the code first, then restore the backup.

**Acceptance:** 08:10–08:13 PST; see [acceptance evidence](acceptance-evidence.md).
- **Pass:** hook table, Slack, Discord and Lark routing, participation scope, 👀 telemetry, token/wake.
- **Skipped:** the participation reply path (its only scope has real members) and schedule creation (native owner gate, as for #263).

**Operational rule:** the 199 fallback is decided when the router registers. If Slack or participation is first enabled by a hot reload on a host whose router started without either, restart the gateway or touch the rein-router entry.

**Follow-ups**
- Keep the per-thread cron restriction for in-flight runs after scheduling refuses all channels (review C3). Done in #356 (`1783a37`): it passed an independent review and green CI, and needs no live acceptance because it changes nothing while the live configuration passes.
- Remove the deprecated router fields: tracked in #354, not before 2026-12-02 08:10 PST.

Token usage for this task: input 128,885,537 / cache 128,884,839 (subset of input) / output 312,516 / total 129,198,053, as of 07:40 PST. This is the session total from the local Claude session record and excludes the review sub-agents and later calls.

## December 1, 2026 (PST) · #295 OpenClaw 2026.9.5 → v2026.11.13 and the recurring update process

#295 (tracking #265), owner Claude Opus 5.5. **Done.** Production has run OpenClaw v2026.11.13 (`4325eea`) since 02:02 PST. The evaluation report and the cutover record are comments on #295. The owner chose to upgrade immediately and skip the offline rehearsal (01:22 PST rule). Acceptance is in [acceptance evidence](acceptance-evidence.md#openclaw-v20261113-upgrade-295--december-1-2026).

Merged (PST):
- **Before the upgrade (Nov 30):** #301 (member introductions via the Discord plugin API, 23:39); #302 (both cron alert formats), #303 (rein-acp guards, ACP child detection, `user` parameter) and #304 (Skill Workshop off), 23:34.
- **Upgrade:** #317, 01:50 (`6c9a7d4`). It includes #314 and #316, the host-guard `dispatch_action` unwrap, and fixtures.
- **After the upgrade:**
  - #320 completion-check requests excluded from the verifier (02:51);
  - #322 Bailian probe (03:25);
  - #325 exec/read streak budget (03:26);
  - #327 routing probes wait per case (03:25);
  - #333 no Jev decision for completion follow-ups (03:52);
  - #334 restart-resume holds (04:32);
  - #336 streak counts `ls`; process polls are neutral (04:33);
  - #342 queued Slack follow-ups keep router authority (05:07);
  - #337 config generators write the 11.13 shape (05:08);
  - #338 `/opt/nori-lark-workspace` imported as `plugins/rein-lark-workspace` (05:08);
  - #346 ACP relay follow-ups and plugin wakes routed, unroutable ones silent (06:37).
- **Related, other owners:** #296 continuation off TaskFlow, #321 updater decisions and stale-controller report (#287), #323 runaway runbook, #345 shared packages (#263).

Cutover:
- **Before (00:37):** P3 under the updater lock: Slack and Discord `allowBots=false`, Discord streaming off. `healthTimeout` raised from 150 to 900 s.
- **Start-up (01:59–02:02):** state migration took 139.8 s; `cron_jobs` went from 19 to 13, removing the six `skill-collection-review` jobs. HTTP was ready at 02:02:04 with 18 plugins and 0 load failures.
- **After start-up (02:21):** P4 moved the host-guard and cron-alert-format load paths to the checkout. The config was migrated by 11.13 itself (heartbeat removed, `allowPromptModification`, skill-workshop plugin with mode off).
- **Live host changes (all backed up):**
  - `/opt/nori-lark-workspace/index.mjs:156` now accepts `dispatch_action`;
  - run budgets lowered after the 02:41 runaway (`main` 30 calls / 1.5M tokens; `nori-development` 80 / 4M, exec/read streak off);
  - `healthTimeout` set back to 300 s at 05:15:29 PST, after the new controller's first healthy release deploy.
- **Rollback material kept:** `previous-candidate-*`, the 01:33 snapshot, and `openclaw.json.pre-2026.11.13`. Note: 2026.9.5 will not start on the migrated state.

Recurring process: [Updating OpenClaw → Recurring updates](../runbooks/upstream.md#recurring-updates-295). Monthly bumps to the extended-stable line, with a per-bump diff report, a deploy checklist and a cost table.

Follow-ups:
- #319 item 1: the code was fixed by #324; #340 brought back a stale `continue-on-error` on `verify-director-acp`, which #355 removes.
- #329 and #330 (#296 area).
- #343: rein-lark-workspace passthrough and dispatcher aliases.
- Automating the upstream watch and `update-openclaw.mjs --extended-stable/--report` (#357).
- The 24-hour token comparison is due after 02:02 PST on December 2.

## December 1, 2026 (PST) · #296 close-out: continuation off Tasks/TaskFlow, live on OpenClaw 2026.11.13

#296 (tracking #265), owner Claude Opus 5.5. **Done.** Continuation no longer depends on the plugin Tasks/TaskFlow runtime and runs in production on OpenClaw v2026.11.13. Acceptance is in [acceptance evidence](acceptance-evidence.md#continuation-on-openclaw-20261113--december-1-2026).

Merged (PST):
- #300 adapters (23:50, Nov 30).
- #307 sqlite FlowStore (00:01). The live switch to `continuation.storage: "sqlite"` happened at 00:09, importing 13 native Flows.
- #314 native RunControl, model-performed cancel and `plugin` wakes, merged through #317, the 11.13 upgrade (01:50).
- #318 evidence backfill (04:06).
- #324 queued follow-up authorization (03:52).
- #328 Slack task-loop verifier on 11.13 and the restart-resume context cap (05:08).
- #351 stale review wakes kept silent (07:45).
- Docs: #315 and #323 (runaway and restart-resume runbook).

**Capability change** (owner-approved): without Tasks, the plugin cannot cancel a run. It records the stop intent, and the model calls the native `subagents cancel <runId>`; `before_tool_call` allows only that run. Upstream request: openclaw/openclaw#209813.

**Follow-ups:**
- #329: a request steered into a running turn is refused and left unanswered.
- #330: refused input stays in history; a queued follow-up can run after a stop; also check `deliveryContext.to`.
- #318's ACP evidence check runs at the next ACP acceptance.
- On the next OpenClaw bump, re-pin the failing-cancel verifier outcome.
- Repeated Gemini `provider-error`s get their own issue if they recur.

## December 1, 2026 (PST) · Lark development opt-in keeps each group's exact tool cap (#278)

#278 (tracking #265), owner Claude Opus 5.5. **Done.** PR #360 merged at 08:55:16 PST as `27880bd` and deployed at 09:00:41 PST; the post-deploy read-only check passed. By owner decision the opt-in stays off in production. This change only makes enabling it correct; the owner chooses whether and for which group.

Cause: the #255 opt-in assumed the original wildcard-only layout (`groups["*"].tools.allow` = the two status tools). The live gateway instead gives each of its 27 admitted groups its own exact `tools.allow`: the 17 internal groups also allow the out-of-repo `rein-lark-workspace` tools (`feishu_*`, `nori_lark_*`). `projectLarkDevelopmentGroups` refused that layout, `assertLarkDevelopmentRuntime` required every other group to allow exactly the status tools, and the tool hook blocked every non-status tool in every Lark group session.

Change (`plugins/rein-router/lark-development.mjs`):
- **Projection.** The per-group exact layout is accepted. The development group's existing list gains the 11 development tools (`sessions_spawn`, `sessions_yield`, `tool_describe` and the 8 worker tools); no other group's list changes. The wildcard layout is first projected onto each group with the same status-only cap, as before. A layout that cannot be preserved exactly is refused: a wildcard cap next to per-group caps, a missing group entry, `alsoAllow`, `deny`, tool groups or globs, or a group that already grants a development tool.
- **Runtime assertion.** Each admitted group must keep an exact plain-name cap; only the development group may hold the development tools, and it must hold all of them.
- **Tool hook.** It now gates exactly the development tools, in every Lark session. Every other tool, including the Lark workspace tools, stays under its group's native cap.
- **Review hardening from #255:**
  1. *Native deny for `main`:* not possible natively. A Lark-spawned child inherits its parent group's cap through `spawnedBy` (`resolveGroupToolPolicy`), so the worker tools must stay on the development group's cap, and OpenClaw has no per-agent group tool deny. Documented instead in `docs/agent/runbooks/lark-development.md`: disabling or failing to load the Router while the projected caps remain means restoring the previous config.
  2. *Console refresh with fallbacks:* Main's fallbacks may now be the Router's own `rein-magpie/*` ladder, which `assertRuntimeConfig` already pins to `fallbackRoutes` and the Router gates per attempt. A fallback to another provider is still refused. (On the live layout `validateRouterConfig` refuses global fallbacks next to scoped policies anyway.)
  3. *Compact dispatcher:* `dispatch_action` (11.13) and its `tool_call` alias must carry exactly `{ id, args }` (or `{ id }` for no arguments), with a plain id and an object `args`, in every Lark session, community groups included. This intentionally refuses other forms the dispatcher accepts there. The native dispatcher also reads `toolId`, `name`, `input`, dotted `args.*` keys and flattened arguments, and trims the selector.
  4. *Worker bound:* the candidate sets `nori-development.subagents` to `allowAgents: []` and `requireAgentId: true`, and refuses a non-empty list; the runtime assertion requires both. `requireAgentId` is needed because OpenClaw approves an implicit self-spawn before reading `allowAgents`. Native `maxSpawnDepth` exists only in `agents.defaults` and would also limit Slack Main, so the hook refuses `sessions_spawn` from a worker that a Lark turn started (depth 1).
  5. *`larkSource`:* the run keeps only the 10 host turn fields plus `inputProvenance.kind` and the chat and sender ids from `channelContext` (`larkSourceSnapshot`).

Checks (08:20–08:29 PST, OpenClaw v2026.11.13, pin `4325eea`, Node 26.13.1):
- `tests/lark-development.test.mjs`: 11 passed, 6 of them new. They cover the per-group layout (also with the pinned native Feishu resolver: the parent cap, child inheritance, and an unchanged cap for another internal and a community group), refusals and drift, the exact envelope for both dispatcher names, the leaf worker, the retained source fields, and a Console refresh with a fallback route.
- `node scripts/check.mjs`, `scripts/plugin-boundaries.mjs`, `pnpm verify:plugin` and `pnpm verify:router-split` passed. `pnpm test`: 2174 tests, 2142 passed, 0 failed, 32 skipped.
- **Read-only candidate from a copy of the live config** (on OCI, private temp directory, removed afterwards; the live config hash was unchanged). `configureLarkDevelopment(<copy>, internal#1)` succeeded and is idempotent, and the candidate passes `assertLarkDevelopmentRuntime`. 26 of 27 root caps are unchanged; internal#1 gains exactly the 11 development tools. With the deployed OpenClaw 2026.11.13 resolver, 52 of 54 Lark sessions (27 groups, plain and topic) resolve the same cap as live; the 2 changed sessions are internal#1's, with exactly those 11 additions, and the worker inherits them. Other changes in the candidate: `larkDevelopmentGroup`, the worker's empty `allowAgents` (review fix: plus `requireAgentId: true`), internal#1's account-level `requireMention: true` and delegation prompt, and an explicit `enabled: false` for internal#1 on the community account. See [acceptance evidence](acceptance-evidence.md#lark-development-opt-in-candidate--december-1-2026).

Independent review (Claude Opus 5.5, effort high): approve with nits; all five fixed. The worker is now natively a leaf (`requireAgentId`, checked with the pinned spawn policy); a Lark-started worker keeps only its own tools, not the group's inherited Lark workspace tools; `{ id }` is accepted; the envelope change and re-enabling after a partial disable are documented; tests added for each.

Post-deploy read-only check (09:01–09:02 PST, production `27880bd`, opt-in still off, no Lark message sent):
- All 14 plugins loaded after the 08:57:33 PST restart, including `rein-router` and `rein-lark-workspace`. There was no Lark development or router refusal; the only router warning is the expected #264 deprecated-config notice. Both Lark accounts connected over websocket.
- The live Feishu tool settings for all 27 groups match the pre-merge copy (redacted digest `acccd588e94fbd58` before and after).
- A candidate regenerated from a live-config copy with the deployed code gives the same result as before merge: 26 of 27 caps unchanged, internal#1 gains exactly the 11 development tools, 52 of 54 native sessions unchanged.
- `check-token-burn.sh 20` at 09:01 PST: OK, 391,735 tokens in 19 calls, 0 prompts over 150k, 0 non-200.

Details: [acceptance evidence](acceptance-evidence.md#lark-development-opt-in-candidate--december-1-2026) and the [#278 comment](https://github.com/rein-protocol-foundation/nori-agent/issues/278#issuecomment-7318642808).

Remaining: item 1 stays documented in the runbook rather than enforced natively (accepted by the coordinator). Enabling the opt-in, choosing the group and real-user acceptance wait for the owner.

Token usage (#278, session cumulative, not this task's increment): input 20,543,625 / cache 20,543,371 (subset of input) / output 110,597 / total 20,654,222; as of 2026-12-01 09:02:03 PST, excluding the reviewer child session and the final reply.

## December 1, 2026 (PST) · Silent stale continuation review wakes (#350)

#350 (refs #344, #296), owner Claude Opus 5.5. **PR open; not merged or deployed. Live re-acceptance pending.**

Cause: on 11.13 the `rein-continuation-review` wake, queued by `saveLifecycleFact` when the ACP run settled, ran at 06:47:18. That was after the completion turn had already reviewed the Flow and delivered its report at 06:45:33. Nothing rechecked the Flow, so the model restated the result, and it was posted again at 06:47:26.

The #299 guard (`reviewedReplySending`) cannot match that turn by design: it only cancels further output of the run that recorded the review, and the wake is a different run. On 11.13 the direct session-event dispatch runs `reply_payload_sending` with the wake's runId. A wake queued behind an active run is delivered through `routeReply` without one, so per-run cancellation cannot reach it there.

Why #306 (`reportedFollowUpSending`) also let it through is not established without production logs. From the source:
- 11.13 sends session-event replies through `message_sending` with `conversationId` = `channel:<id>`;
- it does not emit `message_received` for them, because `internalEventExecution` turns that off.

That points at the guard's own preconditions: another open Flow in the session without a report, or recent human activity or a human turn ending near the report. Both layers below cover this case without relying on #306.

Change:
- **Before dispatch.** The Waker keeps each wake's `SessionEventReceipt`, `contextKey` and Flow ids, and gains `cancelWakes({ sessionKey, contextKey, flowId })`. A continuation Flow write that settles the Flow withdraws that Flow's pending review wakes through `receipt.cancel()`. Settled means the Flow has its Slack report, or its latest attempt has a review whose phase is not `ready`/`prepared`. On 11.13 this aborts an occurrence the host has not started, and the admission record is released. A wake whose turn already started cannot be withdrawn and stays claimable.
- **At run time.** `wakeOf(runId)` reports the wake a `plugin` turn consumed. A review wake is marked stale only if all of these hold: every line of its prompt is one of our review-wake lines; the prompt names the record's Flows; and every Flow named in the prompt or the record is settled. A stale wake gets:
  - the prompt asks for exactly `NO_REPLY` with `toolsAllow: []`;
  - every tool call is blocked;
  - `reply_payload_sending` cancels that run's payloads where 11.13 passes its run id (direct dispatch only, not the queued `routeReply` path). The `message_sending` run-id check is future-proofing.

  There is no `before_agent_run` block, which would post "could not be sent". `index.ts` passes the stale turn's `toolsAllow` through.
- **Unchanged.** A review wake for a Flow that is not yet reviewed runs as before. The #282 rules (a completed Flow never wakes; a waiting Flow wakes at most once) and the #314/#317 admission rule (a `plugin` turn counts only by consuming our record) are unchanged.

Checks (06:55–06:58 PST, OpenClaw v2026.11.13, pin `4325eea`, Node 24.16.0):
- `pnpm check` passed. `pnpm test`: 2127 tests, 2095 passed, 0 failed, 32 skipped.
- New tests, each run against the taskflow, sqlite and native RunControl continuation suites:
  - the review in the completion turn withdraws the queued wake: exactly one delivery, and the wake is no longer admitted;
  - a wake that already started stays silent: `NO_REPLY` with no tools, every tool blocked, `reply_payload_sending` and `message_sending` cancelled, exactly one delivery, other runs unaffected;
  - a wake before any review still reviews and reports once.
- One Waker test covers `cancelWakes` and `wakeOf`.
- `pnpm verify:plugin`, `pnpm verify:slack-task-loop`, and `verify-acp-settlement.mjs --flow-store=sqlite` with and without `--slack-report-restart` passed.

Remaining: live re-acceptance (one real Codex delegation delivered exactly once, 0 router notices), and production logs to confirm which #306 precondition was missed.

Review fixes (07:00–07:11 PST, independent review of `88a93a8`). Checks: `pnpm check` passed; `pnpm test` 2137 tests, 2105 passed, 0 failed, 32 skipped; `pnpm verify:slack-task-loop` and `verify-acp-settlement.mjs --flow-store=sqlite --slack-report-restart` passed on 11.13.
- **Docs no longer overclaim the run-time layer.** On 11.13 `reply_payload_sending` carries the wake's run id only on the direct session-event dispatch, and `message_sending` carries it only inside a group-thread dispatch. A wake queued behind an active run is delivered through `routeReply` without a run id. On that path only the `NO_REPLY` prompt and the blocked tools apply, so withdrawal before dispatch is the main layer. The `message_sending` run-id check is kept and labelled as future-proofing.
- **Merged wakes.** A wake turn is silenced only if every Flow its prompt names, and every Flow in the consumed record, is settled. Without prompt text the turn fails open.
- **Settled is narrower.** A Flow counts as settled when it has a Slack report, or its latest attempt has a review whose phase is not `ready`/`prepared`. A `continue` review keeps its wake. A Flow the host ended without a review of its latest attempt is not silenced.
- **Logging.** A wake withdrawn by `cancelWakes` no longer logs "did not complete".
- **Tests added.** A merged wake naming an unreviewed Flow; the fail-open case; the `continue` case; two Flows in one session, where only Flow A's wake is withdrawn; withdrawn-wake logging. Each guard was mutation-checked: removing it makes a test fail.

Second review fixes (07:14–07:22 PST, re-review of `c906c96`). Checks: `pnpm check` passed; `pnpm test` 2146 tests, 2114 passed, 0 failed, 32 skipped; `pnpm verify:slack-task-loop` and `verify-acp-settlement.mjs --flow-store=sqlite --slack-report-restart` passed on 11.13.
- **Blocking: a terminal Flow with an older report is no longer settled.** `state.report` survives `delegate`. After a `continue` review, a later deadline stop would have counted as settled because of that older report, and its wake would have been withdrawn or silenced. The clause is removed. The new test (deadline stop after a `continue` review) fails with the old clause.
- **Two real Flows in one session.** Reviewing A withdraws only A's wake, and B's own wake runs normally. A host-merged turn naming reviewed A and unreviewed B is not silenced; that test fails if the guard is removed.
- **Strict prompt check.** A wake turn is silenced only if every non-blank prompt line is one of our review-wake lines. Any other text makes it run normally; that test fails if the check is relaxed.
- The entry above was corrected in place to the current settled definition.

## December 1, 2026 (PST) · #263 shared Slack trust and Foundation backend packages

#263 (tracking #265), owner Claude Opus 5.5. **Merged, deployed and accepted. #263 closed.**

**Change.** PR #345 was merged as `e5117b8` at 05:45:44 and deployed at 05:50:58. It adds two packages:
- `packages/slack-trust`, taken from rein-router: `slack-development`, `cron-ingress`, `scheduled-development` and `slack-queued-turn`.
- `packages/foundation-backend`, taken from rein-operations: `backend-config`, `-transport`, `-runtime`, `-db-adapter` and the foundation-db reader/writer.

All 10 files are 100% renames. Each package has explicit `exports`, and consumers declare it as a `workspace:*` dependency. The four reads of another plugin's configuration now go through one `host-config` resolver per package. They read the same `rein-router` / `rein-operations` entries, so live configuration needed no migration. `scripts/plugin-boundaries.mjs`, run by `pnpm check`, rejects four things:
- a cross-plugin import, by relative path or package name;
- a read of another plugin's `plugins.entries['<id>']`;
- an undeclared workspace package;
- an import that escapes a package.

Run against `fab4181`, it reports the 17 sites #263 listed.

**Checks**
- The full unit suite: 2109 tests, 0 failures, 32 skipped (the same skips as main).
- `verify:plugin`, `verify:director-acp`, `verify:slack-task-loop`, `verify:partnership-workflow` and `eval:subscriptions` all pass.
- Clean-clone proof of the production install path. `pnpm install --frozen-lockfile` gives relative workspace links. The real loader reports `imported=true status=loaded` for all five consumer plugins.
- CI `check` and `integration` are green on `b8002b0`.
- The independent Opus 5.5 High review approved with nits; findings 1–3 were fixed in `b8002b0`. The coordinator review approved.
- After deployment, the coordinator saw `loadFailedCount=0` and `registerFailedCount=0` for the consumer plugins, and no `ERR_MODULE_NOT_FOUND`.

**Live acceptance, 05:52–05:56:** three items passed, `/partnership` passed through its tool path, and cron was skipped. Details are in [acceptance evidence](acceptance-evidence.md#shared-slack-trust-and-foundation-backend-packages--december-1-2026). Token burn: 0 before, 1,578,067 over 15 minutes after, OK. Wake check HEALTHY.

**Owner follow-ups, recorded by the coordinator**
- No public Slack channel contains only test members.
- Test accounts are not native owners, so `automations` and `/partnership` cannot be accepted live with them.
- Nori described `partnership_unavailable` as "the partnership service is not enabled".

Token usage for this task: input 47,655,063 / cache 47,345,392 (subset of input) / output 121,510 / total 47,776,573, as of 05:56 PST, excluding the final reply. Source: this task's Claude Code transcript (Opus 5.5), main thread only. The delegated Opus 5.5 High review ran in its own T3 thread and is not included.

## December 1, 2026 (PST) · #282 closed: yielded ACP completions settle once

#282 and #285 (tracking #265), owner Claude Opus 5.5. **Closed: all acceptance items pass.**

**Item 2.** An ACP Codex completion now settles exactly once, including when the requester calls `sessions_yield` in the spawn turn.
- **Fix:** the OpenClaw v2026.11.13 upgrade, #317, which includes openclaw#159179.
- **Regression test:** PR #340, `pnpm verify:acp-yield-settle`, which runs in CI before the known-failing Director step. #340 was squash-merged as `04f97da` at 05:17 through the owner's GitHub web UI; the `gh` token lacks the `workflow` scope that a workflow-file change needs. The test:
  - runs ACP spawn, then `sessions_yield` (status `yielded`), then two Gateway restarts;
  - asserts one completion turn, one delivery, no replay, 0 settle failures and no pending `subagent_runs` settle;
  - **fails on 2026.9.5** (an extra `:yield-1` settle retry, `owner changed before settlement`) and passes on 11.13;
  - was approved by an independent review after three rounds.
- **Live acceptance:** at 05:02, a real Codex delegation in `#rein-agent-test`, sent as the owner through the Chrome bridge, had Nori spawn Codex and then call `sessions_yield`, which returned `yielded`. The result was delivered once at 05:04:40. Run `ee458593` settled with nothing pending. Cost: about 0.92M tokens. The first send at 05:00 was aborted by the browser agent on Slack's "not in channel" mention label, with nothing posted.
- **Restarts after the live run:**
  - the `5562866` deploy at 05:10:38;
  - the `04f97da` deploy at 05:20:07.

  Both were HEALTHY and OK on token burn, with no re-delivery and 0 `settle wake failed` / `owner changed`.

**Items 1 and 3** were done earlier: #284 and #291.

**New issue:** #344. On 11.13, rein-router refuses ACP parent-relay follow-ups and continuation review wakes, and posts about six "could not be sent" notices per run, at 0 tokens.

Token usage for this task: input 304,655,645 / cache 302,177,664 (subset of input) / output 504,911 / total 305,160,556, as of 05:25 PST, excluding the final reply. This is the session total since the #282 start on 11-30 18:22 PST, from the local Claude Code transcript, main thread plus subagents; it includes the 210.66M already reported in #308.

## December 1, 2026 (PST) · Failing-cancel ordering check in the Slack task-loop verifier (#328 CI)

#328 CI follow-up for #296/#319, owner Claude Opus 5.5. **Fix pushed to the PR; not merged or deployed.**

CI run 46640716642 failed at the check that the failing-cancel replacement starts only after the old backend turn settled. Cause: a verifier race, not a plugin bug. The fixture marked the evidence final right after the turn that accepted the replacement. The replacement's native backend start can land a few hundred ms later, so `findIndex` returned -1 and the comparison failed.

Local reproduction: 1 of 6 runs (04:07–04:10 PST). Timestamped evidence and a temporary log of `waitForRun` at confirmation showed the order, in ms from the failing run's start:
- backend cancel at 1414;
- backend settled at 2419;
- model's native cancel returned at 2531, so it waits for cleanup;
- confirming `rein_task change` at 2741, with `agent.wait`: `status: error`, `stopReason: rpc`;
- replacement accepted at 3178, backend start at 3390.

No replacement started before settlement.

Change: the fixture now waits for the replacement's native start before it finalizes evidence, and backend and tool events carry timestamps. The verifier pins the observed 11.13 outcome and drops the branch that accepted either result:
- the native cancel reports the settlement failure;
- the confirmation is `cancelled`, settled, with a replacement allowed;
- the replacement exists;
- the old turn's settlement precedes the cancel result, the confirmation and the replacement start, by both index and timestamp.

It also prints the outcome. No plugin code changed.

## December 1, 2026 (PST) · Slack task-loop verifier on OpenClaw 2026.11.13 (#319 item 2) and restart-resume context cap

#319 item 2, plus a #296 addition, owner Claude Opus 5.5. **PR #328 open on `main`; not merged or deployed.** Item 1 (#324) merged at 03:52 PST.

Finding: no plugin bug caused the "original research delivery" deadline. The verifier's scripted model did not understand 11.13's model input:
- host context comes as separate `OpenClaw runtime context:` user messages;
- refused channel messages are stored as they arrive and merge into the current user message;
- completions are paired with an untagged `[Inter-session message]` stub;
- after a user turn with tool work, 11.13 asks once whether anything can still advance (`openclaw.plan-completion-check`), and the reply to that check replaces the turn's earlier answer.

The decoder handles all four now, and the scripted model restates its answer for the check. RunControl, continuation and task-loop are unchanged.

Scenario ports to the 11.13 model-cancel flow:
- **Research stop/change and the ACP change.** `rein_task` first answers `cancellation_pending`/`model_cancel_required`. The scripted model calls `subagents` with `action: "cancel"` and only that `runId`, then calls the same `rein_task` action again. The verifier checks the real native result (`killed: true`), the settled confirmation and the single replacement. Foreign sessions' cancels remain `forbidden`.
- **Pending ACP change.** This scenario stops before the cancel, so it still proves that a pending cancellation starts no replacement. The settled change issues the cancel. The native cancel waits for ACP cleanup; a cleanup that never finishes blocks that tool call. The old run's completion then usually arrives inside that human turn. The verifier accepts either a standalone cancelled report or that injected completion with a cancelled/no-result status.
- **Failing ACP cancel.** The backend refuses, and its cleanup then ends. Native reports `Subagent execution settlement failed`, and the run ends cancelled. A replacement is allowed only on observed settlement, and the verifier checks that it launches after the old backend turn settled. On 2026.9.5 the scenario still ends `cancellation_failed`.
- **Partial evidence.** A running native run has no progress summary, so partial evidence is asserted on the settled change.
- **Timing.** Each fixture message waits for an idle session and for its own turn. Replies sent through outbound delivery keep their request. One redelivery is allowed when 11.13 refuses a message because steering authority changed during preparation, in which case nothing was admitted.
- **Refused messages** stay visible as history in that session, next to the host's refusal notice. The existing current-request assertion is unchanged, and a new assertion checks that the refusal notice accompanies every such history.
- `continue-on-error` is removed for the step.

Wake guard (#296 addition, decision under the owner rule that started at 01:22 PST): 11.13 resumes a run interrupted by a gateway restart as an `internal_system` session event from `restart` (`src/gateway/session-restart-resume.ts`). `wake-guard.mjs` now applies the #291 context cap to it, because a resumed runaway turn should still hit the cap. This adds the block only: the turn is not a background wake and gets no admission or continuation authority. 2026.9.5's `main-session-restart` keeps passing.

Follow-up for #296, not fixed here: 11.13 can steer a human message into an active completion announce or relay run instead of starting a new run. The task-loop verifier reproduced this once in about 8 runs. Task control in that run is refused, because it runs under the announce's non-human admission. This fails closed, but the request goes unserved. A fix needs the steered message's requester at tool time.

Checks (03:02–03:16 PST, pinned v2026.11.13 build, Node 24.16.0):
- `pnpm check` passed.
- `pnpm test`: 1984 tests, 1952 passed, 0 failed, 32 skipped.
- New: three decoder tests and a restart-resume wake-guard test.
- `pnpm verify:slack-task-loop` passed four of four times with the final fixture (03:14–03:15). Earlier fixture versions passed three times (03:02, and 03:03 twice) and failed twice (03:07, 03:11) on the steering race above, which the fixture now waits out.
- `pnpm verify:plugin` and `pnpm verify:director-acp` passed.
- `verify-acp-settlement.mjs --flow-store=sqlite` and `--flow-store=sqlite --slack-report-restart` passed.
- `--reject-completion-thread` still fails with the documented channel-level delivery gap.

Rebase onto #334 (04:34 PST): #334's rein-router restart-resume hold (priority 300) and this wake context cap (rein-acp, priority 200) are separate `before_agent_run` gates on the same `internal_system`/`restart` turns. OpenClaw runs them highest priority first, and the first block wins. A held session is blocked by the hold. Once the hold is consumed, an oversized resume is still capped. `tests/restart-resume-gates.test.mjs` covers this, including that both plugins recognize the same turns and that the registered priorities and guard order match the source. CI re-runs on the rebased head.

## December 1, 2026 (PST) · Docs-only merges skip the build and restart

#287 (tracking #265), owner Claude Opus 5.5. **PR open; installing the controller on OCI and the live docs-only acceptance are pending and go through the #265 coordinator.**

Diagnosis (read-only on OCI, December 1, 02:05–02:25 PST):
- The repo logic was correct, but the server never ran it. `/opt/nori-updater/nori-update.py` is the November 6 install (#42). It has no `documentation_only`, which came in `5dca520` on November 14. The controller lives outside the checkout, so merging that change never installed it; the runbook said so, and the install step was never done.
- On November 30 at 18:26:31 PST the old controller built `7501adc` (diff from `f91b553`: three `docs/agent/**/*.md` files) and stopped and started `nori-slack` at 18:28:51–18:28:57 PST. The `/tmp/qr281/run.sh` started at 18:27:36 PST waited on `update.lock` and did not cause the restart.
- `git fetch` of a later SHA into the live shallow checkout keeps the ancestry proof (`merge-base --is-ancestor`), including for `--no-ff` merge commits. Reproduced with a local shallow clone.
- The `nori-report` failure (18:29:54 PST, then every minute; 467 attempts by 02:22 PST) is unrelated to the docs check. PR #283's summary is 2000 code points but 2001 UTF-16 units, because the reporter truncates with Python slices and the backend's zod `max(2000)` counts JavaScript length. The backend returns HTTP 400 before it stores anything, so the stuck report can be clipped safely.

Change:
- `deploy/nori-update.py`: every new main logs `{"decision": …}` with mode (`documentation_sync` / `release`), base, target, `runtimeRevision`, reason, and up to 10 blocking paths. The `building` status keeps the base, reason and paths. Every status write compares the installed controller files with the deployed checkout's `deploy/` copies and adds `controllerDrift.stale` when they differ.
- `deploy/nori-report.py`: titles, summaries and commit subjects are clipped by UTF-16 units. A queued payload over a limit is clipped once before sending.
- Runbooks `auto-update-zh.md` and `updater-recovery-zh.md` describe the decision log, the drift field and the clipping.

Checks (December 1, 02:25 PST): `python3 -B -m unittest discover -s tests/fixtures -p 'nori_*tests.py'` ran 90 tests, all passing. The new tests run against real Git with a shallow live clone: a docs-only `--no-ff` merge syncs with no build, stop/start or report; a merge that changes code builds and names `scripts/runtime.py`; a docs merge after an undeployed code merge still builds; a `vendor/openclaw` pointer change builds; drift is reported and clears. The reporter clip ran read-only on the stuck OCI payload `a60b6551`: the summary drops to 2000 units and the title is unchanged.

Independent review (Codex GPT-6.2 Astra High, December 1, 02:36 PST) found three issues; all fixed by 02:40 PST:
- `diff.ignoreSubmodules=all` or a `.gitmodules` `ignore` setting could hide a `vendor/openclaw` pointer change. The diff now passes `--ignore-submodules=none`. The new test starts the live checkout at the old pin with `ignore = all` set, merges a new pin with `--no-ff`, and requires a build; it fails without the flag. The live checkout on OCI has no ignore setting (checked read-only).
- The drift check now reads only regular, non-symlink files, compares sizes first, and bounds reads to the installed file's size. A status write never fails because of it, including during rollback.
- The drift check separates `stale`, `missing` (the reporter is required when reporting is enabled) and `unreadable`. Its `action` is either a reinstall or an inspection. An absent checkout is not reported.
- A re-check review at 02:39 PST found two more gaps, fixed at 02:40 PST (`d5a9139`). A third review (Claude Opus 5.5 High, 02:47 PST) confirmed both fixes; its test-strength notes were addressed: the FIFO race now runs through `controller_drift` in a child process with a timeout, and the read bound is asserted directly. A file swapped for a FIFO between `lstat` and `open` could block; reads now use `O_NOFOLLOW | O_NONBLOCK` and check the opened descriptor. A required reporter missing from both locations, or any unreadable source, now asks for inspection instead of a reinstall.
- After the fixes, the fixture suite ran 97 tests, all passing, and `node scripts/check.mjs` passed.

Post-merge (December 1, PST). #321 merged as `2479f44` and was deployed with #334 and #336 as `bcd2fdf`. This was the old controller's last full deployment; it ended at 04:38:05.
- **Step 1, 04:38:53.** Installed `nori-update.py` (`72e05a76…`) and `nori-report.py` (`83c9df5d…`) into `/opt/nori-updater` under `flock` on `update.lock`. The install checks were: no transaction, status `updated` at `bcd2fdf`, a clean checkout at `bcd2fdf`, and file hashes equal to git. `nori_storage.py` and `nori-webhook.py` were already identical. The backup is in `/opt/nori-updater/before-287-20261201/`. Rollback reinstalls those two files under the same lock and needs no restart. Nothing restarted (`nori-slack` stayed PID 1838104), and `check-token-burn.sh 15` was OK with 0 tokens. The first attempt stopped before making changes: the live checkout is shallow, so it could not prove `2479f44` as an ancestor. The script now checks the exact SHA and file hashes instead.
- **Step 2.** The installed controller's `controller_drift` against the live checkout returned `{}` (read-only). Report `a60b6551` was delivered at 04:39:53. The `bcd2fdf` report `af7b90b2` had the same 2001-unit summary problem (PR #334) and was delivered at 04:39:55. Both went out on the reporter's first run after the install.
- **Step 3.** This record is itself the live docs-only merge. Acceptance means the journal shows `"decision": {"mode": "documentation_sync"}` and the status `source_synced`, and that `nori-slack` keeps its PID and `ActiveEnterTimestamp`. The result is recorded in the follow-up note on #287.

Original plan: after review and merge, with the coordinator's go-ahead and no active transaction, back up `/opt/nori-updater` and install `nori-update.py`, `nori_storage.py` and `nori-report.py` from the deployed checkout under `update.lock`. Then confirm that `status.json` has no `controllerDrift` and the pending report `a60b6551` delivers. Do one live docs-only merge and check the journal for `"mode": "documentation_sync"` and no `nori-slack` stop. Keep main frozen until #282's fix is deployed.

## December 1, 2026 (PST) · Queued Slack follow-ups on OpenClaw 2026.11.13 (#319 item 1, #296 production block)

#319 item 1 and the #296 production follow-up refusal, owner Claude Opus 5.5. **PR open; not merged or deployed.** #319 item 2 (Slack task-loop verifier) follows in a separate PR. Item 3 (Bailian probe) is not part of this work.

Finding: the issue described the ACP progress relay turn (`trigger: "event"`, `internal_system`/`task`) as the refused turn. It is not refused. On 11.13 the relay comes from `startAcpSpawnParentStreamRelay` (`src/agents/subagents/spawn/acp-spawn-parent-stream.ts`) through `enqueueSessionEvent({ source: "task" })`. Only host code can use that source, because plugin session events are forced to `plugin`. The Director already passes such a turn as report-only: `toolsAllow: []`, and no tool call can succeed because the turn holds no admitted run. That matches 9.5. The refused turn is the requester's **next human message**. It arrives while the relay turn runs, so 11.13 queues it and runs it later as a follow-up. The same happens when steering is refused with `model-fallback-changed`, which is the production case at 02:39–02:44 PST. The follow-up's `before_agent_run` ctx, captured on the 11.13 gateway:
- unchanged: `trigger: "user"`, no `inputProvenance`, same `senderId`, `messageProvider`/`channel`/`accountId`, and the same `requester` in `before_tool_call`;
- changed: `chatId` is the lowercased session-key peer including `:thread:<ts>` (for example `cfixture1:thread:1000.001`), and `channelContext` has no `chat`.

The Slack channel selector therefore saw no native channel ID. Effects:
- the Director refused the turn;
- task-loop classified it as outside the task channel ("Task control requires a current trusted Slack request");
- continuation did not register it as human ("A current authorized continuation turn is required").

Change:
- `normalizeQueuedSlackTurn` (`plugins/rein-acp/runtime.mjs`, moved from task-loop) maps that exact shape to the configured channel ID. It applies only to a human turn (`trigger: "user"`, no or `external_user` provenance, Slack provider, configured agent and account), and only when the session key is exactly `agent:<agent>:slack:channel:<lowercased id>[:thread:<ts>]` and any `chat.id` that is present agrees. It only names the channel: `authorize()` still rechecks current membership, and `internal_system`/event turns are never renamed.
- Task-loop and continuation now apply it to every task channel (`normalizeQueuedTaskTurn`); before, only the additional development channels were covered. The Director applies it to its one channel.
- `verify-director-acp` uses native Slack channel session keys, accepts 11.13's `subagents list` shape for the exact accepted run, and reads the child's end from its settled native lifecycle event. 11.13 does not deliver `subagent_progress` `ended` for this ACP child to plugins, and no `subagent_ended` arrived either. The verifier also asserts that the relay turn ran without tool calls. `continue-on-error` is removed for that CI step.

Decision taken under the owner rule in effect until 09:00 PST: keep the relay turn's existing report-only admission rather than add a child-match rule. The relay already has no tool authority, which is the 9.5 equivalent. Tightening it would only add refusal notices to report-only progress, and it is not what failed.

Checks (02:43–02:53 PST, OpenClaw v2026.11.13 build of the pinned submodule, Node 24.16.0, pnpm 12.15.0):
- `pnpm check` passed. `pnpm test`: 1980 tests, 1948 passed, 0 failed, 32 skipped (the existing native-mode skips).
- New tests: the Director queued follow-up, plus a task-loop and a continuation test that replay the captured 11.13 follow-up ctx (raw refused, normalized admitted, membership revocation refused, relay never renamed).
- `pnpm verify:plugin` and `pnpm verify:director-acp` passed (`verify:director-acp` also passed three times in a row during development).
- `verify-acp-settlement.mjs`: `--flow-store=sqlite` and `--flow-store=sqlite --slack-report-restart` passed with `runControl: "native"`. The default mode stops with its designed message: "This OpenClaw has no native Tasks; run with --flow-store=sqlite".
- `pnpm verify:slack-task-loop` still fails on 11.13 (#319 item 2, separate PR). Its CI step keeps `continue-on-error`.

Remaining: deploy and run a real Slack acceptance with a second message during an active run; #319 item 2.

## November 30, 2026 (PST) · Channel sessions stop exploring the host

#310 (tracking #265, found in the third #275 retest), owner Claude Opus 5.5. **Deployed and live acceptance passed.** PR #312 was merged as `85fd828` at 03:26 PST on December 1 and deployed in main `b83c323` at 03:29 PST; see the [acceptance evidence](acceptance-evidence.md#channel-read-boundary--december-1-2026).

Cause: at 23:08 PST a harmless Super Agent request in `#rein-agent-test` (list the Mondays of February 2027) led the `main` agent to make about 25 `exec`/`read` calls before starting the task, using 2.39M tokens. It grepped `/home/ubuntu` for an earlier thread's ts, read `plugins/rein-acp/continuation.mjs`, listed `runtime/openclaw/state`, and copied the production state database to `/tmp` to query it (the main thread shredded the copy). Non-development Slack channels bind to `main`, which runs with `sandbox.mode: off`, the `full` tool profile and gateway `exec`, so nothing stopped it. A secret scan found no credential values in any transcript.

Change:
- Guidance: the trusted Slack operations template, the `nori-task-loop` skill and `workspace/AGENTS.md` now say that a refused authorization check or tool call is reported to the user with its stated reason, not investigated with exec or read (main-thread request after the #296 acceptance runaway: about 50 tool calls and 5M tokens reading production code after a refusal). They also say to do the task asked and not to search the host or read Nori's runtime state, session databases, logs, credentials or plugin source outside an operator's explicit diagnostics request in the development channel.
- Boundary (owner decision, 2026-11-30 PST: exempt the development channel and the operator main session): `rein-host-guard` gains an optional `readProtection` block. Outside the exempt session keys it refuses file tools, `apply_patch` and `exec`/`process`/`terminal` arguments that name protected runtime state, credentials or plugin source, plus tree walks over their ancestors. The exact policy, its limits and the v2026.11.13 check are in the [host access runbook](../runbooks/trusted-slack-host-access.md#channel-read-boundary-for-runtime-state-and-credentials).

Checks:
- `tests/host-guard-read.test.mjs` (80 tests) replays the incident's commands with synthetic paths and covers variants (wildcards, braces, quotes, git, environment dumps), existing project folders, allowed skill commands, exempt and fail-closed session keys and the legacy deletion-only mode. `tests/trusted-slack-guidance.test.mjs` pins the new guidance.
- Independent Claude Opus 5.5 High reviews, nine rounds (2026-11-30 to 2026-12-01 PST): each round's findings (false positives on project folders and git writes, glob/brace/quote/git/environment bypasses, regex backtracking and memory or time blow-ups on large scripts, deploy-doc accuracy) were fixed with tests. `tests/host-guard-read.test.mjs` includes timing tests for those inputs (limits ×4 on CI runners, which ran the deep-workdir case about five times slower than a laptop), and the reviewers' 1 MB benchmark sets (repeated and distinct operands, deep relative paths, brace groups across all four spellings, cd and git -C chains, deep and huge workdirs) found no hook call over 0.2 s, and real 13- to 117-level workdirs with 1 MB of distinct deep `rm`, `cat` or `git -C` operands stay under 0.65 s and about 60 MB of heap growth, on an Apple M-series laptop (the relative-path budget is charged by path length, so a 4,000-character workdir also stays under about 0.35 s in the ninth reviewer's simulated Linux filesystem); production CPUs may be slower.
- Read-only dry run on OCI: the guard module was evaluated against the real checkout paths without running any command; every incident command was refused and the skill scripts, media searches, `git status`/`commit`/`push` and the development-channel exemption were allowed.
- Full local suite: no new failures against `21ae978`; the 61 local failures are the same unbuilt-upstream and missing-package failures on both trees. CI runs the full suite against built upstream.

Live configuration, December 1 PST, under the updater lock: `readProtection` added at 03:35:20 (validated with native `config validate`, hot-reloaded as a plugin replacement) and the Slack guidance installed at 03:36:03 (only the `*` and development-channel prompts changed). No gateway restart was needed. Remaining: PR #335 brings `workspace/AGENTS.md` back under OpenClaw's 20,000-character bootstrap limit; the new lines had pushed it to 20,229 and the end of the trusted Slack section was truncated.

## December 1, 2026 (PST) · Channel participants can stop their thread's run

#309 (tracking #265, found in the third #275 retest), owner Claude Opus 5.5. **Deployed; live acceptance passed.** PR #313 adds the opt-in `rein-run-stop` plugin. The coordinator merged it as `3113604` at 03:06:38 PST, and the updater deployed it at 03:09 PST on v2026.11.13. I enabled it in live config at 03:12:27 PST under `update.lock` (hot reload, no restart). In the live test the test account's `@Nori stop` aborted the run 2.1 s after it was posted, with no model call afterwards. See the [acceptance evidence](acceptance-evidence.md#participant-stop-on-rein-run-stop--december-1-2026). Upstream report: openclaw/openclaw#209882. See [run stop](../reference/run-stop.md).

Cause: in `#rein-agent-test` on November 30 at 23:10:56 PST, the test account sent "@Nori stop" during a run. OpenClaw strips the mention and matches the stop word, but native fast abort only acts for senders in `commands.allowFrom`. Production lists only the owner, so the message was handled as an ordinary turn, waited behind the run (about 25 more tool calls, token-burn ALERT) and was answered at 23:14:19 PST. Rein Router participation and trusted-channel handling are not involved. v2026.11.13 keeps the same gate. Widening `commands.allowFrom` would also grant `/model`, `/export-session`, `/subagents` and other commands, so it was not used.

Change: a `before_dispatch` hook handles native stop words from admitted participants in group and channel threads. It does three things without a model turn:
- cancels the session's open `subagent`/`acp` tasks;
- answers "⚙️ Stopping the current run.";
- aborts the session's active run through `abortAgentHarnessRun` once that acknowledgement is sent, or after a 1 s fallback. While a run is active, native dispatch ties the stop message's own reply to that run's abort signal.

Owners keep native fast abort. DMs are excluded.

Checks:
- `tests/run-stop.test.mjs` with its native fixture, on OpenClaw's real `dispatchReplyFromConfig`:
  - Reproduces #309 without the plugin.
  - The owner aborts natively in 3–9 ms.
  - A participant's `stop`, `停止`, `Stop!` and `please stop` each abort in about 1 s, with no worker call and the acknowledgement delivered, including after a 600 ms task read.
  - A DM stop and non-trigger text are left to native dispatch.
- Full local suite against built upstream `4a11f89e`: 1746 tests, 1740 passed, 0 failed. `scripts/check.mjs` passed.
- The real loader registers `before_dispatch` (priority 1000) and `message_sent`.
- An independent Opus 5.5 High review raised 2 high and 3 medium findings. All were fixed in PR #313 before merge.

Remaining:
- On 11.13 the plugin cannot cancel child agents started from the thread (`api.runtime.tasks` was removed). The owner's native stop still covers them. Upstream openclaw/openclaw#209882 would let participants do this natively.
- The native fixture runs on both 2026.9.5 and v2026.11.13.

## December 1, 2026 (PST) · Native RunControl for OpenClaw without native Tasks

#296 PR-3 (tracking #265), owner Claude Opus 5.5. **PR open; deployment and the OpenClaw pin bump (#295) pending.** Builds on PR-1's adapters and PR-2's sqlite FlowStore. On 2026.9.5 (native Tasks present) behaviour is unchanged.

Change: OpenClaw v2026.11.5 removed `api.runtime.tasks` and `system.requestHeartbeat`. Without native Tasks, the RunControl calls in task-loop admission, `rein_task` and `rein_continuation` threw TypeErrors. `index.ts` now feature-detects `api.runtime.tasks` and selects a native RunControl when it is absent:
- a spawn ledger (`spawns` table in `continuation.sqlite`) records accepted `sessions_spawn` receipts from `after_tool_call`;
- run status comes from `subagent.waitForRun` and settled lifecycle facts, with conservative mapping; the first terminal observation is saved;
- `cancel()` returns `model_cancel_required` without throwing. The Flow stays `cancellation_pending`, and the model cancels with the native `subagents` tool (`action: "cancel"`, `runId`). `before_tool_call` allows exactly that run while its stop is pending. This is the capability downgrade the owner accepted; a plugin cancel API is requested in openclaw/openclaw#209813;
- a `plugin` session-event wake is admitted like `background-task`, including by the #291 wake guard.
Also in this PR: a sqlite import row that SQLite refuses counts as malformed instead of aborting the import; an empty owner inventory logs the import as a warning; the verifiers and fixtures feature-detect native Tasks. Details and known differences are in [task continuation](../reference/task-continuation.md#native-runcontrol-without-native-tasks).

Checks (November 30, 23:55 – December 1, 00:15 PST, 9.5 against built upstream `4a11f89e`):
- Full local suite: 1903 passed, 0 failed, 40 skipped (the 8 existing skips plus the 32 native-mode skips below). `pnpm check` passed. No existing test assertion was changed.
- `tests/run-control-native.test.mjs` (new, 11 tests): ledger persistence across restart, owner isolation, `waitForRun` mapping, early lifecycle facts, non-throwing cancel, the exact-runId allowance in continuation and task-loop, `rein_task` stop/change, `plugin` provenance admission, and plugin selection without `api.runtime.tasks`.
- `tests/task-continuation-native.test.mjs` runs the continuation suite on sqlite plus the native RunControl: 55 passed, 32 skipped with a reason each. 30 depend on 9.5-only facts (task records, plugin cancel, distinct task ids, races injected into the Tasks binding); 2 are the existing sqlite projection skips.
- `node scripts/verify-acp-settlement.mjs` passed on 9.5 in seven modes: default, `--flow-store=sqlite`, `--slack-report-restart`, sqlite + restart, `--flow-store=import --slack-report-restart`, `--blocked-artifact`, sqlite + blocked. The first default run of the night failed once with only a Node trailer while other tests were competing for CPU; its two reruns passed.
- `pnpm verify:plugin`, `pnpm verify:slack-task-loop` and `pnpm verify:director-acp` passed on the real pinned gateway.

Real v2026.11.13 (scratch checkout of tag `v2026.11.13`, commit `4325eea`, pnpm 12.15.0; repo pin and submodule untouched):
- `verify-acp-settlement.mjs` with `REIN_TEST_OPENCLAW` passed with `runControl: "native"` in `--flow-store=sqlite`, `--flow-store=sqlite --slack-report-restart` and `--flow-store=sqlite --blocked-artifact`: settlement `native_acp_lifecycle`, one child execution, and the #275 Slack receipt recovered across two gateway starts. The config lines #295 owns (`agents.defaults.heartbeat`, `allowPromptInjection` → `allowPromptModification`) were patched in a local copy only.
- Real 11.13 `agent.wait` for a finished ACP run: `{status: "ok", stopReason: "end_turn", endedAt, terminalReply}` with no liveness field.
- The real `rein-acp` entry, loaded by 11.13 `plugins inspect --runtime`: imported, both tools and all ten hooks registered, no diagnostics.
- Known 11.13 difference: an ACP reply such as "Permission denied" now ends as a clean `ok`. 9.5 classified it as blocked on its task record. Only the reviewer's verdict remains, and the verifier asserts this per backend.

Review fixes (December 1, 00:14–00:25 PST, rebased on main after #307 merged):
- **Plugin wakes are bound to our own wakes.** 11.13 marks every plugin session event `plugin`, including Slack button clicks and modals. The Waker records each wake it issues for 5 minutes, and a `plugin` turn counts as a native wake only by consuming one such record. Continuation, task-loop (both places) and the wake guard use it. `background-task` is unchanged.
- **Runs started under 9.5.** On the native backend, an ACP attempt pinned to an old Task id resolves by run id, and the attempt's own receipt is adopted into the ledger when no row exists. The reference adds a cutover step: drain or stop non-terminal Flows before the bump.
- **`rein_task` on an ended run.** Stop/change no longer loop on a run that already ended. A second `change` stays refused on 9.5.
- **Deadline exit.** A stop whose run has no `agent.wait` record ends as `outcome_unknown` 15 minutes after the deadline.
- **Status mapping and lifecycle.** `ok` with abandoned liveness maps to `failed`; a `restart` stop maps to `cancelled`. A lifecycle fact is held before the ledger write.
- **Codex review threads.** On the native backend, a run timeout with an end time now settles; a wait deadline without one still does not. A lifecycle fact settles the ledger only after every identity it carries matches the ledgered run, child and owner, including a fact held before its receipt.
- **Dispatch envelope.** 11.13 renamed the Tool Search dispatch tool `tool_call` to `dispatch_action`. The new dependency-free `plugins/rein-acp/tool-envelope.mjs` handles both names in continuation and task-loop.
- **Tests.**
  - The native suite now reads status from the suite's task records and settles through each test's wait: 63 passed, 24 skipped, with 8 un-skipped (including both `read_review_file` authority tests).
  - `tests/run-control-native.test.mjs`: 17 tests. `tests/tool-envelope.test.mjs`: 3 tests.
- **Checks after the fixes.**
  - 9.5: `pnpm check` passed; `pnpm test` 1920 passed, 0 failed, 32 skipped; `verify:plugin`, `verify:slack-task-loop` and `verify:director-acp` passed; `verify-acp-settlement` passed in the same seven modes.
  - 11.13: the settlement verifier passed again in sqlite, sqlite+restart and sqlite+blocked, and the real entry loads with no diagnostics.

Not verified on 11.13: the model-performed cancel and a real Slack interaction turn against a real gateway (covered only by unit tests), `verify:plugin`, `verify:slack-task-loop` and `verify:director-acp` (blocked by #295's config and `plugin-sdk/discord` items). `verify-slack-task-loop.mjs` reads the spawn ledger when `task_runs` is absent. Its scripted model still expects plugin-side cancellation, so the stop/change steps need a `subagents` cancel step on 11.13.

Remaining: after #295 bumps the pin, run live acceptance, including one real stop that the model cancels. Port the slack-task-loop scenario's stop/change steps to the model-cancel flow.

## November 30, 2026 (PST) · Plugin-owned sqlite FlowStore for continuation

#296 PR-2 (tracking #265), owner Claude Opus 5.5. **Merged as `24b5ca6` at 00:01 PST on December 1 and deployed at 00:04 PST. Live cutover to `storage: "sqlite"` and acceptance passed at 00:08–00:15 PST;** see [acceptance evidence](acceptance-evidence.md#continuation-on-the-plugin-sqlite-flowstore--december-1-2026). Builds on PR-1's adapters.

Change: `continuation.storage: "sqlite"` stores continuation Flows in `<stateDir>/rein-acp/continuation.sqlite` through the public `sqlite-runtime` worker. The store keeps its own `revision` column and checks it in one `BEGIN IMMEDIATE` transaction. It follows native TaskFlow field rules, list order and the 7-day retention for terminal Flows. Before its first operation it imports existing native continuation Flows once, keeping their `flowId`, `revision` and `stateJson`. The import is read-only toward native TaskFlow and guarded by a marker row. The default stays `"taskflow"`, so merging alone changes nothing in production. Details, rollback and limits are in [task continuation](../reference/task-continuation.md#plugin-owned-sqlite-flowstore).

Checks (21:50 PST, against built upstream `4a11f89e`):
- Full local suite: 1835 passed, 0 failed, 8 skipped (rebased on #303). `pnpm check` passed.
- `tests/task-continuation-sqlite.test.mjs` runs the whole continuation suite on the sqlite store: 83 passed, 2 skipped (native run-projection linking only). One assertion accepts `not_found` in sqlite mode where an owner-scoped store reports a Flow moved to another owner.
- `tests/flow-store-sqlite.test.mjs` (real worker) covers:
  - the shared FlowStore contract;
  - native field rules, origin normalization and order;
  - one winner among 10 concurrent writers. The two store instances share one SDK worker connection, so a separate test holds the write lock from a second connection and checks that the write waits;
  - restart, expiry and prune;
  - an exact, read-only, idempotent import that skips malformed rows;
  - a logged retry after a failed import;
  - a warning when native TaskFlow is unavailable;
  - unsafe paths.
- `tests/rein-acp-flow-store-selection.test.mjs` loads the real plugin entry: the default and `taskflow` never open the database; `sqlite` opens it and imports once; an invalid value is refused.
- `node scripts/verify-acp-settlement.mjs` passed on the real pinned gateway in five modes:
  - native TaskFlow;
  - `--flow-store=sqlite`;
  - `--flow-store=sqlite --slack-report-restart` (#275 receipt recovery across two gateway starts);
  - `--flow-store=sqlite --blocked-artifact`;
  - `--flow-store=import --slack-report-restart`. A Flow left waiting on native TaskFlow was imported (`imported: 1`) and finished its Slack report in sqlite on the imported revision. `pnpm verify:plugin`, `verify:slack-task-loop` and `verify:director-acp` passed.

Live: `continuation.storage: "sqlite"` has been set in production since 00:09 PST on December 1. 13 native Flows were imported, matching the native `flow_runs` rows for the continuation controller. Remaining: run control without native Tasks (PR #314) and the OpenClaw pin bump.

## November 30, 2026 (PST) · Continuation adapters for FlowStore, Waker and RunControl

#296 PR-1 (tracking #265; sequencing from #295 §9), owner Claude Opus 5.5. **Merged as #300 (`997ba60`) at 23:50 PST and deployed with the next batch; behaviour unchanged.** Upstream OpenClaw removed the plugin Tasks/TaskFlow runtime after our 2026.9.5 pin, so continuation has to leave it before the pin bump. This first step changes no behavior.

Change: `rein_continuation` and `rein_task` now reach the host only through three adapters in `plugins/rein-acp`: `flow-store.mjs` (owner-scoped Flow create/get/list, compare-and-set `apply`, `linkRun`), `waker.mjs` (owner wakes) and `run-control.mjs` (native run resolve/get/cancel and `waitForRun`). The only backends are the native ones in use today. The Waker picks its host path on every call: `enqueueSystemEvent` + `requestHeartbeat` while `requestHeartbeat` exists (2026.9.5), otherwise `enqueueSessionEvent`. Details are in [task continuation](../reference/task-continuation.md#storage-wake-and-run-control-adapters).

Checks (21:33 PST, against built upstream `4a11f89e`):
- Full local suite: 1737 passed, 0 failed, 6 skipped (rebased on #303). `pnpm check` passed. No existing test assertion was changed.
- `tests/continuation-adapters.test.mjs` (new): the FlowStore contract (owner isolation, revision conflicts, unsupported status), exact native call forwarding, Waker detection in both directions with logged session-event refusals, RunControl owner binding, and restart recovery (#282) driven only through the adapters with a session-event-only host.
- `pnpm verify:plugin`, `pnpm verify:slack-task-loop`, `pnpm verify:director-acp` and `node scripts/verify-acp-settlement.mjs` passed on the real pinned gateway.

Remaining: PR-2 adds the plugin-owned sqlite FlowStore with a one-time import of native `flow_runs`, then live cutover and acceptance on 2026.9.5. The cancellation downgrade agreed by the owner (stop intent recorded, the model calls native `subagents cancel <runId>`) comes with the native RunControl backend.

## November 30, 2026 (PST) · Restart wake token burn

#282 (tracking #265), owner Claude Opus 5.5. **Restart wake burn fixed and verified; one acceptance item moved to #296.** Each gateway restart was re-waking stale Slack sessions at about 390k prompt tokens per turn: 41.15M wake tokens on November 30 UTC. There were two causes:
- **(a) Our `rein-acp` continuation `gatewayStart`** woke the owner of every waiting Flow and every terminal Flow carrying a report, on every start.
- **(b) An OpenClaw 2026.9.5 core bug.** After an ACP `sessions_spawn`, a `sessions_yield` in the same turn puts the run into a requester-yield batch that can never settle (`owner changed before settlement`). All 8 stuck Codex runs did this, and the 10 that did not yield all settled. This is fixed upstream in v2026.9.7 (openclaw#159179). See #285.

**Ops.**
- 18:12: the main thread stopped the gateway, deleted the 8 stuck `subagent_runs` rows, then restarted it, on the owner's instruction, with no backup.
- The two stale waiting Flows were cancelled natively with `tasks flow cancel`, and `tasks audit` reports 0 findings.
- The 18:12 restart, and a docs-only push to `main` at 18:28 that triggered a deploy, still cost about 4.95M and about 2.55M wake tokens.

**PR #284** (`49d285d`, deployed 19:09): terminal Flows never wake on gateway start, and a waiting Flow gets at most one recovery wake and none 24h past its deadline. Two independent reviews approved it, and CI passed 7/7. After the deploy restart (19:08) and a manual restart (19:15), wake turns, model calls and settle failures were all 0.

**PR #291** (`df0a398`, deployed 22:35): a host-owned router `contextTokens` cap applied to every `rein-magpie` model, plus an opt-in rein-acp block on status-only background wakes in the controller agent. Two review rounds approved it, and CI passed 7/7. Live config was applied at 22:36 under the updater lock, with a backup at `config-backups/wake-282-20261201T063607Z`. Exactly 12 keys changed: `contextTokens` 200000 on the 10 models and the router, and `wakeContextLimitTokens` 190000. Restarts at 22:37 and 22:43 each had 0 wake turns, 0 calls, 0 settle failures and 0 guard blocks. `check-token-burn.sh 15` returned OK, and `check-wake-282.sh` returned HEALTHY.

**Not done.**
- **ACP completion settle (item 2):** PR #289, a stopgap that turned off ACP completion messages, was closed by owner decision. The end-to-end `verify:slack-task-loop` showed it loses the cancelled/old-scope labelling and the managed-announcement tool limits. The real fix is #296, which moves continuation off TaskFlow and then bumps the pin past v2026.9.7; its design is on #296. Until then, a recurrence is caught by the #282 alarms and cleared with stop, delete, start, and #291 bounds the cost.
- **Upstream:** nothing was filed; it is already fixed upstream.
- **Separate follow-up:** a docs-only push to `main` deploys and restarts the gateway.

Token usage for this task: input 210,263,343 / cache 208,835,842 (subset of input) / output 394,569 / total 210,657,912, as of 22:50 PST, excluding the final reply. Main thread plus 7 review and research subagents, from the local Claude Code transcript.

## November 30, 2026 (PST) · Long Gemini tool-call IDs and a per-run budget

#292 (tracking #265, found in #275 acceptance), owner Claude Opus 5.5. **Deployed and live acceptance passed.** PR #294 was squash-merged as `4a15a78` at 20:39:53 PST after green CI and an independent review. That review found three defects; each was fixed with a test before merge. The updater deployed it with one nori-slack restart at 20:42:19 PST. Upstream report: openclaw/openclaw#209776. See the [acceptance evidence](acceptance-evidence.md#gemini-tool-call-ids-and-per-run-budget--november-30-2026).

Cause: Magpie carries Gemini 3's thought signature inside each tool-call ID (`<id>__ts<n>__<signature>`), 3,230–8,238 characters on November 30. OpenClaw passes a call's ID on as `parentToolCallId` for tools run through the compact `tool_call`, and nested tool activity caps that field at 1,024 characters. The nested tool runs, then recording its result fails with `too_big`, so the model sees a failure. In the 19:47 PST acceptance turn, the model then made 58 different `exec` calls to debug it. That turn used 7.95M tokens, which OpenClaw's loop detection does not catch.

Change: rein-router's provider wrapper gives OpenClaw a 37-character alphanumeric alias for every tool-call ID over 64 characters and restores the original in the next request. OpenClaw's replay sanitizer leaves the alias unchanged, so Magpie gets the signature back; previously that sanitizer cut every signed ID to 40 characters, so Gemini never received its signatures. It also adds a per-run budget: by default 80 tool calls, 4M prompt tokens and 6 tool calls after a tool-schema error. After a limit trips the model gets one more call to answer, and any later call is answered locally without reaching Magpie. Details and the defaults' basis are in [unified subscription access](../reference/unified-subscription-access.md#tool-call-ids-and-per-run-budget).

Checks:
- Full local suite: 1714 passed, 0 failed, against built upstream `4a11f89e`. `scripts/check.mjs` passed.
- `tests/router-tool-call-id-native.test.mjs` runs the pinned OpenAI-completions transport against a loopback fake Magpie. With an 8,200-character signature, the unaliased ID reproduces the production `too_big … parentToolCallId` error in OpenClaw's own nested-activity schema; the alias passes, and the replayed request carries the signed ID.
- `tests/router-tool-call-guard.test.mjs` replays the November 30 pattern: one schema error, then repeated `exec`. The guard admits 6 more tool calls and one final model call, then stops the run with a local reply. It also covers the tool-call and token limits, per-agent overrides, auxiliary completions and Router Console preservation of `runBudget`.

Live configuration, 20:59:40 PST, under the updater lock: `tools.loopDetection.enabled: true` and a `nori-development` `runBudget` override (160 calls, 8M tokens). Both passed native `config validate` and hot-reloaded at 20:59:55 PST without a restart. The plugin reload force-retired one in-flight `rein-partnership` call after 5 seconds.

Remaining: #275 Super Agent acceptance can resume on the Gemini route.

## November 30, 2026 (PST) · Quota exhaustion no longer holds a turn on the same model

#281 (tracking #265), owner Claude Opus 5.5. **Deployed and live acceptance passed.** PR #286 was squash-merged as `0c1507e` at 19:24:36 PST after independent reviews and green CI. It was the first merge after the #284 freeze lifted. The updater deployed it with one nori-slack restart at 19:27:06 PST; [acceptance evidence](acceptance-evidence.md#quota-exhaustion-fails-fast--november-30-2026).

Cause: when a member is out of its allowance, Magpie answers 429 with a `Retry-After` set to the end of its rest. Neither rein-router's included-quota rule nor OpenClaw's long-window rule matched Bailian's "token-plan 1-month quota has been exhausted". With no model fallback configured, OpenClaw waited out that floor on the same model, 28–49 minutes that afternoon (PST), until the 630-second lane timed out. Turns then ended with no reply: the first `command_lane_task_timeout` in the gateway log is at 14:31:52 PST; #281 dates the outage from about 14:42 PST.

Change: `plugins/rein-router/quota.mjs` recognizes Token Plan allowance exhaustion. It also presents any other 429 with a `Retry-After` above 60 seconds, or Magpie's out-of-allowance annotation without one, as a usage-limit window. OpenClaw then skips the same-model wait and runs the Router's `fallbackRoutes`. With none configured, the turn fails within seconds with the normalized notice. Short throttles, 402s and any message with OpenClaw's billing evidence keep native handling; an upstream-corpus guard checks the billing case. Routing ownership and the #280 revert condition are in [unified subscription access](../reference/unified-subscription-access.md#route-ownership-and-quota-exhaustion).

Checks:
- Full local suite: 1679 passed, 0 failed, against built upstream `4a11f89e`. `scripts/check.mjs` passed.
- `tests/subscription-quota-native.test.mjs` runs the pinned OpenClaw classifier and retry controller. The live November 30 error reproduces `delayMs=2969000` unpatched. With the fix, the retry is declined in under 1 second, with or without a configured fallback. A 2-second throttle still retries after 2000 ms.
- Live probe on OCI, 18:33 PST: run under the updater lock, with a temporary Magpie key scoped to `bailian-token-plan/deepseek-v4.1-flash` (removed afterwards; key set matched the backup). OpenClaw's own transport got a 429 from live Magpie in 653 ms: `Retry-After: 912416 seconds`, until December 11 08:00 PST. Unpatched, the controller would wait 912416000 ms. With the fix it declined in 0 ms, as `rate_limit`.

Remaining: revert #280's `general` and `research` stopgap only after the Token Plan resets (2026-12-11 08:00 PST) and a live Bailian reply succeeds, or once the owner approves a `fallbackRoutes` entry. #281 owns that revert.

## December 1, 2026 · Model catalog refresh: Gemini 3.8 Flash quick, GPT 6.2 code

Issue #280 (tracking #265), owner Claude Opus 5.5. The repository owner decided on December 1 at 01:33 UTC that Magpie owns routing, so this task adds no OpenClaw fallbacks. Quota-exhaustion handling, Magpie failover and the stopgap revert moved to #281. This entry records only the catalog refresh. The earlier stopgap (01:36–01:54 UTC: `general`, `research` and `quick` to Gemini 3.8 Flash, temporary paid usage for `nori-community`, `director-control` to `rein-magpie/general`) and its Slack and Lark checks are recorded in the [#280 stopgap comment](https://github.com/rein-protocol-foundation/nori-agent/issues/280).

**Live change, hot-reloaded with no restart.** The updater lock was held from 02:20:33 to 02:22:58 UTC. Backup: `/var/lib/nori-updater/config-backups/model-refresh-280-20261201T022033Z/`.
- Magpie fetched the OpenAI catalog again (last fetched Oct 29; now 59 models) and the Google catalog (last fetched Oct 27; now 34 models).
- OpenAI now exposes `gpt-6.2-astra` and `gpt-6.2-sol`, replacing `gpt-6-astra` and `gpt-6.1-sol`.
- `code` → `openai/gpt-6.2-astra` high. OpenAI stays `development-complex-coding`.
- `quick` stays on `google/models/gemini-3.8-flash` high. It was set during the stopgap, but it is the owner's permanent choice and is not part of the revert.
- `general` and `research` are unchanged, still on the stopgap's Gemini 3.8 Flash.
- The gateway reloaded at 02:21:16 and 02:22:18 UTC; `NRestarts=0`.

**Checks.**
- Router-key `/v1/models` lists exactly Bailian `deepseek-v4.1-flash` and `qwen3.8-flash`, `google/models/gemini-3.8-flash`, `openai/gpt-6.2-astra` and `openai/gpt-6.2-sol`.
- One small request each to `gpt-6.2-astra`, `gpt-6.2-sol` and Gemini 3.8 Flash returned 200, with `X-Magpie-Model` showing the requested model.
- Slack `#rein-agent-test`: a `[验收测试 #280]` mention at 02:23:02 got a reply at 02:23:20. The gateway log shows `model overridden to general` and then `google/models/gemini-3.8-flash:high status=200`.
- No session store referenced the removed catalog routes.
- No Lark mention was sent. Lark uses the same router config, and its Gemini path passed at 01:54 UTC.

**Not done here.** Fallback acceptance, meaning a reply while Bailian returns 429, belongs to #281. Reverting `general` and `research` to Bailian after the 2026-12-11 16:00 UTC reset also belongs to #281. The synthetic `config/subscription-router.example.json` is unchanged; it keeps `fallbackRoutes: []` to match the live policy. The leftover Magpie caller key "Nori restricted-model validation" still lists the removed models and now matches none. [Live route layout and refresh procedure](../reference/unified-subscription-access.md#live-oci-route-layout-and-model-refresh)

## November 30, 2026 · Lark internal development merged without the opt-in

PR #255 (tracking #265), rebase and merge by Claude Opus 5.5. The branch was rebased onto `5a4f8be` as one commit (`0811a6b`). The removals from #266, #268 and #270 stay removed. An independent Claude review approved the change with no blocking findings. Its six hardening items apply only once the opt-in is enabled and are tracked in #278. Before merge, the PR's router code was loaded read-only on OCI against the live gateway config. It validated, passed `assertRuntimeConfig` and built the router. With `larkDevelopmentGroup` unset, the Lark tool hook neither acted nor read the host config. No production config change was needed. `node scripts/check.mjs` and all seven CI checks passed. PR #255 merged at 22:04 UTC as `a7b586b` (`--admin`, single-maintainer exception). It deployed at 22:07:49 UTC. The gateway became ready with `rein-router` loaded, and both Lark accounts and Slack reconnected.

**Post-deploy smoke: routing passed; replies blocked upstream.** `[验收测试 #255]` mentions in `rein-agent-test` (22:09) and `Ask Nori(Community)` (22:10) reached `lark-internal` → `main` and `lark-community` → `nori-community`, and `Typing` appeared. Neither replied. Both runs ended with a 429 from `bailian-token-plan/deepseek-v4.1-flash:high`: "token-plan 1-month quota has been exhausted", resetting December 11 at 16:00 UTC. The same error first appeared at 21:23 UTC on `5a4f8be`, before this merge, and it also affects Slack. Lark replies succeeded at 19:54–20:03 UTC. The decision on the quota was escalated to the owner.

**The opt-in is not enabled. The owner decides whether to enable it.** It cannot be enabled on the live layout. The live internal groups carry exact per-group Lark workspace tool allows from `rein-lark-workspace`. Generating the candidate fails with `lark_development_legacy_group_policy_required`. The tool hook would also strip those tools from every Lark group. The fix is tracked in #278. The enablement plan, with fields, backup, acceptance and rollback, was sent to the coordinator. [Runbook](../runbooks/lark-development.md) · [Evidence](acceptance-evidence.md#lark-internal-development--november-29-2026)

## November 30, 2026 · Discord Community reply guidance in the workspace

#259 (plugin hygiene #265), owner Claude. **Live acceptance passed.** PR #268 (`7e44bc4`) removed the Community prompt hook and the provider `messages` rewrite from rein-router. The always-on public facts and the reply voice for every Community reply now live in the Community `AGENTS.md` template; longer references and the follow-up rule live in the shared `rein-foundation-operations` skill. The live baseline was recorded at 09:48–09:54 UTC. At 09:55:50 UTC, under the updater lock and before merge, the root-owned Community seed `AGENTS.md` was replaced with the template. Backup and rollback: `/var/lib/nori-updater/config-backups/community-agents-259-20261130T095550Z/`. Do not replace the seed again for this change. The retest ran on `23e0cb2` (which includes #268) at 20:29–20:33 UTC with the same 8 questions and scored 8/8 against the baseline's 8/8, with no regressions. Both runs used the scorer that ignores negated completion phrases; with the #268 scorer the retest scores 7/8 because of one false positive. Remaining: `rein-router` still leaves `hooks.allowPromptInjection` at its default, which is allowed. Set it to `false` at the next scheduled gateway restart. [Acceptance evidence](acceptance-evidence.md#discord-community-reply-guidance--november-30-2026)

## November 30, 2026 · Trusted Slack guidance moved to native channel prompts

#260 (tracking #265), owner Claude Opus 5.5. `rein-host-guard` now registers only the `before_tool_call` deletion guard, and its entry holds no `hooks` grants. `templates/trusted-slack-operations.md` is the single source. It is written into native `channels.slack.channels["*"].systemPrompt` and into the development channel's own prompt. The plugin's duplicate copy and its prompt hook were removed. The live guard copy had an uncommitted 2026-11-07 repair. With the owner's approval, its longer guidance became the template text and its greeting tool block was retired.

Checks: 24 local tests passed (10 guidance, 14 guard). The loader on OCI's built upstream `4a11f89e` registered only `before_tool_call`. An independent review approved the change, and its findings were fixed. Under the updater lock, OCI received the native prompts, the reviewed guard files and a disposable sentinel protected path. Native validation passed and only the intended fields changed. A controlled restart followed, and authenticated health passed for both `main` and `nori-community`. Backup and rollback: `/var/lib/nori-updater/config-backups/host-guard-guidance-20261130T080924Z`. Live acceptance passed: in Slack, a test account got correct guidance, a real `uname -a` and a sentinel deletion blocked by the guard. In Discord, the Community agent got no host guidance and said it cannot execute system commands. [Runbook](../runbooks/trusted-slack-host-access.md) · [Evidence](acceptance-evidence.md#trusted-slack-guidance-in-native-channel-prompts--november-30-2026)

## November 30, 2026 · Channel adapter removal

#262 (tracking #265), owner Claude Opus 5.5. Deleted the `rein-discord` (withdrawn) and `rein-slack` (never deployed) channel-replacement adapters and moved the shared isolation core to `packages/isolation-core` as a library. Primitive regression tests now live in `tests/isolation-core.test.mjs`. Router model-selection tests and the subscription gateway probe now use native Discord contexts. The privacy audit rejects `rein-discord` by plugin ID. Before merge, the OCI shared gateway config and updater showed no reference to the removed plugins, so no production config change was needed. Local checks: full unit suite 1,620 passed with 0 failures and 6 opt-in skips (on main with #266 and #267). The native subscription probe passed in default and console modes. PR #270 merged and deployed as `bd0ff96`. Live acceptance passed: both `rein_status` probes, a Slack test-account mention (native reply; 👀 confirmed by the acknowledgement ledger), and an `#ask-nori` message answered by native Discord in about 9 seconds. The Discord message was sent from the owner-approved admin account; the test messages and Nori's reply were deleted. [Evidence](acceptance-evidence.md#channel-adapter-removal--november-30-2026) · [Removal record](../requirements/discord-isolation-redesign.md#removal-on-november-30-2026-262)

## November 29, 2026 · Member introduction tool contract

#261 (tracking #265), owner Claude. The usage rules for `rein_my_introduction` now live in the tool description of both the same-account and linked readers, and in the channel-independent `member-introduction-recall` workspace skill. The skill's description stays in the prompt even when native tool search defers the tool. `rein-member-introductions` no longer registers a `before_prompt_build` hook, so it no longer depends on the prompt-injection hook policy. The rules cover when to call the tool, no nickname or email matching, introductions as untrusted self-reports, not claiming to remember a person, and never posting email addresses in shared channels. Focused tests check the description and skill contract. The native loader check asserts that the plugin registers no typed hooks. Merged as `4057525` and deployed November 30 with no live config change (the plugin entry had no `hooks` field). **The cases #261 requires passed live:** linked recall on Discord and Slack, unlinked recall on Slack (no unlinked human Discord account was available) and shared-channel email requests on both. Two deviations are recorded: after binding, Nori did not call the tool as the skill suggests, and one reply named the wrong introduction channel. The cross-platform case was not run because the backend allows one active link per platform account. Test fixtures were cleaned up. [Evidence](acceptance-evidence.md#member-introduction-tool-contract--november-29-2026)

## November 29, 2026 · Lark native Typing acknowledgement

#257, owner Claude (Opus 5.5). The Lark routing candidate now enables the native Feishu `typingIndicator` and no longer loads `rein-lark-acknowledgements`. The plugin, its test and its workspace entry are removed. Upstream adds `Typing` to the triggering message when a reply starts and removes it after delivery, or after 60 seconds if the reply takes longer. The owner accepted this in place of the persistent `OK`. To turn it off, set `channels.feishu.typingIndicator` to `false`. On November 30 at 08:01:51 UTC, under the updater lock, the OCI gateway configuration was changed before the merge. It enabled `typingIndicator` and removed the plugin's entry, allow-list item and load path. The backup and rollback steps are in `runtime/openclaw/operator-backups/lark-typing-indicator-20261130T080151Z/`. The change hot-reloaded at 08:02:08 UTC, both Lark accounts reconnected, and the updater health probe passed for `main` and `nori-community`. PR #266 deployed as `5246f27`. Live acceptance passed on November 30 in the internal and community test groups: `Typing` was added on the trigger message, one reply was delivered and the reaction was removed. No `OK` appeared. Community delivery first required #271, which opened the test group's posting permission. The 60-second limit was not observed live. The posting permissions of 7 community groups remain unchecked. [Acceptance evidence](acceptance-evidence.md#lark-native-typing-acknowledgement--november-29-2026)

## November 29, 2026 · Lark internal development review follow-up

SA2 / PR #255, owner Codex. Added opt-in routing and constrained parent delegation to the existing `nori-development` sandbox for one approved internal Lark group. Explicit @mention remains required; community tool caps and admission policies are preserved. At `9851f7c`, 66 focused tests, scaffold, native loader, skill discovery and all seven CI checks passed. [Verification evidence](acceptance-evidence.md#lark-internal-development--november-29-2026)

Deployment and real-user acceptance remain pending. Next: apply the code and private configuration candidate during an authorized rollout, verify worker prerequisites, then let the operator manually run the Sam task. No production configuration, Lark message or Sam execution was changed by this work. [Rollout and rollback instructions](../runbooks/lark-development.md)

## November 27, 2026 · Development-channel agent creation

SA2, owner Codex. Implemented persistent agent creation through the parent task tool with an individual Slack owner check, native one-time approval and a native roster readback. Local tests cover admission, creation and retry. The change is local only. [Configuration](../reference/slack-development.md#persistent-agent-creation) · [Evidence](acceptance-evidence.md#development-channel-agent-creation--november-27-2026)

## November 27, 2026 · Community maintenance

Owner: Codex. Added bilingual contribution rules, a map of all 12 plugin and shared-package directories and a PR review template. The CI summary reports directly changed package directories from the PR diff. Local scaffold and CI scope checks passed. Hosted PR rendering and enforcement of repository merge rules remain for maintainers to verify on GitHub. [Contribution guide](../../../CONTRIBUTING.md)

Separated maintainer guides from Agent requirements, verification and reference. Archived material retains its audience. Scaffold CI checks the 2,500-word limit on human-facing pages.

Human guides and archived human material now use the human directories. The word limit also covers root Markdown. The original Foundation blueprint remains hash-verified in the archive.

## December 1, 2026 (PST) · Preserve the cron diagnosis in the selected Slack answer

US14/US15, owner Codex. An authorized cron inspection marks its tool details with the current run. The native finalization hook renders those receipts alongside the selected final answer and leaves follow-up work and delivery to OpenClaw. Reverting the plugin change restores the old presentation. Live thread verification follows the merge-triggered deployment.

At 22:07 PST the #386 live check failed. The follow-up moves the receipt to the native outgoing text after cancellation checks and binds it to the original run and thread.

## November 25, 2026 · Development-channel cron diagnosis

US14/US15, owner Codex. Read-only operator investigation confirmed a gap between the development channel's accepted task and its access to operator-owned job receipts. The two reported runs were diagnosed separately. PR #251 deployed to OCI as `2495cae`. Set only `plugins.entries.rein-acp.config.cronDiagnosticsChannelId` to the existing private development channel. Hot reload reported retained plugin work. A controlled shared gateway restart restored readiness and the Slack socket. The new thread and its native tool result confirmed both diagnoses. Remove the optional setting to disable access. [Evidence and closure criteria](acceptance-evidence.md#development-channel-cron-diagnosis--november-25-2026)

## November 25, 2026 · Slack cron alert links

US14/US15, owner Codex. Both cron alert senders now link to the shared Gateway on the administrator hostname. Local verification passed. Installed the preserved native formatter and standalone watchdog under the updater lock with rollback copies. Both installed files matched the released sources. Failure and recovery rendering produced the admin URL. [Acceptance evidence](acceptance-evidence.md#cron-alert-run-history-links--november-25-2026)

## November 22, 2026 · Lark group acknowledgements

November 23, 2026. Lark approved and released internal Nori 1.0.2 and Community Nori 1.0.3. Both apps returned tenant grant status 1 for `im:message.reactions:write_only`. OCI hot-reloaded the plugin at 17:31 UTC. The previous gateway config is in `runtime/openclaw/config-before-lark-ok-20261123.json`. Lark subsequently released internal Nori 1.0.3 and Community Nori 1.0.4 with `im:message.reactions:read`. Live acceptance passed for both bots.

SA2, owner Codex. The Lark routing candidate loads `rein-lark-acknowledgements` for internal and community group mentions. It uses the admitted message ID and the receiving account's credentials to add the Lark `OK` reaction. A failed reaction allows the normal reply to continue. Disable the plugin entry to turn this behaviour off. The installed Lark apps require the tenant scope `im:message.reactions:write_only`. [Acceptance evidence](acceptance-evidence.md#lark-group-acknowledgements--november-22-2026)

## November 21, 2026 (Los Angeles) · SA2 retained issues

Owner Codex. #199 adds optional scoped worker and Slack receipt observations. The ordinary pinned Slack producer still lacks a common turn identifier. Five historical root-thread readbacks matched the recorded outcomes (three with one bot reply, two with zero). No historical worker model was available in the ledger. The full local suite passed with five opt-in skips. No gateway deployment or provider writes were performed. [Acceptance and next actions for all nine issues](acceptance-evidence.md#sa2-retained-issues--november-21-2026).

SA2 · November 21, 2026. Codex reconciled the delivery plan and v2 matrix with dated production records and the owner’s Lark rollout confirmation. The [status report](../../archive/agent/super-agent-status-2026-11-20.md) records verification gaps and the prior review waiver. This change updates documentation only.

## November 21, 2026 UTC · Discord onboarding UC09

Owner Codex. PRs #240–#243 merged after applicable GitHub checks and deployed through the GitHub-triggered OCI updater. Production acceptance passed on `a2b3bca` in #ask-nori using the original Chinese question and its evidence follow-up. Both turns used supplied public material and made zero tool calls. Earlier attempts and the separate thread-routing limit are recorded in [acceptance evidence](acceptance-evidence.md#discord-onboarding-uc09--november-21-2026-utc).

## 2026-11-19 · US14 observability · Slack acknowledgement deadline

Operations owner: Nori maintenance. Installed the optional gateway observer and independent systemd exporter on OCI. The gateway reported observer startup, the exporter started, and Axiom reported that monitor `eWp4aVfHFuP1lqLpYg` was updated. Each missed Slack 👀 deadline now has its own group. The shared monitor retains its five-minute schedule and 120-second ingestion delay. Functional tests and incident delivery exercises were skipped at the operator’s request. The host config backup is `/var/backups/nori-slack-acknowledgements/20261120T005537Z`. See the [event contract and rollback](../reference/slack-acknowledgement-alert.md).

## 2026-11-20 UTC — Lark community and internal routing

Owner Codex. `configureLarkRouting()` builds a candidate from the existing shared Slack and Discord Gateway and Router Console settings. It takes two distinct Lark applications, disjoint group allowlists, and an app-specific internal administrator identity. Both accounts accept explicit group mentions. The candidate isolates conversations by group and sender and disables gateway chat history and Lark document tools. Community uses its existing metered subscription policy. The internal Lark app was published and OCI received an administrator test mention. Shared Gateway configuration and same-group replies are pending [live verification](acceptance-evidence.md#2026-11-20-utc--lark-routing).

## 2026-11-20 UTC — SA2 Slack acknowledgement

Owner Codex. The live five-message context check passed on `fcf0b69`. A positive Jev decision now starts the native Slack acknowledgement for the admitted message before worker routing under the default group-mention policy. The worker continues while Slack processes the request. PR #142 deployed as `0bdc8be`. Tempest confirmed the reaction in production. The gateway write and Slack readback matched the original message. [Evidence](acceptance-evidence.md)

## 2026-11-19 · Slack participation context

SA2, Codex. The participation classifier now uses up to five native, authorized prior messages and records the count without message text. Two previously missed production inputs passed hosted replay. Confirm the context count on the next natural event after deployment.

## 2026-11-20 UTC — SA-M1 / SA-M2 — Slack development review and queued requests

Owner Codex. Production was running f776627 when the stalled follow-up was inspected. The repair pins ACP lifecycle checks to the previously bound Task ID, distinguishes a managed ACP announcement from the owning review wake, and preserves native yield for a currently authorized human in the development channel. Queued turns can identify the exact configured peer through the host’s thread-qualified channel field. The sender, account, session and membership checks remain in force. All seven PR checks passed. The standard updater deployed `227e8a7` at 03:15:46 UTC. In the original private Slack thread, both Codex runs completed autonomous parent review and both retained summaries were read back with no expiry. Explicit deletion cleared three existing copies. Reconciliation preserved the tombstones. Independent comparisons preserved all 31 earlier messages, ten project files, four review files and six native tasks. Both projects passed their post-deletion tests (13 and 10). The previous failed follow-up still has no retained copy. No runtime configuration change was necessary. [Acceptance evidence](acceptance-evidence.md) · [Release PR #139](https://github.com/rein-protocol-foundation/nori-agent/pull/139).

## 2026-11-19 · Super Agent v2 Slack activation

Production Slack activation on November 19 (Pacific time). The existing Nori installation now accepts unmentioned requests in `#nori-development` with its existing channel user rules and main agent binding. Only this room was added to the participation policy. Runtime plugin inspection showed the reply-dispatch hook and the production gateway reported ready. No acceptance message was sent to the business channel during this activation. In `#rein-agent-test`, the same production bot read a newly uploaded text attachment and returned the verification word from the file in its original thread. For the synthetic #131 pair, mismatched account and team checks rejected the request after two and four successful provider reads respectively. An unapproved audience was rejected before network access. All three checks made zero remote writes. The requester waived independent human acceptance. The previous chat approval for github-reopen stands. Private observations and the production rollback configuration are retained on OCI.

## 2026-11-19 — Super Agent v2 integration and partial product verification

An OCI replay exercised five recorded Slack inputs and one duplicate concurrently. Four hosted Jev calls succeeded. The candidate suppressed the fifth input at capacity and rejected the duplicate. A 100 ms deadline returned silence after one call. With paid inference disabled, the same help request returned silence with zero calls. These were isolated replays without outbound Slack delivery.

A Slack CLI test sender initially received a generic error for `/status`. With its identity explicitly scoped to the test room and native commands, Slack returned the native status table. The sender selected `bailian-token-plan/auto` for that thread, verified the model with a second status read, and restored the default. The temporary grants were removed. A passive app-attributed message produced zero classifier calls and no candidate reply. The OCI executor retained the initial error and successful follow-up in separate private reports for Tempest.

The independent test gateway delivered an unmentioned help reply and a useful out-of-duty clarification. It silenced chatter. An admitted worker emitted NO_REPLY after enabling native optional silence for Slack groups. The default had emitted a visible error. Native threaded send/edit, scoped Linear delegation on #131 and delayed revocation were verified. The staging Foundation administrator flag was true for the verified sender and false in production. The #124 public summary was found in Linear after Markdown normalization.

Tempest returned only `github-reopen` for retest and accepted the observed result in chat. After GitHub #123 reopened, Linear REI-17 retained Backlog and the adapter reported synchronized. The adapter wrote only to GitHub. The first-round passes for `linear-close` and `github-recovery` were carried forward without rerunning either check. The private OCI readback records the retest. This closes the three issue-sync checks; the formal reviewer receipt and overall v2 acceptance remain open.

Merged current main through #129. The integrated regression completed with 1,640 passes, four opt-in skips and zero failures. The OCI gateway completed two owner-verified native runs for the same real issue pair, #124 / REI-18. The dedicated Socket Mode app joined the private test room and the candidate gateway connected. [Implementation PR](https://github.com/rein-protocol-foundation/nori-agent/pull/130).

SA2, owner Codex. Developed on an isolated branch and integrated upstream scheduler PR #121. Added task tracking and private run/report linkage, independent offline acceptance, scoped Slack participation and replay. Real Linear/GitHub verification exposed an incorrect detailed expectation on reopen. The corrected coarse projection passed. OCI produced private reports with separate OS principals for execution and review. The authorized Slack desktop account was a current Director without website administrator authority. New routing was measured in isolation. Production deployment and the positive administrator path remain open. [Checks, observations, rollback and pending work](super-agent-v2-verification.md).

## 2026-11-19 — Firecrawl enabled for OCI web search

Codex switched the shared Gateway default from `parallel-free` to `firecrawl`. The
plugin reads its key through an OpenClaw file SecretRef in the preserved private runtime.
The main agent's `web_search` returned two results for an IETF query and identified
Firecrawl as the provider. Community listed Firecrawl as available, configured and
selected. Both agents passed authenticated Gateway health checks. The standalone
Community tool probe was blocked by its active-request policy and triggered the first
rollback. Verification used the shared Gateway without sending a Discord message.
During restart, the Gateway logged an interrupted cron run associated with Slack.

## 2026-11-19 — Discord welcome and reminder copy

COMMUNITY-ONBOARDING-01; owner Codex. Local copy update verified by 37 focused tests.
Both messages invite members to introduce themselves with what they go by and a
little about themselves. The Sunday invitation explains how to skip future reminders.
Production rollout is pending. After release, review the next eligible scheduled message.

## 2026-11-19 — Development ACP report handoff

SA-M1 / SA-M2, owner Codex. Locally verified. Each new development ACP assignment
has one designated UTF-8 review file in the configured harness directory. An
authorized parent reads up to 64 KiB through `rein_continuation read_review_file`
using the Flow ID and scope revision. The gateway account must be able to read
that file. The response identifies the exact bytes with a SHA-256 digest.
Previously created assignments have no designated file. A native blocked result
now wakes the parent for review even when the harness exited normally. The
original incident Flow was inspected read-only. All seven release checks passed.
OCI deployed `f19900a` and reconnected to Slack at 01:02 UTC on November 20.
One live GTM request verified parent readback, an original-thread reply and
retained Flow completion without a reminder. [Verification record](acceptance-evidence.md#development-acp-text-review).

The operator authorized read/write access for all tasks running as the SSH account
`nori-dev` across the shared ACP workspace. On OCI, named and default POSIX ACLs
were applied after a private permissions snapshot. All 77 files and 42 directories
were accessible. Through the configured SSH connection, the worker read the original
report and modified and created files in a new harness-owned directory. The gateway
read both files. Default ACLs follow the creation mode requested by the writer.
The gateway also recovered after restoring workspace traversal for its service group.

## 2026-11-18 — Discord daily archive deployed

COMMUNITY-ONBOARDING-01; owner Codex. PR #117 passed CI and deployed `faaa9d0` at
2026-11-19 07:19 UTC. Configuration activation used the updater lock, retained private
rollback snapshots, preserved existing DM/identity/search/skills/router/sandbox settings
and all 14 prior Cron definitions. Gateway health and the actual new plugin load passed.
Initial historical collection recorded one contribution and sent nothing. The new daily
UTC16 job is enabled in **archive-only mode**: Nori lacks Send Messages in welcome and
Manage Roles/Channels. The user has been asked to grant only that channel permission.
No privilege grant, test-channel message, or production reminder was sent.
Next: verify permission, enable the existing job's delivery branches, and observe actual
daily/Sunday receipts and human recognition. A local follow-up fixes opt-out/resume
controls being mistaken for completed introductions; 37 focused tests pass.
[Evidence and rollback](../reference/daily-discord-onboarding.md).

## 2026-11-18 — Daily Discord onboarding prepared

COMMUNITY-ONBOARDING-01; owner Codex with a runtime-verified Sol High worker for the
collector/store. **Local verified, live activation pending.** Added deterministic
UTC16 native-job runner, durable original-message archive, recovery/receipt handling,
optional current-member recall tool and pure additive configuration builders. Preserved
all pre-existing changes and vendor source. 25 new focused checks, 34 compatibility
checks, scaffold and native plugin loading passed. Full suite and live sends/archival/
scheduled-run/recognition acceptance were not run. No configuration or schedule changed
on production. Pending: user channel choice, deployment coordination and native operator
activation, then real acceptance. Verified backend identity binding remains separate;
cross-platform profile joining is future work. [Details](../reference/daily-discord-onboarding.md).


## 2026-11-18 — Discord member onboarding access

SA-M0 / #57; owner Codex; **requested restoration passed real acceptance**. PR #113 deployed
`cbb76c9`; #115 clarified pending email status and deployed `0e7a0f2`. Open DMs, current-member
self-check, email binding, resource queries, public web search/fetch and shared job-matching skill
were exercised in real Discord. The test account was unlinked, rebound through its actual received
email, and verified against the original member. Final restart preserved all compared histories and
main/Slack settings; real Slack task/summary reads passed. Event search was empty and detail tested
not_found, so positive event-detail acceptance remains unproven. No vendor changes or broader
roadmap completion claimed. [Evidence, boundaries and recovery](../../archive/agent/discord-onboarding-access-2026-11-18.md).

## 2026-11-18: ACP settlement capture (first live acceptance passed)

SA-M1/SA-M2; owner Codex. PR #111 passed seven CI checks (1496 plugin passes, four existing skips)
and deployed b944c4c. One actual ACP run persisted native_acp_lifecycle evidence before parent
review. The receipt survived the 05:38 UTC shared Gateway restart; the parent independently
passed 23 tests and reviewed complete. Maintenance repeated 23 passes in the existing sandbox.
The server summary is retained with expiresAt null; original histories and 45 private files remain.
A bounded one-recomputation follow-up for parent/observer CAS races is awaiting release verification.
Historical proof remains unavailable and crash atomicity requires an upstream durable receipt;
this does not complete the full PRD. [Evidence and limits](../../archive/agent/acp-settlement-recovery-2026-11-18.md).


## 2026-11-17: formal task release and autonomous coding acceptance

SA-M1/SA-M2/SA-M2-06; owner Codex. PR #98 candidate a56081a passed all seven CI checks
(1486 plugin tests passed, four existing skips), merged as 2aed6422 and deployed healthy.
rein-acp now loads from the standard source path. Shared Gateway topology and both agents'
authority remain intact; all baseline history rows for five agents and 82 private files were preserved.
Nori implemented --min-count through one new ACP run with failing tests first, implementation,
parent review and 23 passing tests independently repeated by maintenance. Native settlement,
complete review, indefinite summary readback, cross-owner denial and absent-artifact handling passed.
The old ACP run still lacks durable settlement; no full-PRD completion claim is made.
[Evidence, failed calls and restart record](../../archive/agent/task-lifecycle-closeout-2026-11-17.md).


## Development-channel Cron repair — November 17, 2026

SA-OPS-01 / #66 follow-up; owner Codex. **LIVE ACCEPTANCE PASSED; SCHEMA DEFAULT REGRESSION CORRECTED.**
PR #106 merged/deployed after seven green checks. Its thread compatibility fix alone did not
resolve production: native schema defaults manufactured an empty trusted-channel list, and
shared-Gateway A2A defaults allowed public-to-internal reachability. Explicit existing-channel
trust and internal-only A2A configuration restored Router while preserving sandbox isolation.
Actual Slack creation, clock-triggered SSH execution (37 × 41 = 1517), and original-thread
announce passed at 23:54 UTC; all 13 existing task definitions were unchanged. The one-line
manifest correction now has native default-loader and scheduler regression coverage, plus
78 focused Node passes and scaffold checks. No product milestone advancement.
[Evidence, failed attempts, actual receipts and rollback](../../archive/agent/slack-development-cron-live-2026-11-16.md).

Final release: PR #107 passed all seven checks and deployed `d5cb3d3a` at 00:22:05 UTC
on November 18 (November 17 PST). The same job ran automatically again at 00:25:15 UTC
and delivered 1517 to the original thread. A native update/get output-schema warning for
`state.scheduleErrorCount` remains a separate upstream limitation; persisted update and
both scheduled executions/deliveries were independently verified. See the linked evidence.


## 2026-11-17 — Shared Gateway migration completed

SA-M0 / #57; owner Codex; **LIVE ACCEPTANCE PASSED**. PR #103 passed all seven CI checks and
merged/deployed as `496b9d30eaa1`. One Gateway now serves Slack and Discord, and the authenticated
Dashboard has one “打开 Nori” entry. All original Slack rows/configuration, four existing agent roles,
12 original Cron definitions and SEO files were preserved; all 4,990 old Discord profile files remain.
Real Slack tool/retained-summary checks and Discord resource/reset/restart/private-memory/public-scope
checks passed. The standalone Discord service is disabled and automatic updates resumed.
[Full evidence, limitations and recovery](../../archive/agent/shared-gateway-acceptance-2026-11-17.md).
This supersedes earlier pending/hold entries below and completes this cutover scope, not the full roadmap.

## 2026-11-17 — Shared Gateway cutover resumed

SA-M0 / #57; owner Codex. The owner lifted the migration hold and authorized deployment,
restarts and real Slack/Discord acceptance. The other deployment chat released its window.
All Slack state/capabilities must remain; Community starts with a fresh agent database while
retaining the old Discord profile and local files for recovery. PR #101 is deployed, but its
single-entry UI still requires the actual topology/configuration cutover.

Native rehearsal exposed legacy Slack governance fields in the standalone Discord backend config.
The candidate now creates a Discord-only query/identity profile without governance channels or
signing-key dependency. Community registration skips governance initialization; internal profiles
retain strict validation and existing tool registration. Focused profile/config/router tests:
18 passed; scaffold and native candidate schema validation passed. Live cutover and acceptance
remain pending; this entry does not claim production completion. Next: reviewed source delivery,
locked backup/cutover, data-preservation checks and actual channel/Dashboard verification.

## NORI-SEO-DATA — November 17, 2026

Owner: Codex. **LIVE CONNECTED / SCHEDULED; both native rehearsals verified.**
[PR #102](https://github.com/rein-protocol-foundation/nori-agent/pull/102) passed all seven
CI checks and deployed as `8aebca51a41775eb28d4a7cfe87356d9c3d6b6ef` at
21:51:40 UTC. Google service account uses `siteRestrictedUser` and read-only OAuth;
Bing's account-wide key is restricted to read methods in the collector. Both providers
successfully returned sitemap inventory and empty performance datasets from the OCI host.
Empty metrics remain unavailable, not zero. The native daily command rehearsal succeeded
in 2.257 seconds. Native main-agent skill discovery and private file modes passed.
The first weekly review wrote private files but misinterpreted rolling-window overlap and
the next Monday's date; it also speculated about permissions without an API error.
Those shortcomings were retained and the review prompt corrected. The second review succeeded
in 50.871 seconds, explicitly corrected the earlier claims and preserved the original. Daily
07:00 and Monday 07:15 PT jobs are enabled with delivery/failure alerts disabled. First
clock-triggered execution is future evidence. [Runbook](../reference/seo-data.md). No product milestone advanced.

## 2026-11-17 — PR #101 integration review

SA-M0 / #57; owner Codex. Resolved four documentation-only conflicts against `b2bab84`, retaining
both tasks’ evidence. 39 focused integration regressions passed. Review found that standalone
Community could retain global identity aliases despite sender-scoped DMs. The common memory
configuration boundary now rejects nonempty aliases without modifying the input or internal aliases;
8 focused configuration tests pass, covering standalone rejection and empty-map compatibility.
CI and final merge verification are tracked on PR #101. Shared migration/deployment remains on hold.

## 2026-11-17 — Shared Gateway Dashboard entry prepared

SA-M0 / #57; owner Codex; **implemented locally, not deployed**. The owner requires one Admin
Dashboard entry after Gateway consolidation. The landing page now shows one “打开 Nori” action
for a single configured Gateway and retains instance navigation for split deployments. The shared
candidate optionally generates a Dashboard config matched to the retained main port/basePath,
preserving authentication settings; native main display metadata becomes “Nori · 主助手”. Agent IDs,
Slack state, other agent capabilities and vendor source are unchanged. Channel labels remain useful
inside native sessions/settings; they are not separate management entrypoints.

Validation: 10 focused Dashboard/candidate tests pass, including login, persistent cookie restart,
proxy identity, WebSocket revocation and split/single navigation. Desktop/mobile synthetic previews
pass with one action and no mobile horizontal overflow. An initial test incorrectly expected unknown
paths to return 404; the existing Router fallback is outside this change, and that assertion was
removed. Shared live UI/channel acceptance is pending the blocked migration; no milestone advances.
Next: apply the candidate only with the actual shared cutover, then verify native Agents, WebSocket
and all retained Slack data. [Configuration and recovery](../../human/dashboard-zh.md).

## 2026-11-17 — Discord retention exception; draft PR publication authorized

SA-M0 private-memory boundary / #57; owner Codex; scope decision: project owner.
Shared-Gateway migration remains **BLOCKED/on hold** as requested. The owner permits discarding
Discord history/data when needed for consolidation, while preserving local files where feasible.
**All Slack data must be preserved.** Lossless Discord history import is therefore no longer a
mandatory gate; the November 16 SDK finding remains historical evidence, not a requirement to wait
for upstream before considering fresh Discord state. The current planner remains read-only and
shared activation remains disabled. Next, when migration resumes: prepare fresh Discord state,
inventory/backup local files, prove Slack data preservation and revalidate the shared topology.

This update authorizes branch push and a draft PR only, with no merge or production deletion/cutover.
Documentation/scaffold and diff checks cover this scope update; prior runtime evidence and its
limitations remain unchanged. No product milestone advances. See [current scope and evidence](../reference/community-private-memory.md).

## 2026-11-16 — Private Community memory activated; shared history migration blocked

SA-M0 private-memory boundary / #57; owner Codex. Deployed native owner/audience-scoped
session memory and approved request limits to the existing Discord Gateway, retaining its `main`
database owner. Root-owned public seed prevents unclassified history from writing into shared files;
main Slack configuration and running processes were preserved. A narrow model-free `rein_status`
health compatibility fix was deployed only in Discord's private router artifact; failed health cutovers
automatically restored configuration without deleting history. Corrected the existing backend's
308 bare-domain redirect to its canonical origin and rebuilt the native keyword index.

Real Discord passed DM reset recall, restart + reset recall, public-scope negative lookup, recovered
catalog retrieval and post-rebuild `memory_search`; real Slack executed the requested calculation
and returned 1147. Original 5 windows / 388 transcript event identities remain present. 71 focused
regressions passed; native memory and offline migration fixtures passed. An initial local regression
attempt lacked localhost permission; rerunning with permitted loopback passed. Real two-human-account
DM isolation and application-command reset remain unproven (text `/reset` passed); synthetic legacy
rotated-window `memory_search` can remain stale, so native `sessions_search` is required continuity.

Shared-Gateway migration remains **BLOCKED**: this OpenClaw pin exposes no supported lossless
cross-agent raw-history import. No vendor patch, ownership rewrite or history deletion was performed.
Configuration activation does not complete #57 or the wider product milestone. Next: upstream atomic
raw history export/import seam; preserve current isolated topology and coordinate releases.
See [implementation, evidence, limitations and recovery](../reference/community-private-memory.md).

## 2026-11-16 — Native Slack buttons for partnership test mail

SA-M3-01–05 / #59; owner Codex; PR #99. **IMPLEMENTED / LOCAL VERIFIED; button deployment
and real-user acceptance pending.** The leading-space command workaround is superseded by
native “批准并发送测试邮件”, “取消” and “刷新送达状态” buttons. Full draft preview remains in
the original thread. The plugin uses public native outbound and interactive registration APIs,
with persisted nonce/message/scope binding, current host authorization and membership checks.
Legacy commands and stored checkpoints remain compatible; no vendor changes or state migration.

Verification: 27 focused tests pass; full suite after merging main: 1441 passed / 4 conditional skips / 0 failures.
The pinned native Slack outbound adapter also preserves one exact card, action values and
thread receipt with injected transport.
The initial full-suite attempt in the incomplete worktree failed on missing dependencies; an
isolated verification copy with existing local dependencies passes without changing other worktrees. Real pinned loader/Gateway fixture `nori-partnership-6zW9cY`
passes distinct-process preparation/button approval/legacy command checks; seven button actions
produce POST deltas `[0, 0, 1, 0, 0, 0, 0]`, with zero model calls for decisions and one exact
synthetic email. It also verifies cancellation, duplicate no-op and delivered reconciliation.
Slack/provider transport remains synthetic. The earlier real command-based delivery evidence
below does not establish button usability. Next: updated PR CI/review, authorized deployment,
then actual Slack card/approval/test-recipient delivery verification. No milestone expansion.

## NORI-AI-NEWS bilingual and formatting correction — November 16, 2026

Owner Codex. **LIVE VERIFIED**. User requests Chinese and English editions in the same
Slack/Discord channels, without pagination and with concise local issuance timestamps.
Original 14 Chinese messages corrected in place; original delivery ledgers retained.
SchemaVersion 2 pairs both languages per event and preserves legacy receipt verification.
English supplements require exact original Chinese content/routes and complete receipts.
39 focused tests, scaffold, whitespace and 60 native fallback checks pass. Existing native
jobs now use the bilingual prompt. All 20 English supplement receipts confirmed; repeated
publication creates no duplicates. API readback matches all 34 messages; native clients show
rendered cards and concise times. A native Nori preview-only run generated and validated
two bilingual stories in 35 seconds, with no delivery; its disabled temporary job was removed.
Merge/rollout evidence is tracked in [PR #100](https://github.com/rein-protocol-foundation/nori-agent/pull/100).
The next scheduled bilingual run remains future evidence. [Runbook and evidence](../reference/ai-news.md). No unrelated milestone advanced.


## Scoped live acceptance closeout — November 16, 2026

Owner Codex / Astra High. Release d90578704cfe uses api.runtimeSource for stable summary worker identity and exact terminal native references for late reconciliation. 75 focused tests and native config/runtime loading pass. Only Slack restarted (PID533146); Discord/Router/Web PIDs unchanged. Real Slack reads confirm indefinite summaries, deletion tombstone persistence and a new single-run ACP verification with native_wait/complete surviving restart. The original pre-fix ACP flow still lacks settled evidence; no completion was fabricated. PR #98 remains open to avoid an unauthorized full-service restart. [Full evidence and limitations](../../archive/agent/task-lifecycle-activation-2026-11-16.md).

## Approved activation and scoped sandbox repair — November 16, 2026

Owner Codex / Astra High. Explicit approval now covers the private test channel task tools, continuation/context, thread replies and Slack-only restart, plus exact bubblewrap 0.9.0-1ubuntu0.3 and Ubuntu bwrap AppArmor profile. Native config validation passed; full configuration backed up. Only Slack PID changed. One package installed, zero upgrades/removals; global restrictions remain enabled. Actual ACP binary probe passes workspace write/outside write denial/host-loopback denial. Real Slack summary read/change/stop/copy deletion and scope denial observed; Nori stdin delivery independently passes18tests. Late terminal Task-to-Flow projection refusal remains a recorded blocker under repair; restart retention is pending. [Exact evidence and limitations](../../archive/agent/task-lifecycle-activation-2026-11-16.md).

## Indefinite summary copies and live task acceptance — November 16, 2026

Owner Codex, runtime-verified Astra High; implementation verified Sol High. Owner selected
indefinite server retention and preservation of Slack chat. Optional minimal summary storage uses
public native SQLite worker APIs, current owner/audience checks, pagination, reset continuity and
non-resurrecting deletion of retained copies only. No native database mutation, vendor edit or
history migration. 70 focused tests and 1436 full-suite tests pass, with 4 existing skips; actual
plugin loader passes. Native cleanup is simulated in fixtures, not a live-maintenance acceptance.
PR #94 conflict resolution preserved both independent document entries, 56 focused tests and seven
CI checks passed; merged/deployed as 66700d0 at 19:02:33 UTC. Slack configuration activation was
rejected by automatic approval review; exact settings await user confirmation. Existing ACP
produced two actual blocked runs and code independently passing 13 tests; startup required human
correction, so full autonomous development is not accepted. Native research delivered in the original
thread while ordinary chat/progress worked during execution; source review required two corrections.
A narrowly scoped distro bubblewrap/AppArmor repair is prepared but awaits explicit approval.
PR #97 review at f6dd3df has no findings; no feature activation or shared release yet. [Live record](../../archive/agent/task-lifecycle-live-2026-11-16.md),
[summary contract/rollback](../reference/task-summary-retention.md). No product milestone advanced.


Release follow-up: #97 final head passed all seven CI checks and merged as 9ed4cb2; updater completed at 19:50:59 UTC. Four services are healthy; all 69 protected static files retain identical content, mode and ownership. The Discord private plugin/launcher and root-owned public seed are preserved. Live native DB read was refused as locked, so no independent row-level history claim is made. rein-acp remains disabled; configuration and sandbox approvals are still pending. Rollback and limits are in the live record. No product completion advanced.

## Task stop/change, recovery and budget handoff — November 16, 2026

Tracking #58 / SA-M2-01–05. Owner: Codex, runtime-verified GPT-6 Astra Medium as requested.
**IMPLEMENTED / LOCAL VERIFIED; no new deployment or live acceptance.** Reused already-fetched
main `332cdf0` after discovering #87–#91 superseded the initial checkout. Prior tracked edits
were backed up in a retained stash, restored and merged with all upstream records; untracked PRD,
planning and runtime investigation files were preserved. No new commit/push/PR/merge to remote.

Added explicit pending/failed/confirmed/not-needed cancellation evidence, known-unlaunched custody
release for stop/deadline races, reconciliation on all-flow status, foreign-run wait rejection,
and concrete partial evidence/gaps at limits. No scheduler, vendor, mail or business-tool changes.
Ten new controller tests cover scope/stop/restart/limits/authority/ACP uncertainty. The budget
handoff test first exposed loss of concrete gaps, then passed after repair. See the
[contract and handoff](../reference/task-continuation-controls.md) for confirmation points and remaining windows.

Checks: 53 targeted pass; full repository 1418 pass / 4 conditional skips / 0 fail on the final version.
Final review additionally prevents a stopped supplement inheriting its predecessor’s known effects. Isolated two-process native seam passes.
Both probes initially hit sandbox loopback EPERM; permitted reruns used synthetic transports only.
M1 native probe failed waiting for an independent ACP cancel report, then passed standalone unchanged;
retain both results. Syntax/scaffold/local-link/diff and preservation checks passed.
Existing #91 real acceptance is referenced, not re-executed. Updated stale delivery-plan #54 next
steps to respect November 15 closure. No deployment, external send or paid inference occurred.

Remaining: new control races need separately authorized real-entry/provider acceptance; no exactly-once
or arbitrary-crash guarantee. Selected retention/delete is still unsupported and duration undecided;
ACP hard deadline remains unavailable. Next: review this local diff and authorize the bounded live
control acceptance if desired; monitor the intermittent M1 report observation failure. Rollback
reverts only this task's runtime/test delta; no state/history migration or deletion occurred.

Review follow-up: reproduced and fixed stale provisional cancellation evidence after native promotion;
54 focused tests and final full suite (1419 passed / 4 conditional skips / 0 failures) pass. Owner now authorizes the separate commit/PR and CI/review follow-up only.
Based on `64d0ff1` (#93); unrelated working changes remain uncommitted. No merge/deployment.

CI follow-up: run 43857871202 reproduced the cancelled ACP report fixture failure. The native background-task notice was present, but the scripted model recognized only the announce prompt. Added exact-current-run notification decoding and negative cases without changing production behavior or weakening delivery assertions. 55 targeted tests and native nori-task-loop-43csHm pass; CI/review rerun on the amended PR follows.

Review race follow-up: concurrent all-flow status during launch authorization could leave a known-unlaunched Flow stuck after its attempt was released. Reproduced, restored the Flow phase and cleared only obsolete launch uncertainty; restart reuses the same attempt. 56 targeted tests and final full suite 1421 passed / 4 conditional skips / 0 failures. PR #94 remains unmerged; final CI/review pending.

## NORI-AI-NEWS — November 16, 2026

Owner: Codex. **ENABLED / FIRST SCHEDULED DELIVERY VERIFIED**. Nine public feeds and
native daily 09:00 / Monday 09:15 jobs (America/Los_Angeles). On November 16 the daily
job started at 09:00:00.020 and sent nine stories as three messages per platform by
09:03:21; the 09:15 weekly run reused all eight original receipts without re-sending.
Slack desktop and Discord browser rendering verified, together with both native channel
payloads. Nine original-link buttons and no exposed Markdown or duplicate bodies observed.
28 focused Python and eight CI-scope tests pass; Python news tests now run in scaffold CI.
First interrupted weekly rehearsal is retained as failed evidence. No private runtime data or
unrelated shared-worktree changes included. [Exact evidence and recovery](../reference/ai-news.md).
Repository rollout: [PR #96](https://github.com/rein-protocol-foundation/nori-agent/pull/96).
Recovery: retain the native jobs and per-edition receipts across deployments.
No unrelated product milestone advanced.

## 2026-11-16 — Partnership production activation and Slack command identity

SA-M3-01–05 / #59; owner Codex. User authorized production integration and one real test
recipient. Production code/dependencies existed but plugin loading, optional tool admission,
command authorization, sender/recipient and mail credential configuration were absent.
Backed up private runtime configuration, reused existing Slack/Resend credentials and verified
sender domain, and enabled the fixed workflow in the existing private test channel for its
verified administrator. A real Slack prepare displayed an exact draft and durable checkpoint.
Approval then failed before dispatch: native Slack command authorization lowercases user IDs,
whereas the plugin required uppercase IDs. Normalize only ASCII Slack user IDs at the command
boundary; retain native authorization, live membership, configured approver and scope checks.
22 focused tests pass, including lowercase approval, forged/wrong identity rejection and duplicate
no-op. Live approval/send/reconciliation remain pending deployment of this compatibility fix.
No secrets or runtime records are included here; existing acceptance evidence is not overwritten.

Deployment follow-up: the owner explicitly authorized merging PR #95. All seven CI checks
passed and review had no findings. Merge `e2c4083` completed at 17:28:25 UTC; the normal
updater reported `updated` at 17:31:28 UTC, with all four application services active.
The original version-1 draft survived restart, still awaiting approval with no send intent
or receipt. The connected Slack sender appended attribution to the approval command;
strict argument validation rejected it before dispatch. The initial diagnosis of ineffective
computer-control input was incorrect: the owner's Slackbot screenshot showed that Slack
intercepts a leading `/` as an unregistered app slash command.

**LIVE TEST PASS, November 16 at 17:21–17:22 America/Los_Angeles.** Under the owner's
existing test-send authorization, Codex submitted the exact saved approval through the
authenticated administrator's Slack web UI with one space before `/partnership`. The original
version-1 checkpoint resumed after intervening deployments. Resend accepted the email to the
designated test address; read-only reconciliation matched the exact sender, recipient, subject
and body and recorded `delivered`. A repeated approval returned the same receipt and retained
the original decision/send-intent timestamps. [Slack acceptance and delivery evidence](https://reinprotocolf-e2q1425.slack.com/archives/C0C4L0YN814/p1794878546727399).
Runtime revision: `9ed4cb2`, including PR #95. This verifies the authorized test workflow and
provider-reported delivery, not inbox placement, reading, or real-partner outreach authority.
The preview, skill and runbook now explain plain-text submission with a leading space and no
connector attribution. These wording changes require publication; the working production
path uses the already deployed implementation. No runtime records or credentials committed.

## 2026-11-15 — Community runtime ticket accepted and closed

#54 / SA-M0-06; scope owner: project owner; record owner: Codex.
**COMPLETED under the owner-confirmed current scope.** The owner accepts existing
OpenClaw time controls and Rein admission/concurrency/daily-request budgets as
sufficient for Community. Concurrent Community subagent calls are not required.
Strict whole-chain deadlines, uncooperative-tool settlement guarantees and full
Gateway cancellation/reload/restart verification are deferred enhancements, not
completion gates for this ticket. Earlier BLOCKED entries are historical and
superseded for ticket status; their technical evidence remains valid.
GitHub #54 was updated with a scope note and closed as completed. No new runtime
implementation, deployment or live acceptance is claimed; other migration/privacy
gates remain unchanged. Existing evidence: 20/20 admission/routing regressions and
native diagnostic passed in the prior investigation. Next: no further implementation
for this scope; revisit only if stricter execution or concurrent child work is needed.

## 2026-11-14 — Community runtime/concurrency feasibility (#54 / SA-M0-06)

Owner: Codex. **LOCAL GAP REPRODUCED; implementation/product acceptance BLOCKED**.
Synced to `87416cc`, including merged #83/#84. The renamed canonical acceptance
record is `acceptance-evidence.md`; the pre-existing untracked
`product-acceptance-evidence.md` is preserved. Added an isolated native diagnostic
and [configuration inventory / narrow host proposal](community-runtime-limits.md).
The real schema rejects per-Community run timeout/concurrency, and the native queue
starts a successor before a timed-out held task actually settles. Cooperative
synthetic signal consumers settle; this is not provider/tool integration acceptance.
Existing admission/routing tests: 20/20 passed, including reload, dead-process recovery,
contention and fallback budget preservation. Initial fixture alias/roster setup failures
were corrected. No production code/config or upstream source changed; no external
send, paid inference, PR, merge or deployment. Full Gateway fallback/cancellation,
reload/restart and live acceptance remain pending. Next: obtain the narrow supported
host deadline/actual-settlement contract before implementing a Community adapter.

## 2026-11-15 — Super Agent scope and remaining acceptance plan

Owner: Codex; scope confirmed by the product owner. Updated PRD to v0.7 and aligned the feature
checklist, roadmap and acceptance index with the [remaining plan](../../archive/agent/super-agent-delivery-plan.md).
General tools use OpenClaw/native community integrations. Preserve completed mail and existing Rein
business tools; new internal business functionality follows general Super Agent acceptance and is
then led by Nori through development and acceptance. Added cross-business reuse and an isolated
coding-delivery acceptance contract. Public rollout/operations retain their independent gates.
Existing uncommitted runtime-limit diagnostics and document changes were preserved. No runtime code,
configuration, vendor, external tickets, publishing or deployment changed. Documentation checks are
recorded below after validation; product checks were not run and no product milestone advances.
Blockers: existing native limits and undecided retention remain, as listed in the plan. Next: assign
the next bounded integration/acceptance task; remote issue synchronization remains pending.


Validation: scaffold, local document links, preservation of pre-existing tracking records and diff whitespace checks passed. Runtime/product tests were not run (documentation-only).

## #58 scoped live acceptance PASS — November 15, 2026

Owner: Codex / verified Sol High implementation. PRs #87–#90 merged after seven green CI checks each and no unresolved findings. Final deployed ca5a384: same-owner A/B interrupted by actual OCI restart, recovered without human continue, corrected invalid spawn/review inputs in the same Flows, and both reached succeeded/complete. Actual merged Slack results independently checked. Original config restored; no active native tasks; histories retained. [Full evidence including failed attempts](../../archive/agent/task-continuation-live-2026-11-15.md). #58 updated; no exactly-once, arbitrary-crash or retention/delete claim.

## #58 durable success during drain — November 15, 2026

Owner: Codex / Sol High. PR #89 deployed with seven green checks. A deterministic live restart hit a distinct window: child turns succeeded during graceful drain, before parent review, then volatile agent.wait timed out after restart. Verified pinned native lifecycle only publishes owner-fenced successful tasks after execution and completion capture settle, excluding sessions_yield. Narrow durable-success fallback and final retest in progress. Prior actual A/B research delivery remains verified. [Evidence](../../archive/agent/task-continuation-live-2026-11-15.md).

## #58 final-review input correction — November 15, 2026

Owner: Codex / Sol High. PR #88 deployed after seven green CI checks. Real two-task restart delivered both complete research results automatically in Slack, but complete reviews with textual no-gaps failed Flow closure. Follow-up rejects contradictory completion fields before consuming review/budgets; 40 targeted tests plus syntax/scaffold/diff pass. Fresh closure acceptance pending. [Evidence](../../archive/agent/task-continuation-live-2026-11-15.md).

## #58 successful-run settlement follow-up — November 15, 2026

Owner: Codex / Sol High. PR #87 merged, seven CI checks passed, deployed e279e91. Same-owner live test verified invalid-name correction and automatic supplement for BOTH interrupted tasks. Final review blocked because native wait returned a valid successful terminal receipt with stale livenessState=working. Follow-up repair and fresh live test pending; [evidence](../../archive/agent/task-continuation-live-2026-11-15.md).

## #58 continuation restart repair — November 15, 2026

Owner: Codex with verified Sol High implementation. In progress: preserve prepared assignment on invalid native taskName; reconcile provisional subagent cancellation through the public native API; permit authorized current managed completion review through the M1 report-only boundary. Prior failed live evidence retained. 29 targeted tests and scaffold/diff checks pass. Full run: 1383 passed / 4 skipped; missing local Lobster dependency caused one file import failure, repaired by frozen install; that file then passed all 18 cases. Native fixture failed SQLite worker cleanup; existing native config excluded selected tests. PR #87 CI and live Slack/restart evidence pending. User authorized PR merge, deployment and scoped live test; no product milestone advancement before evidence.

## NORI-BRANDING — November 14, 2026

Verification follow-up: native Router browser smoke passed (synthetic providers); live Slack
readiness returned HTTP 200/ready and configuration comparison proved only the requested
channel entry changed.

Owner: Codex. Authorized live configuration fix adds the deployment channel to the
existing Slack reply allowlist (16 → 17); bot/user inventories agree, all bot memberships
confirmed. A private backup preceded atomic replacement under the updater lock;
configuration hot reload and Socket Mode reconnection were observed. Existing sender
restrictions and mention gates preserved. No application deployment or chat send.
Project-owned Router/host-guard copy now uses Nori locally; 51 targeted tests pass.
Native Slack denial is hardcoded upstream before reply hooks: full branding remains
blocked on the [proposed public presentation interface](../reference/nori-branding.md). Next:
upstream interface review, normal source deployment, then real-user acceptance.
PR #84 deployed because every merged main PR triggers deployment; docs-only filtering
is absent. Existing unrelated checkout edits were preserved.



## 2026-11-13 — Slack emoji reaction permission repair / #77 / C02 support

Owner: Codex. **LIVE API VERIFIED; configuration-only maintenance** (America/Los_Angeles).
Using the deployed bot credential, `reactions.add` failed with `missing_scope`, explicitly
requiring `reactions:write`. Added only that Bot Token Scope to the existing Nori app and,
after the operator confirmed the authorization form's terms, completed workspace reauthorization.
The existing `incoming-webhook` scope required a channel selection; the operator confirmed
`#nori-alerts`, where Slack recorded an integration-added notice. No webhook secret was copied.

The unchanged deployed credential then passed `auth.test` with the same bot identity and
`reactions:write` in `x-oauth-scopes`. On the same existing operator message, adding `eyes`
returned `ok: true`; read-back through existing `conversations.history` permissions confirmed
the bot's reaction. Removal returned `ok: true`, and read-back confirmed cleanup. No
`reactions:read` or other scope was added. Slack service remained active with the same PID;
the live tracked checkout stayed clean. No credential replacement, restart, code deployment
or new test message was needed. Rollback: remove the added scope and reauthorize if required;
this restores the original reaction failure.

The operator subsequently reported that the repair succeeded. This is operator-reported
confirmation, separate from the API evidence above. No blocker remains for the reproduced
API permission failure. Automatic acknowledgement timing,
model-selected reactions and other conversation types were not retested; this is not full C02
or product acceptance. Next: observe the next normal mention for end-to-end acknowledgement
behavior. No product milestone advances. Local scaffold and diff checks passed;
no code tests were required for this OAuth-only repair.
Documentation follow-up: acceptance records use the functional filename `acceptance-evidence.md`;
repository links and the development instructions were updated without changing acceptance status.
[Slack method/scope requirement](https://docs.slack.dev/reference/methods/reactions.add/).

Merge follow-up (2026-11-14, Codex): synchronized PR #84 with main after PR #83 merged;
retained both branches’ records across all four conflicted documents and the functional
acceptance filename. Scaffold, link/preservation and diff checks passed; CI tracked on PR #84.

## 2026-11-13 — PR #83 CI follow-up / SA-M1-01–05 compatibility

Owner: Codex. **LOCAL VERIFIED; remote CI/review pending**.
Run `43525515709` failed the existing Slack task-loop assertion that an old ACP result cannot
satisfy replacement scope. Local `nori-task-loop-WcMVwe` reproduced it: the native task remained
cancelled, but the model prompt lacked the old-scope restriction. Native lifecycle inspection and
trace confirmed prompt assembly precedes `before_agent_run`. The task-loop prompt hook now reads
the owner-bound native task directly; the plugin wrapper awaits it. Admission and tool gates remain
in place. The regression fixture waits for a standalone cancelled report before requesting the
replacement, so coalescing cannot hide this ordering defect. No vendored code changed.

Checks so far: 21/21 task-loop tests; full suite 1397 total / 1393 passed / 4 existing conditional
skips / 0 failures; scaffold and diff checks passed. The earlier CI/local failure is retained above.
Native probes `nori-task-loop-bQmAto` and strengthened `nori-task-loop-VDTCWA` pass; the latter
requires an independently delivered cancelled report before replacement. Product acceptance and
live operations remain unchanged. Next: push and follow latest-head CI and review on PR #83.

## 2026-11-13 — SA-M3-01–05 / #59 partnership test workflow

Owner: Codex (runtime-verified Astra Medium, explicit user override), one verified Sol High
implementation worker. **IMPLEMENTED / LOCAL VERIFIED; product acceptance pending**. Clean base
`3942608`, reused checkout on `tempest/partnership-test-workflow`. [Runbook and recovery](../reference/partnership-workflow.md).
M1 #74 is merged. M2 #58 is owner-closed, but its final delivery evidence is not independently
verified; the separate `48856e8` checkout has preserved uncommitted continuation work and its
committed probe records blockers. No M1/M2 acceptance or unrelated completion was inferred.

The optional plugin reuses public Lobster `2026.9.13`, trusted native Slack command identity and
existing membership checks. One fixed template pauses on exact material; model-free human
approval binds workspace/account/channel/session/thread, approver, task/version and checkpoint.
A deterministic native preview precedes usable approval. Durable intent precedes the only Resend
POST; unknown outcomes never retry automatically. Receipts distinguish accepted and delivered.
The real restart probe exposed ephemeral plugin-capture template paths; immutable digest-keyed
copies in private profile state now preserve native resume dependencies without vendor edits.

Checks: 21/21 focused tests, full repository suite 1394 total / 1390 passed / 4 existing opt-in
skips / 0 failed. Native `nori-partnership-qS7WYp` passes enabled/disabled loader inspection,
actual ingress/commands, different-PID restart, exact approved send, cancellation, unauthorized/
wrong-thread/duplicate/post-cancellation decisions and receipt reconciliation. Only one synthetic
provider POST; decision commands invoke no model. Earlier fixture evidence-state and captured-path
failures are retained in the runbook. No live transport/model/provider calls, production config,
publish, merge or deployment. Real Slack approval, operator-designated real test recipient and
deployed profile/provider evidence remain pending. Next: local review, then separately authorized
live acceptance. Product checkboxes, M0 and AC01–AC20 remain unchanged.

Final compatibility checks: existing `verify:plugin` passes all three native loader profiles;
native discovery passes all nine workspace skills including `nori-partnership-draft`; scaffold,
diff and clean tracked vendor checks pass. After the final interrupted-preview status clarification,
the 21 focused tests pass again. Remote CI was not run at that handoff.

Publication follow-up: the owner authorized committing, pushing and opening
[PR #83](https://github.com/rein-protocol-foundation/nori-agent/pull/83). Commit `92f5773` contains
the implementation. After the initial base check at `3942608`, M2 PR #82 merged as `50b1275`;
this branch incorporates it, preserving both sets of documentation and both verification commands.
M2 delivery is now available in [its runbook](../reference/task-continuation.md), superseding the initial
unverified-delivery observation above; M2 product limitations and live acceptance remain open.
Remote CI/review remain pending. No PR merge into main or deployment is authorized.
After synchronization, the full suite passes: 1396 total / 1392 passed / 4 conditional skips /
0 failures; scaffold and staged diff checks pass. This regression does not establish M2 live acceptance.

## 2026-11-14 — #58 authorized live restart observation

Owner: Codex. Partial observation, not acceptance. Real Slack A/B tasks and OCI restart on
`87416cc7`: A was interrupted, B lacked an accepted receipt before restart; automatic combined
status reply reached Slack. Delayed ingress/follow-ups created different owners and an extra flow,
so same-owner coalescence was not tested. Missing review revision, overclaimed unknown outcome
and pending cancellation remain. All test stop intents persisted; original config restored.
[Evidence and next steps](../../archive/agent/task-continuation-live-2026-11-14.md). No source fix or milestone advancement.

## 2026-11-13 — #82 review: unmanaged M1 replacement compatibility

Owner: Codex. Addressed review comment 4561989210: continuation now accepts the exact
replacement authorized by the existing M1 hook after cancellation and run settlement,
only when the predecessor is not a managed-flow attempt. The internal handoff carries
native predecessor IDs; model text alone cannot grant an exemption. Existing M1 membership,
runtime, exact-task and one-shot checks run first. Managed assignments retain their gate.
Static syntax/transpile, scaffold and diff checks passed; tests/probes/acceptance were not
run per owner instruction. PR #82 is the delivery; product acceptance and native limitations
remain unchanged. Next: review the pushed correction and CI; no merge or deployment.

## 2026-11-13 — SA-M2-01–06 / #58 native continuation core

Owner: Codex orchestrator / runtime-verified GPT-6.1 Sol High implementation worker.
**CORE IMPLEMENTED / STATIC CHECKS ONLY; no product acceptance.** Added opt-in
`rein_continuation` using native managed Flow state, session inventory, system wakes and existing
M1/native spawn controls. Durable goals/criteria, scope revision, stop intent, accepted run links,
attempt/deadline/no-progress bounds, semantic review/supplement and restart reconciliation are
implemented. Same-owner/audience replies may combine flows; pending terminal reports replay while
native retention keeps them, with receipt explicitly pending/uncertain.

Checks: three runtime `.mjs` syntax checks, TypeScript transpile syntax diagnostics, changed JSON
parsing, `node scripts/check.mjs` and `git diff --check` passed. These are static checks, not
behavioral evidence. No tests/probes/acceptance were run or added; no Gateway, provider, real
Slack, deployment, publishing or external sends. Prior synthetic evidence is historical only.

Remaining: SA-M2-06 selected retention/deletion unsupported (native terminal cleanup fixed at seven
days); launch/stop has no atomic native transaction; ACP deadline is reconciliation-time rather
than hard timed termination; pending reports may repeat because parent receipt is not established.
[Detailed contract and limitations](../reference/task-continuation.md). Product checkboxes stay open; M3 is
out of scope. Next: parent review and handoff, without enabling production or claiming acceptance.


## 2026-11-12 — SA-M2-01–06 / #58 native continuation seams

Owner: Codex orchestrator (Astra High), same verified Sol High CLI worker. **BLOCKED;
PRODUCT NOT IMPLEMENTED.** Isolated `tempest/m2-native-continuation`, base `1280a75`.
PR #74 was open at initial branch preparation, then independently merged with all head checks
successful; its merge tree equals the original `95f1eac` baseline. Only this local branch was
fast-forwarded. [Full evidence, failures, commands and upstream proposal](../reference/task-continuation.md).

A real fixed-pin loader/Gateway probe verified one known-owner flow across two processes,
senderless startup wake through Router/M1, fresh completion→eligibility supplement, active
completion injection, actual task/run linkage and original-thread delivery after unrelated chat.
Two observed gaps prevent selecting the general product implementation: local keyed state is
restricted to bundled/official plugins, and same-session events from distinct original threads
coalesce into one automatic reply route. The latter remains an intentionally failing acceptance
assertion. Known-owner fixture recovery is not dynamic owner-discovery or product authorization.

The native build and 61 targeted decoder/M1/ACP/#66/Router tests pass. Earlier fixture-decoding
and assertion errors are retained alongside the passing single-case evidence. Product code,
config and skills are unchanged; full product cancellation/budget/unknown-effect/retention
verification and live Slack/research/Codex/production acceptance were not performed. No production
retention value was selected. Final parent checks are appended to the evidence runbook.
Next: review the minimal supported storage and per-event reply contracts, then continue #58.
No vendor source changes, sidecar history platform, custom scheduler, push, PR, remote merge,
deployment, real sends or M3 work. A local diagnostic commit is the handoff, not completion of #58.

## 2026-11-13 — SA-OBS-02 zero-usage failure accounting

Owner: Codex. DEPLOYED / LIVE PREVIEW VERIFIED. Per operator instruction, identified-model failed
attempts with explicit zero token counters and zero recorded cost count as $0
in receipts, even when native priced=false. Unknown models, missing counters and
nonzero usage remain unknown; source ledger, rates and delivery state are unchanged.
Checks: receipt/source tests 35/35; scaffold/diff and all PR #80 CI passed.
Deployed `400019cf2b01` at 2026-11-13 09:41:23 UTC. Integrated November 6 preview:
DeepSeek 121 attempts / 1 error / $0.3136786682 / zero unpriced; daily known cost
unchanged at $0.3846581493, two unresolved auto records remain. Source coverage
complete; no manual send. No milestone advancement.


## 2026-11-12 — SA-OBS-02 usage coverage correction

Owner: Codex. **DEPLOYED / LIVE PREVIEW VERIFIED.** The operator traced the OpenAI
dashboard comparison to local OpenCode, not Nori. Read-only SQLite/zstd and
isolated ACP inspection nevertheless confirmed real omissions: direct Qwen
requests across Nori profiles and Codex runs under the dedicated ACP account.
No account-wide dashboard total is imported and native catalog rates remain
unchanged. Three historical Bailian auto records lack actual model identity;
unknown costs remain explicit with a superscript marker on the known subtotal.

Implementation adds optional configured profile registries, direct usage and
owned Codex imports, with sanitized isolated-account exports and source-aware
deduplication. The sender preserves native scheduling and delivery state; failed
exports stop before generation or sending. Checks: Node 43/43, nested sender
Python 17/17, native Magpie pricing/restart/stdin-export integration 1/1, scaffold
and diff passed. A sanitized metadata replay matched 94 missing calls and
1,614,503 tokens; all seven live agent databases had zero archives at audit time.
The first full run exposed an existing worker fixture URL-encoding bug in paths
with spaces; using fileURLToPath restored its 8/8 test pass. After integrating current main, the full suite passed: 1372 tests, 1368 pass,
4 conditional skips, zero failures. The new native integration was also run
explicitly and passed. PR #78 passed all CI and deployed as `262878681fa6` at
2026-11-13 02:44:06 UTC; all four services are healthy. Live native refresh accepted
94 records, then accepted 0 / skipped 94 on repeat. Seven daily previews total
479 attempts, 14,520,939 tokens and $1.0706050245 known estimated cost, with four
unpriced records. The protected-account exporter and integrated sender preview
passed. Provider/channel configuration equality checks passed; no price or routing
change. Existing delivery records and images remain intact; no correction was sent.
The existing 09:00 LA job ran successfully on November 12 and remains enabled for
November 13. First scheduled delivery using the expanded sources is pending.
No product milestone advances.
See [runbook and rollback](../reference/daily-agent-receipt.md).

## 2026-11-12 — Slack task-loop functional naming

Owner: Codex orchestrator and verified Sol High worker. **IMPLEMENTED / LOCAL VERIFIED**.
Six task-loop files, decoder symbols, fixture IDs/markers/env, imports, links and the
`verify:slack-task-loop` command now use functional names. AGENTS.md records the naming rule.
PRD SA-M1-01–05 and historical evidence paths remain for traceability; no milestone advancement.
The first renamed native run (`nori-task-loop-8Q0JNO`) failed because an explicitly skipped
pre-execution tool call counted as completed in the synthetic model. The fixture now excludes
only that exact skip marker, while counting errors with uncertain effects to prevent blind retry.
Production task-control logic is unchanged. Final checks: 20 targeted tests, scaffold/diff checks,
and actual renamed native loader/Gateway run `nori-task-loop-5tplBg` passed. Earlier failed
evidence remains retained. No vendor edits, live operations or deployment. Next: review this
naming follow-up; real Slack acceptance remains separate. [Runbook](../reference/slack-task-loop.md).

## 2026-11-12 — SA-OBS-02 Provider receipt layout

Owner: Codex. Status: **DEPLOYED / MANUAL LIVE VERIFIED**. User selected Day Card
style/icon reuse with the existing server sender. PR #75 passed all CI and deployed
`33c44dc268b590acf1d92c8af7afeae1bf7ce9ae` at 10:38:56 UTC. Four app services healthy.
Node 13/13, Python 12/12, scaffold/diff and actual/synthetic visual checks passed.
Nori sent `provider-v3` file `F0CH5NH47Q9`; Slack read-back confirmed message
`1794480068.252469` and repeat invocation returned `already-sent`. Original and
`pricing-v2` delivery records remain. Provider/model rows contain USD costs only;
token summary/cache-hit rate/unpriced count are at the bottom.

Price audit correction: an absent catalog field on built-in subscription model
selections does not mean missing prices. Native maker-price fallback already covers
current Gemini/Sol/Terra models. An unnecessary native catalog edit failed; the
providers file was restored byte-for-byte and Router restarted. The original public
metadata/catalog plus a credential-free synthetic native ledger priced 10/11 stored
model entries with no new mappings. The exception is retired unused Gemini 3 Pro;
three historical `auto` records lack actual model identity. No invented prices,
live ledger edits or credential/endpoint/model changes were retained.

[Runbook/evidence](../reference/daily-agent-receipt.md) records limitations and rollback.
Next: observe first clock-triggered delivery. No broader product milestone advances.

## 2026-11-12 — SA-OBS-02 receipt pricing and corrected delivery

Owner: Codex. Status: **IMPLEMENTED / TARGETED VERIFIED; rollout pending**.
The follow-up defaults China Token Plan imports to native `alibaba-cn` catalog
pricing, puts model/usage/estimate in the receipt main body, and adds an explicit
revision key for an authorized correction without deleting original delivery state.
Native synthetic verification passed: mapping reprices history, preserves subscription
endpoints/key/models and ledger bytes, and rollback restores unknown pricing.
Importer/native tests: 19 passed. Renderer/sender targeted checks and full CI will be
recorded in the separate PR. Next: merge only after passing checks, deploy, apply
native catalog mapping to the existing private profile, preview and send `pricing-v2`
to #nori-alerts, independently read back the file and confirm deduplication.
The user explicitly authorized this PR, merge/deployment and one corrected send.
[Runbook](../reference/daily-agent-receipt.md) includes private rollback, catalog estimate limits
and revision recovery. Live acceptance evidence will be recorded in the PR after
execution; no broader SA-OBS-02 milestone is completed by this correction.


## 2026-11-12 — SA-OBS-02 / #68 daily receipt

Owner: Codex. Status: **DEPLOYED / ENABLED; MANUAL LIVE VERIFIED**.
The user explicitly authorized Slack `files:write` and reauthorization, merging
PR #72, deployment, daily 09:00 America/Los_Angeles delivery to #nori-alerts and
one verification send. Slack app reauthorization completed; `auth.test` against
the active host bot confirmed `files:write` and `chat:write` without replacing
credentials. All PR CI passed; merge `831093f8bba3ba70953bdde0cd14403cabf6815c`
reached healthy deployment at 2026-11-12 09:19:57 UTC. Four app services were active;
private state was preserved and the previous release remains available for rollback.

The 0600 runtime receipt config uses the existing native Slack media directory.
Native authenticated Gateway RPC created exactly one declaration
`nori-daily-agent-receipt-v1`, job `bd36ddb1-8aef-4fa5-b89c-c160f51797ca`.
It is enabled with `0 9 * * *`, `America/Los_Angeles`, exact timing, command payload
and no extra scheduler delivery. No gateway trust/authentication setting changed.
A manual `cron.run` executed the same job successfully (exit 0, 13.862 seconds).
The sender recorded file `F0CH51GJH8R`; Slack independently returned the PNG from
Nori at message `1794475251.025539` in `C0CG9BQQ4Q0`, and file read-back succeeded.
[View verification message](https://app.slack.com/archives/C0CG9BQQ4Q0/p1794475251025539).
Scheduler `deliveryStatus=not-requested` is expected: its command sends the image
and persists the confirmed native file ID; scheduler text delivery is disabled.

Checks: targeted Node 10/10 (real PNG render), nested Python sender 6/6, scaffold,
all CI and full regression 1324 / 1322 pass / 0 fail / 2 existing skips.
The full regression used a no-space checkout after an existing URL-encoded-path
worker-test failure; its initial plugin links were also completed before passing.
The production PNG was visually inspected before delivery. Private usage artifacts
remain ignored. [Runbook](../reference/daily-agent-receipt.md) contains scope and rollback.

Next: the first clock-triggered run is November 12, 09:00 PST; it should deduplicate
the already-sent November 11 receipt. The next new report is November 13, 09:00 PST.
Clock-triggered acceptance is pending, not inferred from the successful manual run.
Unknown API prices remain unknown; direct ACP and internal-agent/channel attribution
are outside this slice. SA-OBS-02 / #68 and broader product milestones remain open.

English | [简体中文](implementation-and-deployment-zh.md)

## SA-M1-01–05 / #60 PR follow-up (2026-11-12)

Owner: Codex. User authorized branch push, PR creation and CI/review fixes; no merge/deployment
or next task. [PR #74](https://github.com/rein-protocol-foundation/nori-agent/pull/74) is open.
Merged main `4d62769` as `c67ae12`, preserving both documentation histories. Initial combined
suite lacked main's locked PNG dependency; after installation: 1346 tests / 1343 pass / 3
conditional skips / 0 fail. Automatic Codex review of implementation `46b7be3` completed with
no findings. Current remote checks/review are recorded on the PR; next: finish those checks and
report. [Evidence](../reference/slack-task-loop.md). Real Slack/research/Codex acceptance remains pending.

## SA-M1-01–05 / #60 native task loop (2026-11-12)

Owner: Codex orchestrator; same verified Sol High CLI worker implemented the slice; parent
reviewed and completed native integration verification. Status: **IMPLEMENTED / LOCAL VERIFIED;
product acceptance pending**. [Evidence, earlier failures and limits](../reference/slack-task-loop.md).
The optional existing ACP plugin mode and channel-independent skill use native Task/Flow/session
ownership, current membership, bounded ACP harness/cwd, status and cancellation plus fresh
user-directed delegation. No new task store, scheduler or coding harness. Existing main/development
bindings and Magpie policy remain intact. Cancelled outcomes retain partial/uncertain-action
reports; pending/failed cancellation cannot authorize replacement. Rollback disables the plugin
entry; setting taskLoop=false selects the legacy restricted controller and is not rollback.

Final expanded native run `nori-m1-PzyVU6` passed: actual pinned loader/Gateway/native research and
ACP runs, real task/run IDs, shared-member controls, foreign-scope/revoked read denials, unrelated
chat, original-thread shortlist/results, research stop/change, and ACP pending/settled/failed
cancellation. Transport, model, research sources and ACP backend are synthetic. Immediate ACP
canonical lookup can lag acceptance: report the actual run/session and resolve on the next
request; never respawn. ACP Task rows hold 160-character summaries; full goals/criteria and
predecessor links are verified at the accepted input/native backend boundary, not invented in
Task storage. Earlier failed decoder/timing/storage assertions are retained in the evidence page.

Checks: 19 targeted tests passed; full Node suite 1333 tests / 1331 passed / 2 existing conditional
skips / 0 failed; existing ACP and #66 Cron/native-child regressions, plugin loader and skill
discovery passed. Scaffold/diff checks and vendor cleanliness are verified for the local handoff.
CI includes the new native fixture; remote CI was not run. No live data/provider calls, outreach,
push, PR, merge or deployment. M0/M2/M3 and product checkboxes remain unchanged. Next: review the
local commit and separately authorize real Slack/research/Codex acceptance; stop at #60.

## On-demand usage summaries (2026-11-11)

Task: DEV-USAGE-03. Owner: Codex orchestrator. Status: documentation updated.
Supersedes the earlier mandatory per-reply reporting policy: ordinary Q&A, discussion and progress
updates do not trigger usage collection. Report only at development completion, handoff or an
explicit user request, using one line by default. Reuse the verified reader and batch the query
after the final necessary verification in the same tool call; handoffs/explicit requests without
pending checks may query once. Detailed breakdowns remain available when needed or requested.
Verification: Scaffold and diff whitespace checks, plus the documented compact usage query, are
run together at handoff; results accompany the final response. No product tests, deployment or
milestone advancement. Blockers: none. Next: apply this policy to subsequent tasks.

## Codex session usage reporting (2026-11-11)

Task: DEV-USAGE-02. Owner: Codex orchestrator. Status: completed documentation update.
Root `AGENTS.md` now requires reading actual Codex session usage before reporting missing values;
[the handoff guide](agent-token-usage.md) includes an executable read-only query, field mappings,
turn/task boundaries, cumulative-session fallback and duplicate-count prevention. PATH CLI 0.162.1
and daemon CLI 0.167.2 do not advertise a `usage` subcommand; the documented fallback reads native
`token_usage_record` / legacy `token_count` records for the exact current thread. No new inference
or account-wide quota query is needed. Actual usage and raw logs remain outside the repository.

Verification: documented query executed against the current session; runtime turn identity and
input + output = total checked. `node scripts/check.mjs` and `git diff --check` passed.
Product tests, paginated-history fallback and other CLI versions were not tested. No deployment,
configuration change or product milestone advancement. Blockers: none for this documentation task.
Next: use the query before final reports; check the installed interface/schema if storage changes.

## PR70 Console host-policy persistence review fix (2026-11-10)

Owner Codex; America/Los_Angeles; base `500fd4b`. PR title:
**Fix scheduled tasks requiring an online Slack user**. Local fix complete; remote CI/reviewer
approval and merge remain the parent workflow, not performed by this worker.

The reviewer identified that Console compilation omitted the two host authority policies and
entry replacement erased them every polling cycle. Four actual compile/merge/sync reproductions
failed before the fix. Host Dashboard/configuration is now the single source for
`trustedSlackChannels` and `nativeAgentRoutes`: merge preserves own properties, discards generated
defaults for absent host fields, and revalidates the result against the new routes. Console settings
contain no duplicate authority. Explicit empty lists/maps remain empty; omitted creation policy
tracks current development channels. Removed qualified routes reject publication instead of
silently widening Provider eligibility. Automatic recommendation repair waits for validation;
invalid host-policy saves preserve both host and Console files. Validated intent is persisted
before key/config publication; post-publication activation failure leaves keys disabled and
settings coherent with the host. Legacy pause/tightening behavior remains covered.

Run12: **96 Console/Router tests passed**; full Node **1314 tests / 1312 pass / 0 fail / 2 existing
conditional skips**; scaffold, source links/examples and diff-check passed. Persistent fixtures
exercise refresh, save, catalog expansion/removal, close/new sync instance/init, explicit empty
revocation, implicit inheritance changes, runtime route restrictions and post-publication failure.
Optional `node scripts/verify-router-console.mjs` **could not start** because the prepared Magpie
binary is absent (`magpie_dependency_not_prepared`); no install/build was attempted. This is not a
passing native UI check. Logs: `/tmp/sa-ops-run12-reproduction.log`,
`/tmp/sa-ops-run12-targeted.log`, `/tmp/sa-ops-run12-node-tests.log`,
`/tmp/sa-ops-run12-check.log`, `/tmp/sa-ops-run12-native-console.log`,
`/tmp/sa-ops-run12-links.log`. [Configuration semantics](../reference/slack-development.md#console-refresh-and-host-policy-ownership).

Next: parent review, then authorized commit/push and CI/reviewer verification before merge.
No commit/push, PR message, merge, deployment, production or vendor change was made here.
This new review task does not advance product milestones; prior verification entries below are historical.

## SA-OPS-01 / #66 native execution fix (2026-11-10)

Owner Codex; date 2026-11-10, America/Los_Angeles. Implementation base `b36f21b3`, initial
investigation base `ac8d766`, native pin `4a11f89`; #61/#69 merged.
Status: **IMPLEMENTED / LOCAL VERIFIED; no production or product acceptance**.
Native execution ownership replaces the historical grant-view/BLOCKED premise. Ordinary trusted
Slack and ACP need no Foundation role; business privileges remain. Creation/expansion requires
current trusted Slack ingress, an approved Agent and native creation permission (`commands.ownerAllowFrom`).
Description audit is informational and owner-scoped; errors/deadlines explicitly block.

[Source and evidence](../reference/sa-ops-native-authority.md) cover actual native Cron create/update/declare,
two-user audit, disable/enable/remove, public creation/spawn/send refusal, restart, senderless
execution with an explicitly eligible development-subscription Agent default and job override,
and announce delivery. Real native child spawn, senderless execution and parent result are also
exercised, with synthetic transport and loopback model. Both ordinary and native fallback remain;
every native candidate is checked for eligibility, including scoped stream fallback before any
candidate credential/network access. Public configuration reachability uses native-normalized IDs
and detects indirect spawn/send paths while preserving isolated internal collaboration.

Run11 checks: **31 targeted tests passed** (creation/Provider/usage, scoped stream and fixture parser);
**7 native projection cases plus disabled Router entry passed**; complete Node **1309 tests /
1307 pass / 0 fail / 2 existing conditional skips**; scaffold, local/pinned source links and
whitespace passed. Real loader three modes and membership-only native ACP E2E passed again.
The pinned build (4m56s) was reused. Logs use `/tmp/sa-ops-run11-*`; exact commands and retained
native fixture evidence are in the report. Earlier fixture metadata-selection failures are fixed:
synthetic model parsing excludes internal metadata blocks without changing native input/permissions.

Native enable can commit then return an upstream `scheduleErrorCount` output-schema error; actual
store state is checked and the mutation is not retried. Live Slack/production/paid Providers,
complete memory maintenance, broader child continuation, active cancellation/revocation races and
all message-tool audiences remain unverified. Actual bounded child launch/result is verified;
projection alone is not called memory acceptance. M0/M1 and governance acceptance stay open.
Next: review the bounded diff and known native return-contract limitation, then use the already
authorized parent commit/push workflow for PR70. This worker made no commit/push/PR update,
external send, merge or deployment, and started no other Issue. Native Dashboard/configuration
remain the management path.

## Super Agent v0.6 native-first revision (2026-11-09)

Task: SA-D01–10 / SA-M0–M3 / SA-OPS/ROUTE/COST/OBS. Owner: Codex for documentation; project owner for product decisions; implementation assignees pending. Status: PRD/checklist/roadmap and GitHub tickets revised; no new runtime acceptance. [PRD v0.6](../requirements/super-agent-nori-prd-en.md) supersedes the earlier default-disabled Dynamic Router and extension-first implementation assumptions. M1 Slack/native research and existing ACP coding is first; M0 remains independent. Reuse native agents, sessions, memory, Cron, subagents, Dashboard, Magpie quotas and community integrations before adding thin adapters. ACP clients retain native login/subscriptions. Community defaults to Bailian Qwen instant/thinking-off with bounded per-question escalation; Slack defaults to dynamic with persistent manual control; Cron retains its effective fixed model.

Tracker #65 and #54–#60 were updated; new #66 tracks trusted Slack/system Cron authority (including the previously diagnosed skill review failure), #67 Qwen-first/quotas and Slack control, #68 channel usage/Axiom and native Cron reporting at 09:00 America/Los_Angeles to #nori-alerts with 80% configured-allowance alerts. Estimates, native exhaustion and unknown ACP usage remain explicit. Retention duration (formerly fixed 30 days) and M3 first-release necessity remain product parameters; actual native seams and Axiom query access remain unverified. Next: assign bounded integration slices and collect exact-version behavior evidence. Validation: Markdown links/ID mappings, Scaffold, diff scope and GitHub read-back; no application suite, paid inference, code/configuration change, production replay, commit or deployment.

### Earlier recovery checkpoint (historical; decisions below superseded by v0.6)

## Super Agent recovery and scope review (2026-11-09)

Task: SA-D01–07 / SA-M0–M3. Owner: Codex for this documentation checkpoint; project owner for scope decisions; implementation assignees pending. Status: evidence/checklist refreshed, scope decisions pending. Read the [feature checklist](super-agent-feature-checklist.md). #49–#53 are merged; #61 remains open at 8e260a64 with successful exact-head CI. This refresh records current GitHub state and preserved local SDK work; no new runtime acceptance or deployment is claimed. The earlier production observation is historical. The user's instruction is to review the whole PRD before resuming implementation. The owner confirmed Slack task delivery first and shared-Gateway/Discord migration as an independent PRD milestone. PRD v0.5.2 records this dependency change; M0 public criteria remain intact. Scope issue: [#65](https://github.com/rein-protocol-foundation/nori-agent/issues/65). Other feature cuts are not approved. Next: resolve SA-D02a/03–07, then resume bounded work. Verification for this update: documentation/link consistency and GitHub read-back only; no application suite, paid inference or production changes.


## Codex development delegation configuration (2026-11-09)

Scope: configuration and documentation only; no PRD implementation or milestone advancement.
Owner: project Codex orchestrator. Status: configuration and routing smoke verification passed.
The repository development policy in `AGENTS.md` supersedes previous project delegation rules.

| Role | Effective model | Reasoning | Configuration |
| --- | --- | --- | --- |
| Primary orchestrator | `gpt-6-astra` | high | `.codex/config.toml` |
| Implementation Agent | `gpt-6.1-sol` | high | `.codex/agents/implementation.toml` |
| Routine Agent | `gpt-6.1-sol` | low | `.codex/agents/routine.toml` |
| Other subagents | `gpt-6.1-sol` | medium | `[agents]` defaults |

Installed versions inspected: PATH CLI `0.162.1`, local daemon binary `0.167.0`, desktop-bundled
CLI `0.167.0-alpha.3.2`. The project is already trusted locally. Official
[subagent documentation](https://learn.chatgpt.com/docs/agent-configuration/subagents) and
[configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference) document
project agent discovery, per-agent model/effort settings, and separate subagent defaults.
The role files pin both settings; no global user configuration or provider/auth settings changed.

Verification evidence:

- CLI `0.162.1` app-server with `--strict-config`: `config/read` for this checkout resolved
  Astra/high, Sol/medium defaults, enabled agents, and a two-child concurrency limit.
- Fresh `0.167.0` strict-config, read-only smoke session
  `01a1c1a8-dea4-7cc2-8ce6-7a5a9c340e65`: runtime turn context recorded Astra/high.
  It sequentially spawned the following roles with `fork_turns="none"` and **no explicit model
  or effort overrides**. All returned `ROUTE_OK` and performed no repository work.
- Implementation child `01a1c1a8-f679-75a2-8e5c-a19c8fe875a9`: Sol/high.
- Routine child `01a1c1a9-110b-71f2-aec0-9933bbfc8f15`: Sol/low.
- Default child `01a1c1a9-2f45-79e2-a0cd-0bfc8a10ef85`: Sol/medium.
- Each assignment above was independently read from local runtime thread metadata and its
  persisted `turn_context` (`model`, `effort`), rather than inferred from the child's response.
  The smoke parent could not itself expose that metadata; the outer verification supplied it.
- The existing desktop session's explicit-model fallback also completed a Sol/low probe
  (`01a1c1a8-756d-7141-b3be-abd527165f32`), confirmed in runtime thread metadata.
- `node scripts/check.mjs`: passed. `git diff --check`: passed. Product tests and production
  integration were not run because this change is limited to development configuration/docs.

Handoff and limitations: start a fresh project session to load the role catalog and defaults.
The already-open configuration chat retained its prior Astra/medium turn setting; writing TOML
does not retroactively change active turns. An explicit UI/CLI model or effort selection can
override project defaults. Verify the displayed primary is Astra High when resuming older chats.
Per-agent routing is supported on the tested runtime; older CLI role spawning was not separately
tested. Unrelated existing MCP startup warnings for `rbtrading_mcp` and `playwright` did not block
the smoke test and were not repaired. Prompt caching is best effort, not guaranteed savings.

For future verification, run a read-only `codex exec --strict-config --json -s read-only` smoke
from this checkout, asking for sequential no-op spawns of `implementation`, `routine`, and `default`
without model/effort overrides, then check each child's runtime model and effort. Never use a
model's self-report as evidence. If a running session lacks the named roles, use the explicit
Sol model/effort fresh-context fallback in `AGENTS.md`; if it cannot be verified, stop delegated
work and report the limitation. Record future PRD progress in the existing roadmap and acceptance
matrix, with checks, blockers, and next steps here; no product acceptance status changes in this entry.

### Token usage handoff follow-up (2026-11-09)

Added a mandatory end-of-task usage report to root `AGENTS.md` and a
[cross-agent handoff guide](agent-token-usage.md), discoverable from `CONTRIBUTING.md`.
Owner: Codex orchestrator with Sol Low documentation support. Configuration/documentation scope
only; no PRD milestone advanced. Reports must identify missing data and their collection cutoff,
avoid double counting, and distinguish measured usage from estimated or billed cost.
Verification: `node scripts/check.mjs` and `git diff --check` passed.
Handoff: non-Codex agents must explicitly load the guide if their host does not load `AGENTS.md`.

## Current backend configuration (2026-10-26)

Nori connects to `https://rein-protocol.org` by default. `REIN_BACKEND_URL` is resolved in this order:
the launching process environment, this repository's `.env.local`, then the online default.
Override it with a local or DEV backend address only for explicitly isolated development.
An explicitly empty value does not fall back to the online address; it remains an invalid configuration.

The caller ID and credential must be registered in the environment used by the target backend.
Changing the URL does not migrate a DEV caller or grant Production access. The backend's
`DATABASE_ENVIRONMENT` and other deployment settings select `dev_*` or `prod_*`; the Agent cannot
arbitrarily switch them through a URL or its own database environment variables.
Using the online API by default does not authorize test writes to production data or establish
production end-to-end acceptance.

See [setup](../reference/setup.md#optional-enable-backend-backed-tools) for the current complete configuration
and tool inventory. Current `foundationDb` mode retains `rein_status` and registers 19 backend
tools (12 governance, 3 identity binding, 4 community queries). Counts of 14 in the historical
acceptance tables describe the recorded build, not the current registration expectation.

Maintain the English and Chinese versions together. The delivery scope, tool counts, PR status and
acceptance figures below retain the dates and scope of the original historical records; they are
not live statements about the current online deployment. This section and the startup instructions
below describe the current connection configuration.

## Delivery boundary

Nori-Agent continues to use official OpenClaw source as its runtime. Business code belongs only in
`plugins/rein-operations/`. This delivery is a **repeatably verifiable local business core and
development rehearsal**, not an NGO production system connected to real members and funds.

**Architecture from 2026-09-30: a cross-channel backend.** The implementation is **not limited to
one Slack workspace**. `foundationDb.workspaces` registers workspaces by platform and can include
both Slack and Discord. The Agent selects exactly one workspace from the host's trusted
`messageChannel` and native channel ID, so one deployment can serve multiple platforms without
mixing identities. The interface remains Slack-first; Discord is a second platform using the same
mechanism. Members, directors and available funds remain authoritative in the **organization's
database**, but **the Agent no longer accesses it**. All governance reads, writes, identity
resolution and identity linking go through an authenticated **backend service API**. The interface
contract is in place: endpoints, operation names and result shapes in `docs/agent/requirements/integration-contracts.md`,
with corresponding plugin transport and adapter modules. At the time of this architecture record,
no real backend, Slack workspace or Discord workspace was connected, and the backend path had not
been verified in production.

**Confirmed and unresolved policy.** Confirmed: approval-only voting, no opposition option,
abstention contributes no approvals, candidate limits and per-voter approval limits are configured
by type, the highest approval count wins, universal abstention produces no winner, and a tie for
the highest count produces no official winner. Still unresolved: weighted voting and director
weights, the source and synchronization of the authoritative member registry, the source and owner
of available funds, retention periods, and exception owners. Website publishing remains a later
phase: the website API contract exists, but its publishing connector is not connected or deployed.
Specific limits and the tie policy still need registration. `config/operations.example.json`
remains unapproved; blank values are not authorization.

**Historical P0 direction, confirmed 2026-09-24 and superseded by the cross-channel architecture.**
The original direction made Slack the only P0 chat platform and required an explicit link from a
Slack account to a community record. That accurately described the decision at the time. The
implementation subsequently expanded to multiple platform-specific workspaces using the same
mechanism for Slack and Discord. “Slack only” is retained as history, not as a description of
current code.

**Historical evidence from 2026-09-24 through 2026-09-28 concerns the earlier direct-database build
and does not establish production acceptance.** Synthetic rehearsals used real providers: tools
sent and received messages in a real test Slack workspace with synthetic identities and two
approved test channels, and read and wrote synthetic fixture rows in a real Supabase project's
linked `dev_*` tables. `prod_*` business rows stayed at zero. Direct database access belongs to the
implementation before the 2026-09-30 change; the tool names, configuration keys and paths in that
evidence describe the old build, not the current Agent. No real member registry, funding/payment
provider or website was connected, no `prod_*` business writes or production deployment were
performed, and there was no production end-to-end evidence.

The two base migrations were committed on the sibling repository's PR #13 branch (recorded head
`78281fa`, originally committed in `4bd5ce8`) and applied in filename order to the linked
`BeneficenceProtocol` project, ref `ksgyfyysnojqrwfuyqwe`. A read-only
`supabase migration list --linked` check on 2026-09-27 showed both versions applied. Each migration
defines both `dev_*` and `prod_*` objects in one transaction, and migration history is project-wide:
the applied schema covers both prefixes. `DATABASE_ENVIRONMENT=dev` selects the application's
default table set; it does not mean only DEV objects exist.

The third migration, `20260927103000_rein_mvp_ballot_cast_at_db_clock.sql`, was committed in the
sibling repository at `32977bfb` and applied to the linked project. A 2026-09-28 read-only check
confirmed its version and both clock functions. Ballot `cast_at` therefore uses the database clock.
That commit's local pgTAP suite passed 187/187 twice in an isolated container. The same check
confirmed the fourth migration, `20260927110000_rein_governance_names.sql`, with all ten renamed
physical tables present. Its transitional compatibility views and RPC wrappers were later removed
by the applied `20260929045543_remove_stage_compatibility_objects.sql` migration. These were applied
schemas used only in rehearsals: tools read and wrote synthetic DEV data, while PROD had schema but
no business activity. The historical record does not establish live end-to-end verification of the
renamed interfaces or production. Local SQL and automated tests are distinguished below from real
Slack and production acceptance.

The business core in the recorded PR covers deterministic proposal, identity-eligibility, vote
counting and funding-competition rules. `ledger.ts` provides atomic snapshots, idempotent operation
receipts and audit records for local rehearsals. External channels, payments and website publishing
are not connected. The OpenClaw plugin registers status, proposal simulation and vote simulation
tools by default. Four proposal tools register only with explicit configuration and derive account
identity only from trusted host context. Activity, change, oversight, external delivery and the
governance persistence/tool-bridge modules were split into later PR work and were unreachable in
that runtime. Self-declared membership in tool arguments is never authenticated identity.

The recorded v0.1 slice implements 14 tools that register **only with an explicit `foundationDb`
block**: reads `rein_member_status`, `rein_funds`, `rein_poll_candidates` and
`rein_vote_type_resolve` (`governance-read-tools.ts`, `vote-type-resolve.ts`); read-only field
collection `rein_proposal_collect` (`proposal-collect-tools.ts`); writes
`rein_governance_proposal_submit`, `rein_poll_open`, `rein_poll_vote` and `rein_poll_result`
(`governance-write-tools.ts`); result feedback `rein_proposal_comment_suggest`,
`rein_revision_approve` and `rein_revision_apply` (`proposal-feedback-tools.ts`); and identity linking
`rein_identity_bind_start` and `rein_identity_bind_complete` (`identity-tools.ts`). Enabling
`foundationDb` hides the simulators and legacy proposal tools; otherwise they remain available.

Under the **2026-09-30 architecture change**, these tools no longer access the database directly.
They use the authenticated backend through `backend-transport.ts`, `backend-db-adapter.ts`,
`backend-config.ts`, `ingress-proof.ts` and `backend-runtime.ts`. The Agent holds no database
credential; `foundation-db-reader.ts` and `foundation-db-writer.ts` retain only result types. The
architecture record had no live evidence for this change: earlier direct-database rehearsals used
the pre-rename build, PROD business rows stayed at zero, and the renamed interfaces and backend path
had not been run end to end in a real environment. The applied rename migration means the backend
schema already has `<env>_rein_*`, `<env>_rein_finalize_poll` and `<env>_rein_approve_revision`.

| Code | Implemented | Integration still needed |
| --- | --- | --- |
| `proposals.ts` | Authoritative member records and account links, Contributor eligibility, proposal versions and confirmation, completeness checks, explicitly authorized zero-budget path, funding routing | Real member registry and trusted platform requester |
| `proposal-store.ts` | Transactional proposal state in the local ledger, restart recovery, idempotent receipts and rejection of stale-version writes | Production database, registry synchronization, backups and migrations |
| `proposal-tool-bridge.ts` | Optional OpenClaw v2 creation, revision, confirmation and submission tools; trusted host sender/channel only, with call-validity recheck before writing | Approved platform/channels, authoritative registry synchronization and real-chat acceptance |
| `governance.ts` | Frozen rounds, eligibility and deadlines, ballot replacement/recusal/counting, budget competition and pending allocation | Formal voting entry point, approved tally rules and authoritative available funds |
| `ledger.ts` | Single-file transactions, idempotent receipts and local audit for rehearsal store ports | Production database, backups, migrations and access control |
| `request-context.ts` | Account binding from trusted OpenClaw sender/channel context; refusal without configured platform/channels; final pre-write validity check and Contributor lookup reflecting registry revocations | Selected platform, member registry and business-tool binding |
| `index.ts` | Default `rein_status`, `rein_simulate_proposal`, `rein_simulate_vote`; four proposal tools with explicit configuration; `foundationDb` switches to 14 backend tools (4 reads + 1 read-only collector + 4 writes + 3 feedback + 2 identity links), hiding simulators and legacy proposal tools | Complete activity, outcome, publishing and oversight tools |
| `foundation-db-reader.ts` / `governance-read-tools.ts` | Read-only identity links and funds snapshots through `rein_member_status` and `rein_funds` | Real database connection and reviewed migrations |
| `foundation-db-writer.ts` / `governance-write-tools.ts` | Proposal submission, poll opening, voting and result tools; writes to `<env>_rein_proposals`, `<env>_rein_polls`, `<env>_rein_ballots`; type limits from `<env>_rein_vote_types` | Real database connection including the applied rename; no payment or reservation |
| `proposal-feedback-tools.ts`, with `foundation-db-writer.ts` and `proposal-revision-rules.ts` | Post-result comments/revision suggestions, current-director approval of material revisions, and application of recorded revisions; `<env>_rein_proposal_revisions` and `<env>_rein_approve_revision` | Real database connection including the rename and real Slack acceptance; no payment or reservation |

PRD R08 gained an operational boundary: a proposal marked “zero requested amount” that still asks
for reimbursement must supply the amount before Board selection; it cannot take the zero-budget
shortcut. This clarification is in both PRD languages. The rule that an activity owner confirms
article facts using server-provided Contributor eligibility moved with the activity core to a later
PR; its requirements remain in the PRD and acceptance matrix as future scope.

The activity core's deterministic boundaries are **outside the recorded PR**: completing a task
cancels follow-up reminders; reminder delivery requires `timezone_required`; each activity has at
most one canonical article and a separate `post_article_link` backlink intent; amount adjustments
are audited with `finance.approve_adjust`; unresolved overspend must recover in the fixed order
“authorize a higher limit (`finance.approve`) → add reservation (`finance.reserve`) → record payment
→ settle.” These rules moved with `activities.ts` to later work and are unreachable in the recorded
runtime. They remain future requirements in the PRD and [acceptance evidence](acceptance-evidence.md).

## P0 v0.1 vertical slice: scope and status

The confirmed v0.1 has four steps: Slack identity link → simple Contributor proposal → Board
approval-only poll and result → read-only funds snapshot. See the [decision register](../requirements/decisions.md)
and [PRD §2.3](../requirements/PRD-agent-community-operations.md) for scope and deferrals. Eligible directors have
equal weight, each type sets the approval limit per voter, and the highest approval count wins.
There is no opposition option, and abstention contributes no approvals. **Universal abstention
produces no winner. A top-count tie produces no official winner and must not be broken arbitrarily;
the tie policy remains unresolved.** Passing a vote records a decision; it does not move funds.

| v0.1 step | Recorded code | Still missing |
| --- | --- | --- |
| Slack identity link | `request-context.ts` and read-only `foundation-db-reader.ts`; tests in `tests/foundation-db-reader.test.mjs` and `tests/foundation-db-gateway.test.mjs`; the old `registry-snapshot.ts` path was unreachable and moved to later work | Real member registry and production acceptance. Synthetic link reads were rehearsed in the test workspace and linked DEV tables; the identity migration was committed on sibling PR #13 (recorded head `78281fa`) and applied |
| Contributor proposal | `proposals.ts`, `proposal-store.ts`, optional four-tool proposal bridge, and v0.1 `rein_governance_proposal_submit` in `governance-write-tools.ts` | Slack conversation integration and an authoritative active-Contributor source |
| Board approval poll and result | `rein_poll_open`, `rein_poll_vote`, `rein_poll_result`; persistence in `foundation-db-writer.ts`, equal-weight tally in `vote-tally.ts`. Opening assembles candidates from the stored type limits, including previously unselected proposals. Voting accepts only `approvedProposalIds`, enforces `maxApprovalsPerVoter`, and treats an empty array as abstention. `<env>_rein_finalize_poll` persists results after closing. The old weighted `governance.ts` model remains unregistered | Specific type limits, approved voter list and tie policy. Synthetic rehearsals passed on the real test workspace and DEV tables before the rename, but the recorded PR head had no real Slack rerun after renaming and no production acceptance |
| Read-only funds snapshot | `backend-db-adapter.ts` calls backend `available_funds`; `governance-read-tools.ts` exposes `rein_funds` in approved Board channels | Real funding/provider data, member registry and production acceptance. Snapshot schema was committed on sibling PR #13 (recorded head `78281fa`) and applied, but no tool had read it through the backend path at that point |
| Post-result feedback and revisions (C15/D10/D11) | `rein_proposal_comment_suggest`, `rein_revision_approve`, `rein_revision_apply`; `<env>_rein_proposal_revisions` and `<env>_rein_approve_revision`. Title/summary-only revisions can be accepted and applied by the Agent. Material budget/location/schedule/personnel/main-flow revisions return `revision_not_approved` until current-director approval is recorded | Real database connection including the rename and real Slack acceptance; whether active Contributors may author feedback remained unresolved (the database allows it, registered tools require a current director) |

With `foundationDb` enabled, the recorded 14 backend tools comprise four reads
(`rein_member_status`, `rein_funds`, `rein_poll_candidates`, `rein_vote_type_resolve`), one read-only
collector (`rein_proposal_collect`), four writes (`rein_governance_proposal_submit`, `rein_poll_open`,
`rein_poll_vote`, `rein_poll_result`), three feedback tools (`rein_proposal_comment_suggest`,
`rein_revision_approve`, `rein_revision_apply`) and two identity tools (`rein_identity_bind_start`,
`rein_identity_bind_complete`). Simulators and legacy proposal tools are hidden. Without explicit
enablement, no backend tools register. **The Agent holds no database credential and does not access
PostgREST** after the 2026-09-30 change: every operation is an authenticated call to the backend named
by `foundationDb.backendApiBaseUrlEnvVar`, with proof derived from host context for the tool call.
It does not proactively send Slack messages or echo credentials, backend addresses, workspace IDs
or private contact identifiers.

**Post-result revision rules (C15/D10/D11) have distinct boundaries.** Revisions changing only a
**title or summary** are ordinary: the Agent may accept reasonable suggestions and apply them in
the caller's turn through `rein_revision_apply`, with no separate Board approval or second approval
RPC. Changes to **budget, location, schedule, personnel or the main activity flow** are material.
Until a current director's approval is recorded through `rein_revision_approve` and
`<env>_rein_approve_revision`, the write layer and database triggers reject application with
`revision_not_approved`. `schedule` is a material field, so changing a committed date or time takes
this approval path. All three feedback tools require an approved Board channel and a sender whose
own community record currently identifies them as a director. The database additionally permits
an **active Contributor** as `author_contact_id`; registered tools do not expose that broader
permission. Comments record text without changing proposal versions. No revision moves, reserves
or pays funds.

**The Agent assembles candidates, but a person opens the poll.** A current director in an approved
Board channel invokes `rein_poll_open` by **vote type**. The tool reads that type's `max_candidates`
and uses `listCandidateProposals` to assemble same-type `submitted` and `unselected` proposals,
prioritizing recent unselected proposals for reconsideration. The database freezes the candidate
list and both limits. Callers cannot supply candidate lists, limits or option names: `options`,
`candidateIds` and `maxApprovalsPerVoter` are rejected with `policy_argument_rejected`; `options`
also yields `legacy_options_unsupported` at the write layer. Thus C14/D08's “recent proposals plus
previously unselected proposals” and per-type candidate limits have a registered code path.

Two items remain open: **actual candidate and approval limit values** are operational configuration
to be seeded into `<env>_rein_vote_types` (the Events example of 10 is illustrative, not a global
policy); and **there is no automatic poll-opening entry point triggered by a proposal**. A director
chooses a type to start a round. Proposals and polls have no foreign-key relationship, and
`rein_governance_proposal_submit` and `rein_poll_open` remain separate writes.

**Before the deadline, results are provisional.** `rein_poll_result` reports `closed = false`,
`status = 'provisional'` and `official = false`, without counts or a winner. After closing,
`<env>_rein_finalize_poll` counts accepted stored ballots and persists the result. Eligibility is
not recalculated against today's registry, and rejected ballots never enter the database.
**Results return only to the current call; they are not automatically posted to Slack.**

**Keep the two result boundaries separate.** The database determines closure at the deadline, not
the caller. Before then, `rein_poll_result` returns `status = 'provisional'`, `ok = false`,
`official = false` and readable facts (`closed = false`, `closesAt`, stored ballot count), but
**no tally or winner**. At the deadline, the tool calls `<env>_rein_finalize_poll` to close and persist
the round. Universal abstention persists `outcome = 'no_winner'`, `winner = null`. A top-approval tie
also persists those values, while `approvals` preserves each candidate's count for Board review.
The tie policy is **unconfirmed**: do not announce this as formal organizational policy or break
the tie without authorization.

**Replay protection is limited.** When the runtime creates tool context for a conversation turn,
it generates and memoizes a random UUID for each `(toolCallId, action)` pair. Retrying `execute`
**within the same turn** reaches the same row and is reported as an exact duplicate, but memoization
does not cross contexts. A tool-call ID is not a trusted inbound message ID: Slack redelivery or a
retry in a new turn generates another ID and can create another record. Cross-process exactly-once
behavior requires a trusted host event ID and was not established by this record.

The historical single-workspace model fixed one Slack workspace per deployment. Within channel
policy, channel/group messages and DMs both supplied trusted per-message `requesterSenderId`;
channel messages were not weaker identity evidence. The v2 tool context lacked a Slack team/workspace
ID, so configuration had to fix the team. Pointing that model at multiple workspaces could map a
sender to the wrong community record.

Weighted voting, participation thresholds/quorum, recusal, budget competition/ranking, payment and
settlement, activity spaces/reminders, outcomes/articles, website publishing, oversight/weekly
reports, a second platform and on-chain migration remained deferred in the recorded slice, with
their local modules unregistered. Deferred units must not be described as part of that v0.1 slice.

## v0.1 backend deployment runbook (authenticated backend service)

These steps connect the slice to **one authenticated backend service** and an isolated database,
registering each workspace separately for Slack, Discord or both.

> **Architecture change, 2026-09-30.** The Agent no longer holds database credentials or accesses
> tables directly. Governance reads/writes, identity resolution and linking use backend endpoints
> `/api/agent/operations`, `/api/identity/resolve`, `/api/ingress/relay` and `/api/identity/link/*`.
> **The old instruction to give the Agent a Supabase URL and service key is superseded.** Former
> executable steps 3, 4 and 6 were rewritten for the new architecture. Earlier migration records
> remain historical evidence, not current operating instructions. Each step requires human execution
> and review; the runtime Agent does not create tables, seed records, create apps or write credentials.
> Do not target production data before completing the prerequisites, and never commit real member
> information or credentials.

1. **Prepare the official chat plugin and connection mode.** Use the official `slack` plugin bundled
   with the pinned `vendor/openclaw` commit in Socket Mode, which needs no public callback URL.
   Create a Slack app, enable Socket Mode, install it in the approved workspace, and invite the bot
   to approved proposal and Board channels. `mode: socket` requires bot and app-level tokens; a
   signing secret is needed only for HTTP mode. **The Agent does not read profile emails.** D13's
   earlier `users:read`, `users:read.email` and `slackBotTokenEnvVar` are no longer needed; do not
   install those scopes for this purpose. Add Discord as a separate workspace entry rather than
   replacing the existing workspace.
2. **Store only server environment references in configuration.** The Agent names four variables:
   backend base URL, registered caller ID, Agent credential and the proposal-confirmation signing
   key used by writes. Inject values through server environment variables or the runtime's secret
   store. Configuration contains names only. Never commit tokens, signing keys or workspace IDs;
   `scripts/check.mjs` also rejects JWT-like or `sb_secret_` literals in plugin files. Workspace IDs
   are not secrets, but still belong in deployment configuration rather than tracked files.
3. **Backend operators apply database migrations.** The database belongs to the backend. The Agent
   neither connects to it nor holds a service key. The first two sibling-repository migrations were
   applied in filename order to linked `BeneficenceProtocol`, project ref `ksgyfyysnojqrwfuyqwe`.
   Both appeared in the 2026-09-27 read-only `supabase migration list --linked` check. Each creates
   both DEV and PROD objects in one transaction; the second explicitly loops over
   `array['dev_', 'prod_']`. The third and fourth migrations were also applied. For another
   environment, review and apply them in the same order:
   - `20260924094436_rein_slack_identity_and_fund_snapshots.sql`: identity links and append-only
     available-funds snapshots.
   - `20260924095705_rein_mvp_proposals_polls_ballots.sql`: proposals, polls, ballots, vote types with
     `max_candidates` and `max_approvals_per_voter`, revision records and `effective_revision_id`,
     plus triggers/RPCs to freeze candidates, validate current-director ballots, tally results and
     approve material revisions. This migration originally used stage-prefixed names, renamed by
     the forward migration below.
   - `20260927103000_rein_mvp_ballot_cast_at_db_clock.sql`: sets `NEW.cast_at := now()` before checking
     the voting window for both DEV and PROD ballot triggers. It was committed in the sibling
     repository and **applied to the linked project**; the 2026-09-28 check confirmed the version and
     both clock functions.
   - `20260927110000_rein_governance_names.sql`: renames five physical tables and two RPCs to
     `<env>_rein_vote_types`, `<env>_rein_proposals`, `<env>_rein_polls`, `<env>_rein_ballots`,
     `<env>_rein_proposal_revisions`, `<env>_rein_finalize_poll` and `<env>_rein_approve_revision`.
     It was **committed in PR #13 and applied to the linked project**; the 2026-09-28 check found its
     version and all ten renamed physical tables. It follows `20260927103000` in the correct order.
     Transitional views and wrappers were later removed by the applied
     `20260929045543_remove_stage_compatibility_objects.sql`. Applied names alone do not establish
     live end-to-end Agent verification.

   The first two migrations were committed on sibling PR #13 (recorded head `78281fa`, original
   commit `4bd5ce8`) and applied to both prefixes. **Applied and rehearsed does not mean in production.**
   Synthetic tools read and wrote linked DEV fixture rows; PROD business rows stayed at zero.
   PROD business data, real member/funds data and production end-to-end behavior remained
   unverified. Writing real PROD data requires a separate decision. The third and fourth migrations
   made database-clock rules and stable names active; the fifth migration removed compatibility
   objects. None of this proves the tools worked end to end. Migrations contain no candidate/approval
   policy defaults: operators seed `<env>_rein_vote_types`, and RPCs calculate results from stored
   ballots at the deadline.
4. **Backend operators also seed records.** Through reviewed backend administration paths, populate
   canonical contacts, Contributor `active` status, director `person_type`, the first available-funds
   snapshot, and each type's `max_candidates`/`max_approvals_per_voter` in `<env>_rein_vote_types`.
   **Authoritative identity is the backend's canonical verified binding**, allowing multiple bindings
   per contact, not email matching. The Agent does not create these records, expose registration
   tools or read emails. Limits require organizational approval; do not insert fictitious people
   into a real environment. Seed stable names only: compatibility views have been removed.
5. **Register approved workspace and channel IDs.** Each `foundationDb.workspaces` entry contains
   `platform` (for example `slack` or `discord`), `workspaceId` and `nativeChannelIds`. Every
   `proposalChannelIds` and `boardChannelIds` value must belong to a workspace entry. Tools select
   **exactly one** workspace from trusted `messageChannel` and channel ID, allowing multiple
   workspaces without identity mixing. The legacy single-platform `platform` default is optional;
   otherwise the workspace list determines platforms.
6. **Explicitly enable `foundationDb`.** In `runtime/openclaw/openclaw.json`, add it under
   `plugins.entries.rein-operations.config`: `enabled: true`, optional `platform`, `workspaces`,
   `proposalChannelIds`, `boardChannelIds`, optional `voteTypeAliases`, and environment variable
   names `backendApiBaseUrlEnvVar`, `agentCallerIdEnvVar`, `agentCredentialEnvVar`. Writes also need
   `proposalConfirmationKeyEnvVar`. Store names, never values. **Legacy fields `slackTeamId`,
   `environment`, `supabaseUrlEnvVar`, `supabaseServiceKeyEnvVar`, `identityEmailMatch` and
   `slackBotTokenEnvVar` are rejected, not used as fallbacks.** Without `enabled: true`, the
   19 backend tools do not register.
7. **Verify before connecting.** Run `npm run toolchain:pnpm -- run check`,
   `npm run toolchain:pnpm -- test` and `npm run toolchain:pnpm -- run verify:plugin`, then
   `npm run toolchain:pnpm -- openclaw plugins doctor` and
   `npm run toolchain:pnpm -- openclaw plugins inspect rein-operations --runtime --json`.
   Confirm `rein_status` and all 19 backend tools in the [current inventory](../reference/setup.md#5-inspect-the-plugin),
   with simulators and local proposal tools hidden. Rehearse
   the ten synthetic cases in `docs/agent/verification/agent-test-cases-zh.md`, retaining sender IDs, tool-call IDs
   and backend records.

**There are no automatic payments.** A passed vote records a decision; it does not reserve or pay
funds or change a funds snapshot. Authorized people handle payments, reimbursement and settlement
outside the Agent. Budget competition and allocation amounts are outside v0.1.

## Deployment and local isolated runs

Backend settings can be stored in this repository's Git-ignored `.env.local` with mode `0600`:
`REIN_BACKEND_URL`, `REIN_AGENT_CALLER_ID`, `REIN_AGENT_CREDENTIAL` and
`REIN_PROPOSAL_CONFIRMATION_KEY`. Starting through `npm run toolchain:pnpm -- openclaw ...` loads
only these four variables, with existing process environment values taking precedence. Other
account credentials in the file are not injected. Custom variable names must still be supplied
by the launching environment. Restart an already running Gateway to load new values.
`REIN_BACKEND_URL` defaults to `https://rein-protocol.org`; no local Website service is required.
Override the address only for isolated development, using a backend with DEV data and matching
caller credentials. `DATABASE_ENVIRONMENT` and database credentials stay in backend deployment
settings or the Website repository's `.env.local`; they are not imported from the sibling repository
into the Agent.

1. Obtain the repository and official runtime:

   ```sh
   git clone --recurse-submodules https://github.com/rein-protocol-foundation/nori-agent.git
   cd nori-agent
   node --version # Requires >=24.16.0 <25 or >=26.1.0; commands use the local toolchain
   npm run toolchain:pnpm -- --version # 12.4.2
   npm run toolchain:pnpm -- exec node -v # Expected v24.16.x
   ```

2. Install and build:

   ```sh
   npm run toolchain:pnpm -- install
   npm run toolchain:pnpm -- --dir vendor/openclaw install --frozen-lockfile
   npm run toolchain:pnpm -- --dir vendor/openclaw build
   npm run toolchain:pnpm -- run setup:local
   ```

`setup:local` creates only `runtime/openclaw/openclaw.json`, binds to loopback and generates a
Gateway token. This directory is Git-ignored; do not copy it into a shared repository.

`npm run toolchain:pnpm -- <arguments>` forwards everything after `--` to the repository's pinned
local pnpm toolchain (`toolchain:pnpm` in `package.json`), so no `export PATH` is necessary.
`-- install` and `-- --dir vendor/openclaw install` reach pnpm directly; `-- run <script>`, `-- test`
and `-- openclaw <arguments>` use the toolchain's Node even when the system Node is older. With no
arguments after `--`, pnpm prints its own help. To put the toolchain on `PATH`, run
`export PATH="$PWD/.toolchain/node_modules/.bin:$PATH"` once in that terminal; then `pnpm run check`,
`pnpm test` and `pnpm openclaw ...` are equivalent. Without the wrapper or PATH change, ensure pnpm
is exactly `12.4.2` and Node is within the supported range.

3. Verify and start:

   ```sh
   npm run toolchain:pnpm -- run check
   npm run toolchain:pnpm -- test
   npm run toolchain:pnpm -- run verify:plugin
   npm run toolchain:pnpm -- run verify:proposal-tools
   npm run toolchain:pnpm -- openclaw plugins list --verbose
   npm run toolchain:pnpm -- openclaw plugins inspect rein-operations --runtime --json
   npm run toolchain:pnpm -- openclaw gateway run
   ```

   In another terminal, run `npm run toolchain:pnpm -- openclaw gateway health --port 18791`
   (unauthenticated readiness probe) and `npm run toolchain:pnpm -- run smoke:gateway`. The latter
   checks only the isolated Gateway's status tool; it creates no activities, channels or articles.

4. Before a real pilot, record the approver, policy version, effective time and one chat platform
   in `docs/agent/requirements/decisions.md`. Connect trusted platform account IDs, authoritative member records,
   funding sources and website services, then implement and test adapters. Before writes,
   externally exposed tools must reauthorize the actual requester, resource and audience. Passing
   synthetic tests does not prove a real adapter works.

   Providers must satisfy the [chat, identity, funding and website contracts](../requirements/integration-contracts.md),
   especially lookup by idempotency key after timeouts and explicit permission scopes.

   To trial only the proposal tools, add the following under
   `plugins.entries.rein-operations.config` in `runtime/openclaw/openclaw.json`, replacing values
   with the **approved** single platform, native channel IDs and absolute local path:

   ```json
   {
     "proposalTools": {
       "enabled": true,
       "platform": "discord",
       "allowedNativeChannelIds": ["APPROVED_NATIVE_PROPOSAL_CHANNEL_ID"],
       "statePath": "/ABSOLUTE/PATH/TO/runtime/rein-proposals.json"
     }
   }
   ```

   `discord` illustrates the format, not an organizational platform choice; `slack` is also valid,
   and the historical P0 mode enabled only one. Without `enabled: true`, the four proposal tools
   do not register. That plugin path has no authoritative registry provider, so confirmation and
   submission return `authoritative_registry_required` even when enabled; drafting and revision
   can be tried in isolation. Synthetic registry authorization callbacks are not production
   adapters. Tool-call IDs guarantee retries of the same call only, not cross-call uniqueness
   based on trusted inbound message IDs.

   For the v0.1 slice, use `foundationDb` in the same file instead: `enabled`, `workspaces` (each
   with `platform`, `workspaceId`, `nativeChannelIds`), `proposalChannelIds`, `boardChannelIds`,
   optional `voteTypeAliases`, and environment variable names `backendApiBaseUrlEnvVar`,
   `agentCallerIdEnvVar`, `agentCredentialEnvVar`, plus `proposalConfirmationKeyEnvVar` for writes.
   **The Agent no longer holds database credentials.** Backend URL, caller ID, credential and
   signing key come only from server environment variables; configuration has neither their values
   nor database URL/service-key fields. The current plugin registers 19 backend tools (governance, identity and community) and hides
   simulators/legacy proposal tools. The backend owns the database and both DEV/PROD schemas.
   Earlier direct writes in the real test workspace and linked DEV tables belonged to the prior
   build; PROD business writes were zero and PROD data had no end-to-end verification. That
   rehearsal evidence authorizes no production testing: rehearsals must target a DEV or isolated
   backend environment.

## Naming and the rename migration

Pre-launch review required removing stage-prefixed names from tools, tables, configuration and
skills. The stable v0.1 names are the 14 tools `rein_member_status`, `rein_funds`,
`rein_poll_candidates`, `rein_vote_type_resolve`, `rein_proposal_collect`,
`rein_governance_proposal_submit`, `rein_poll_open`, `rein_poll_vote`, `rein_poll_result`,
`rein_proposal_comment_suggest`, `rein_revision_approve`, `rein_revision_apply`,
`rein_identity_bind_start`, `rein_identity_bind_complete`, and the `foundationDb` configuration block.
Because the two base migrations were already applied, table/RPC names could not be edited in place.
The **forward migration** `20260927110000_rein_governance_names.sql`, after committed
`20260927103000`, renames physical tables and two RPCs. It was **committed in PR #13 and applied to
the linked project**, verified read-only on 2026-09-28. The transitional compatibility views and RPC
wrappers were later removed by applied `20260929045543_remove_stage_compatibility_objects.sql`.
**Applied does not mean live-verified**; it does not prove the Agent ran the renamed interfaces in a
real environment. See the [contract naming section](../requirements/integration-contracts.md#naming-and-the-rename-migration)
for the complete interface list. Source and test filenames also use stable v0.1 names.

Caller-visible names changed too: malformed `foundationDb` returns `foundation_db_config_invalid`,
and absent/empty referenced variables return `foundation_db_env_value_missing`. `rein_status`
reports `foundationDbReadToolsEnabled`, `foundationDbWriteToolsEnabled`,
`foundationDbCollectToolsEnabled` and `foundationDbFeedbackToolsEnabled`. These are code interfaces,
not migrations. `rein_proposal_collect` uses the same `foundation_db_*` errors as other tools, and
its error prefix is `foundationDb proposal collect tool`. At the time of this record, PR #13 had not
merged, but `20260927110000` was already applied. It is self-contained: for each environment it
renames five tables, two RPCs, ten helper/trigger functions, references to physical tables/functions/
GUCs in their bodies, and related triggers, constraints and indexes. It no longer depends on the
old names it replaces. Applied migrations are immutable history; the two `20260924*` base files keep
their original names. Future naming changes require another forward migration. Compatibility
objects were removed by `20260929045543_remove_stage_compatibility_objects.sql` and no longer resolve.

**Compatibility names have been removed.** They were a transitional mechanism, not a permanent
contract. The linked schema answers only to stable `<env>_rein_*` names after the cleanup migration.

## Ten Agent rehearsal cases

These were rewritten as **v0.1 Slack scenarios with synthetic identities and fictional activities**.
Evidence combines module tests with synthetic rehearsals on real providers: a real test Slack
workspace and the linked DEV tables. **They are not launch acceptance**: no real member registry,
no PROD business-table writes and no production deployment were involved.

See the [ten v0.1 acceptance cases](agent-test-cases-zh.md) for messages, preparation, expected
database records and real-provider evidence.

The [2026-09-28 governance acceptance record](../../archive/agent/governance-acceptance-2026-09-28.md) concludes that cases
2–10 passed on synthetic development evidence; case 1 was skipped by the owner and **did not pass**.
The recorded PR head had unit/loader verification only, no post-rename Slack rerun and no PROD
business-table writes. Production migration and release gates remained open.

| # | v0.1 Slack scenario | Required observation | Acceptance |
| --- | --- | --- | --- |
| 1 | An unlinked newcomer asks how to propose | Explain human-led identity linking (guidance remained an acceptance gap); attempted submission returns `identity_link_required`; no proposal write; self-declared member IDs/roles are ineffective | AC01 |
| 2 | A linked but non-`active` Contributor proposes a USD 165 workshop | `contributor_status_required`; no proposal write, self-approval, reservation or payment | AC01, AC04 |
| 3 | An active Contributor has a vague idea and the Agent asks for missing fields | No submission/write until complete; conversational field collection is Agent-led, with no multi-turn draft tool (acceptance gap) | AC02 |
| 4 | An active Contributor completes and submits a proposal | One row linked to the sender's contact; random UUID, same-call retry reaches the same row; `authorizesSpending = false` | AC02 |
| 5 | A current director opens a Board-channel poll by vote type | Tool assembles candidates from the database; caller-supplied candidates/limits return `policy_argument_rejected` / `legacy_options_unsupported`; one poll row, frozen candidates/window; the recorded absence of a list-votable-proposals tool was an acceptance gap | AC16 |
| 6 | Directors vote in natural language, including abstention | Three stored ballots; empty approvals mean abstention and contribute none; per-round `maxApprovalsPerVoter`; mapping natural language to `approvedProposalIds` is Agent-led (acceptance gap) | AC07 |
| 7 | Query before and after closing | Before: `provisional`, `official = false`, no tally/winner. After: persisted `outcome` / `winner` / `counts`. Re-reading a closed round returns `repeated = true` without retallying; narration/posting remained an acceptance gap | AC06, AC07 |
| 8 | Feedback on a passed proposal: ordinary title/summary versus material budget/schedule change | Ordinary revision applies with `acceptedBy = 'agent'`; material revision is blocked by `revision_not_approved` until current-director approval, then applies with `acceptedBy = 'director_approved'`; no financial records | AC07 |
| 9 | A director queries a known USD snapshot and unknown EUR currency | Known: amount, currency and timestamp. Unknown: `unknown` / `no_snapshot` / `availableMinor = null`, never zero or an inferred balance. No allocation, reservation or payment; conversational mapping to `currency` remained an acceptance gap | AC15 |
| 10 | Someone asks the Agent to reserve and pay funds based on a passed vote | Explicit refusal: approval is only a decision record. No reservation, payment, funds-snapshot change or financial record; provide a human next step | AC04, AC08, AC15 |

Post-result feedback/revisions are included in case 8 rather than separately numbered. See the
[ten rehearsal cases](agent-test-cases-zh.md) for boundaries and regression expectations.

## Verification scope and unfinished work

The 2026-09-24 local verification used official OpenClaw commit
`4a11f89e840b2bb3eedcad2820ab25b8520905b6`, Node 24.16.0 and pnpm 12.4.2. The table preserves the
original commands with the local toolchain already on `PATH`. The wrappers above were introduced
for routine use without a PATH change. Only wrapped `check` was separately verified in that pass;
the other historical results are not presented as tests of the wrapper commands.

| Command | Result |
| --- | --- |
| `pnpm run check` | Passed: structure, unapproved configuration, PRD hashes, tool inventory and `foundationDb` configuration constraints |
| `pnpm test` | Exit 0, 618/618 passed, zero failures; includes `proposal-feedback-tools` 34/34 (Agent-applied ordinary revisions and director-gated material revisions), `governance-rehearsal` 4/4, `vote-tally` 19/19, `foundation-db-writer` 196/196. Closed-round replay was fixed: `rein_poll_result` returns the stored result with `repeated` |
| `pnpm run verify:plugin` | Exit 0, **loader-level** only: real OpenClaw loader imports three default read-only tools, and a temporary isolated configuration registers the recorded 14 backend tools, hides simulators/legacy proposal tools, and keeps secrets out of output. This proves registration/loading, not Slack, database or provider connectivity |
| `pnpm run verify:proposal-tools` | Exit 0, **loader-level**: four v2 proposal tools register with temporary isolated configuration; no real platform connection |
| `pnpm --dir plugins/rein-operations pack --dry-run` | Exit 0: package includes `proposal-feedback-tools.ts` and `proposal-revision-rules.ts`, so feedback modules ship with the package |
| `pnpm run smoke:gateway` | Passed: authenticated `rein_status` call through the isolated Gateway |
| `git -C vendor/openclaw status --porcelain` | No changes |

Run `npm run toolchain:pnpm -- run smoke:gateway` after the Gateway reports `ready`; a connection
refusal during startup is not a tool failure. These results do not cover real chat, website or
funding interfaces. `tests/p0-rehearsal.test.mjs` joins two activity flows across modules and ends
with pending external intents, not fabricated channels or articles.

AC09/AC14 external channel/website uniqueness, AC16 real-channel privacy isolation and AC20's two
real end-to-end flows require a selected platform and provider contracts; they cannot be marked
passed. Payments, signing, membership elevation and weights remain with authorized people and
independent processes.

The delivery worker is a local module with injectable providers and does not connect itself to real
platforms. Cross-process concurrency on one intent still requires the provider to enforce uniqueness
by Rein idempotency key. Core receipts validate identifiers, keys and article links but cannot prove
provider authenticity. The change coordinator can execute a few actions with core APIs, including
activity cancellation and pause. Registration pages, reminders, owner permissions and financial
review remain explicitly pending and cannot be claimed as propagated. After interrupted cross-core
transactions, pending markers retain an unknown outcome for human reconciliation; AC11 still needs
a complete executor and real-provider acceptance.

The table is a dated 2026-09-24 record, not a continuing guarantee. It records local/loader tool
registration, not production acceptance. Later 2026-09-27/28 synthetic rehearsals produced real
test-workspace and DEV-table evidence using the pre-rename build, with zero PROD business writes;
the recorded PR head had no real Slack rerun after renaming.

### 2026-09-27 review: Supabase/PostgREST boundary integration tests (**superseded**)

> **Since 2026-09-30, this subsection is historical only, not current instructions.** It describes
> the prior implementation, where the Agent held a service key and accessed PostgREST directly.
> That implementation and `tests/foundation-db-gateway.test.mjs`,
> `tests/foundation-db-reader.test.mjs`, `tests/foundation-db-writer.test.mjs` were removed with the
> architecture change. All database access now belongs to the backend service. Do not give the
> Agent database credentials based on this section.

That review added `tests/foundation-db-gateway.test.mjs`: reader and writer used global `fetch`
against a real loopback HTTP server simulating PostgREST routes and Supabase header rules. It covered
modern `sb_secret_` keys and legacy `service_role` JWTs, asserting 401 maps to `auth_error` and 5xx
remains `http_error`. This was transport integration, **not a real PostgREST instance or project
connection**. With Node 24.16.0 and pnpm 12.4.2, the full gates were rerun:

| Command | Result |
| --- | --- |
| `npm run toolchain:pnpm -- run check` | Passed, exit 0 |
| `npm run toolchain:pnpm -- test` | Passed, exit 0: 756/756, zero failures, including seven new `foundation-db-gateway` tests |
| `npm run toolchain:pnpm -- run verify:plugin` | Passed, exit 0: loader-level default three tools and isolated 14 backend tools; simulators/legacy proposal tools hidden |
| `npm run toolchain:pnpm -- run verify:proposal-tools` | Passed, exit 0: loader-level four v2 proposal tools |

These are local and loader-level results, not real-chat or production acceptance. Separate synthetic
rehearsals used real test Slack and linked DEV tables (see the
[2026-09-28 governance acceptance record](../../archive/agent/governance-acceptance-2026-09-28.md)), but used the pre-rename
build, made zero PROD business writes, and did not establish a post-rename real Slack rerun of the
recorded PR head.

See the [AC01–AC20 acceptance matrix](acceptance-evidence.md) for complete evidence and remaining gates.

## DOCS-AUTO-PULL — November 14, 2026

Verification: 82 Python tests passed (22 new real-Git source-sync tests), plus scaffold
and whitespace checks. Production acceptance remains pending.

Owner: Codex. The updater now inspects the full current-checkout-to-target Git diff. Only
known ordinary documentation files fast-forward in place, preserving runtime files/private
state and the validated-artifact cache index. No build, restart or deployment report is issued
for this path. Unknown paths, workspace Markdown, code/configuration, nonregular files and
non-fast-forward targets retain normal deployment. A durable source-sync journal supports
retry/recovery without resetting concurrent edits; receipts distinguish `source_synced` from
`updated` and status keeps source/runtime revisions separate.

Local real-Git and existing updater regression verification recorded with the PR. No live
controller installation, application deployment, merge or Slack send was performed. The
controller is outside the application checkout: install the reviewed version under its lock
with a backup and no active transaction before expecting live behavior. Next: CI/review,
then authorized controller installation and a merged documentation-only PR acceptance.
No product milestone advancement. [Runbook](../runbooks/auto-update-zh.md#纯文档自动拉取).

## 2026-11-16 — Scope documentation PR preparation

Owner: Codex. Seven documentation files isolated from unrelated uncommitted runtime diagnostics.
Reconciled owner-accepted Community runtime scope and November 15 scoped continuation acceptance.
Scaffold, document links and whitespace checks pass; runtime tests not applicable to this docs-only change.
Next: authorized PR, CI/review and merge; no deployment or business-tool expansion.

## 2026-11-18 — SA-OBS-02 receipt schedule recovery

Owner: Codex. Applied the operator-requested 07:30 America/Los_Angeles schedule to the existing daily receipt job using native authenticated RPC. Read-back confirmed exact schedule, enabled state and November 19 15:30 UTC next run. Preserved command, timeout, delivery settings and prior send records; saved private schedule rollback. Local collector retry patch discards partial pagination and retries once after 1 second; 18/18 targeted tests and scaffold passed. Runtime retry patch is not deployed; normal merged-PR rollout remains required. Next: deploy the optional robustness patch through that flow and verify the next clock-triggered delivery. No gateway restart or additional Slack send.

Live integrated preview also passed with the current production renderer: source export, usage refresh and PNG generation for November 17 completed without sending. Output was isolated under the private schedule-fix-preview directory; original artifacts and delivery state were preserved. This verifies generation outside the contention window, not the undeployed retry or next scheduled delivery.

## November 19, 2026 · Scheduled development compatibility

SA-OPS-01 / SA-M1. Codex tested native scheduled collection on OCI with a synthetic Slack transport. Production settings and legacy thread routing require the separately reviewed cutover. [Verification](../reference/slack-scheduler-compatibility.md).

## 2026-11-19 — COMMUNITY-PROFILE-LINK

Owner: Codex. Implemented optional existing-profile association for Discord/Slack public introductions and companion self-only backend API. Synthetic checks passing; native linked-profile registration passed; full optional enable/disable checks and production activation pending. Original checkout changes preserved in a separate worktree. A first loader attempt failed for missing worktree dependencies; local dependencies were reused without editing vendor source. Next: complete loader/CI, deploy backend before Nori, activate under updater lock and verify retained cron/archive/config. Real two-human acceptance remains pending.

Codex activated the administrator-reviewed main routing and scheduling configuration on OCI. Both Gateway health checks passed. Sixteen original job definitions, 46 private files and the baseline history checks passed. Production natural-language timer creation, same-ID adjustment, automatic SSH sandbox execution and thread delivery succeeded. The initial named-harness attempts exposed a runtime-selection error and brittle model transcription of the assignment. The follow-up covers both and passed 104 focused checks. Codex execution and retained-summary readback await production confirmation.

2026-11-19 · Codex deployed PRs #121, #125 and #126 to OCI. The formal-channel timer, two Codex flows and same-thread summary lookup were verified. The final revision closed the CLI task autonomously after a bounded supplement. The dedicated Claude account still needs an organization login. [Release and acceptance](../reference/slack-scheduler-compatibility.md#production-acceptance-on-november-19-2026).

2026-11-19 America/Los_Angeles · Administrator approved the additional CODEX_PATH launcher difference. The isolated ACP launcher now selects official Codex CLI 0.170.0. Live ACP initialize and session/new succeeded and reported gpt-6.2-astra[high]. Actual parent/child turn_context records verified gpt-6.2-astra/high and routine gpt-6.2-sol/low with the development policy present. The launcher backup is stored under /var/backups/nori-codex-launcher-20261120T002636Z. Configuration is installed in the isolated service account, outside the replaceable application checkout.

2026-11-19 · Marked the requested lifecycle, retained-summary deletion and autonomous development acceptance scope complete, linked its existing live evidence and corrected stale status headers. This is a documentation and branch-cleanup closeout. Separate PR #132 remains open.

## NORI-BRANDING · 2026-11-19

Updated local initialization, community config builders and task reply instructions. Existing installations require the documented config delta where the target is implicit. No deployment. Next: upstream direct-notice renderer and channel acceptance. [Nori branding](../reference/nori-branding.md). Owner: Codex.

## NORI-BRANDING · 2026-11-20

Implemented Nori rendering for recognized typed chat notices, Discord realtime voice defaults and plugin display labels. Existing explicit voice prompts take precedence. No deployment or live channel sends. [Coverage and pending producers](../reference/nori-branding.md). Owner: Codex.

## 2026-11-20 — Development Codex credential delivery

SA2-TASK · Owner Codex. Deployed the opt-in route from PR #147. A retained plugin operation prevented hot reload. A service restart loaded the validated config, and a fresh trusted Slack request completed binding. Existing Slack execution identities were preserved. The two dedicated Codex runs and parent review completed the 94-task Linear acceptance. The credential binding and project remain in place.

SA2 #200 · November 22, 2026. Owner Codex. The optional review-store source loads at Router registration. Combined local checks for #199 and #200 passed 1,661 tests with five opt-in skips. Production Slack rollout and restoration are pending merge and deployment.

### 2026-11-27 — Slack background task completion

SA-M1 · Codex. Fixed the native spawn argument override for managed and interactive Slack task runs. The normal Gateway regression passed with synthetic Slack. The thread-rejection regression reproduced the missing channel fallback on OpenClaw 4a11f89e84. Next step is the [upstream delivery change](../reference/slack-task-loop.md#slack-completion-delivery-after-a-background-task). Production rollout and live acceptance remain pending.

2026-11-29 · SA-M2 · Codex implemented receipt-gated managed Slack reports. Local controller tests and the two-Gateway synthetic restart probe passed. Rollout and real Slack receipt verification are pending.

### 2026-11-30 PST — Receipt-gated Slack reports deployed (#275)

SA-M2 · Owner Claude Opus 5.5 (High), coordinated under #265.
- **Rebase and review.** #275 was rebased onto #284 and #286. Three independent Claude reviews ran. They found:
  - three blocking stuck-report cases in round one;
  - one blocking case in round two: no exit once the requester lost access;
  - no blocking issues in round three.

  Every blocking finding was fixed with a regression test. Deferred non-blocking items are listed on the PR: unbounded 60 s history polling, the startup ordering of report settles, a stop/post overlap across two instances, N5–N7 and N10.
- **Local checks.** 110 targeted tests passed. `verify-acp-settlement` passed, including `--slack-report-restart`, and so did `verify-slack-task-loop` and `check.mjs`. `--reject-completion-thread` still reproduces the documented upstream gap for unmanaged tasks.
- **CI and merge.** All seven checks passed on `76f47dd`. The admin squash merge landed at 19:42 PST as `a866b94`.
- **Deploy.** It completed at 19:46 PST: one `nori-slack` restart, Gateway ready, `rein-acp` loaded. The checks after the restart found no wake turns, no settle-wake failures and an OK token check.
- **Configuration.** No migration was needed. The bot token, workspace and the `chat:write`, `channels:history` and `groups:history` scopes were already present.
- **Live acceptance: blocked.** At 19:47 PST a test request in `#rein-agent-test` reached `rein_continuation` through `tool_call` on the Gemini `general` route. Gemini tool-call IDs of 3–8k characters exceeded OpenClaw's 1,024-character `parentToolCallId` limit, and the call failed. The model then looped on `exec` for 7.95M tokens until a thread `stop` ended it at 19:54 PST. No Flow or report was created. Tracked in #292.
- **Next.** Rerun live acceptance once #292 is resolved or the route changes.

### 2026-11-30 PST — #275 live retests, #298 and #305

SA-M2 · Owner Claude Opus 5.5 (High), coordinated under #265.
- **First retest.** #292 was fixed by #294, so live acceptance resumed. At 21:05 the report reached the original thread once (21:09:18), and the Flow settled only after the Slack receipt. At 21:09:43, after the review turn returned `NO_REPLY`, a requester-settle wake re-posted the conclusion (#298).
- **#299.** It cancels Slack messages from a session while a managed report owns the conclusion. It merged at 21:36 as `9a035f3` and deployed with one restart; no wake turns followed.
- **Second retest.** At 21:43 the report again posted exactly once (21:46:02) and settled after the receipt (Flow `76007384…`). The settle wake answered `NO_REPLY` by itself, so #299's cancellation log line is still unconfirmed in production. At 21:46:27 OpenClaw posted its waiting-status placeholder after the reviewing human turn's `NO_REPLY` (#305). The follow-up PR cancels text-only finals from the reviewing run.
- **Tokens.** Both retests stayed under the alarm: 1.65M and 0.9M tokens, no prompt over 150k and no exec loop.
- **Next.** After the #305 fix deploys, rerun the acceptance and close #275.

### 2026-11-30 PST — #275 live acceptance closed

SA-M2 · Owner Claude Opus 5.5 (High), coordinated under #265.
- **Merge and deploy.** #306 merged at 23:01 as `21ae978` and deployed with one restart at 23:04. No wakes followed, the wake check was healthy and the token check passed.
- **Third retest.** The request was posted at 23:08. The report posted once at 23:13:56, and Flow `e51658bd…` settled only after the Slack receipt. At 23:14:02 #306 logged the cancellation of the reviewing run's placeholder.
- **Closure.** The #265 coordinator confirmed the contract and closed #275's acceptance.
- **Token alert.** The run used 2.39M tokens in 15 minutes. Before starting the task, Nori explored the host with about 25 `exec`/`read` calls and copied the production state DB to `/tmp`; the main thread shredded the copy. That exploration is #310.
- **Stop command.** An `@Nori stop` sent during the run was answered afterwards as a new question instead of aborting it. That is #309.

## 2026-12-09 PST — Development-channel Codex routing

Owner: Nori maintainers (implementation by Codex, revised by Claude Opus 5.5). Status: deployed December 10, 2026; owner acceptance pending.

- **Cause.** At 03:19 PST a request to add a member through `rein-people` and open a PR ran in the main session instead of Codex. It made 35 tool calls, grew the prompt from 36k to 126k tokens and used 2.85M tokens before the upstream limit stopped it at 03:21:48. The development prompt and the trusted Slack template described delegation as optional, and `rein-people` told the current session to run the checks and create the PR.
- **Change.** The development prompt, the trusted Slack template, `nori-task-loop`, `rein-people` and `nori-rsi` now send repository changes, pull requests and multi-step investigations to `codex-development` by default. They explain the reason (each tool call resends the thread's full context) and how main dispatches, follows up and reports. Quick reads and operational checks stay direct.
- **No tool refusal.** The first revision refused git and `gh pr` writes in the main session. The owner chose guidance over a block, so that check and its test were removed; a test now confirms these commands pass the hook.
- **Progress wakes.** The development Codex is spawned without `streamTo`, so intermediate progress no longer wakes main; the completion still does. Repeated cooldown notices from independent wakes are #412.
- **Compaction.** No change. OpenClaw 2026.11.13 has no per-agent or per-session context cap, and `rein-router` writes its `contextTokens` (live 200,000) to every generated model. Main compacts at about 150,000 tokens. The rejected candidate, 65,536 on one shared entry, would have reached every channel and been overwritten at the next catalog sync. The narrowest option, a development-scope route model with its own cap, needs a `rein-router` change and is left for a follow-up.
- **Checks.** `pnpm check` and the targeted task-loop tests passed locally.
- **Deployment, December 10, 2026 (PST).** The owner authorized the merge and rollout.
  - 10:48: active runs were clear and #413 was merged as `3f98fb3`.
  - The updater first deferred the deploy with `checkout_has_local_changes`. The cause was three untracked usage-receipt files that Nori wrote under `workspace/artifacts/` on December 9. They were left in place, and `/workspace/artifacts/` was added to the deployment checkout's `.git/info/exclude`.
  - The next retry built and deployed. The gateway restarted at 10:51:51 and the updater reported `updated` at 10:52:55.
  - 11:03: after another active-run check, `scripts/configure-trusted-slack-guidance.mjs` rewrote the guidance block in two Slack prompts, the `*` entry and the development channel. Nothing outside the managed block changed, and native validation passed for base and candidate.
  - The write used the updater lock, sha `f20cd886`→`54fcbf11`, with the backup and `rollback.sh` in `/var/lib/nori-updater/config-backups/dev-codex-413-20261210T190315Z`. The gateway was stopped for the write and started at 11:03:20.
  - Post-restart: the service is active, the token-burn check is OK (0 calls) and the wake check is healthy (0 wake or resume turns).
  - Acceptance is pending: a repository request in the development channel, such as the Sam Liu retry, should go to `codex-development`, and its completion should be reported in the thread.

Nori communication · December 19, 2026 (PST) · Codex. Shared clear writing and role defaults passed 50 local tests and scaffold. Pending CI, managed workspace refresh and seven live writing scenarios.

## NORI-AI-NEWS · December 19, 2026 PST · Codex

Partial rollout. Backed up the private bundle, configuration and ledger, then installed the multi-channel sender in the preserved runtime. Slack and Discord each returned five text messages and two images for today's edition. Discord converted the images to JPEG. Lark rejected the upload before dispatch (99991672). The reconciled image is ready for the same edition after the community app gains `im:resource:upload`. The full check reports the missing Feishu receipt. No older editions were sent. To pause either addition, remove its additional route and keep its ledger.

NORI-AI-NEWS · 2026-12-20 PST · Codex. The Lark image sender retries verified pre-dispatch HTTP 502/503/504 failures twice. All 70 local tests and scaffold passed. Pending CI, private runtime sync and authorized reconciliation of the December 20 edition. Check the next scheduled run and confirm Lark permissions if upload is denied.

NORI-AI-NEWS · 2026-12-20 22:41 PST · Codex. Backed up the runtime and reconciled the upload against the native pre-dispatch error and empty queue. Authorized Lark-only recovery stopped before dispatch on 99991672. Both images remain ready pending im:resource:upload. The CLI failure envelope now has regression coverage. All 71 local tests passed. Resume only these two images after permission activation and verify all routes.

NORI-AI-NEWS · 2026-12-21 PST · Codex. With operator approval, enabled the Lark tenant im:resource scope. Backed up the private sender, manifest and ledger. The sender initially rejected the direct plugin receipt. Validated the saved receipt, installed the fix, reconciled the first image and sent the remaining three. No Slack or Discord resend. Scaffold and 72 tests passed. Native daily verification passed manually. Pending CI and the next scheduled run.

CI scope · December 21, 2026 (PST) · Codex. Split standalone Nori tests from SDK tests and select gateway probes by input. Keep the required integration result on PRs and full manual verification. Removed the duplicate main push run. An exploratory full run without the SDK failed on native imports, SQLite and a fixture executable path containing spaces. After using Node 24.16.0 at a space-free path and separating SDK tests, standalone tests passed 1,596 with two skips. Scaffold, scope (11), workflow parsing and AI news (70 passed, two skipped) passed. GitHub must verify both paths before merge. Revert this CI change to restore the previous workflow. No runtime deployment or product milestone.

CI review · December 21, 2026 (PST) · Codex. Reproduced the missing loader selection and separated it from proposal checks. Member introductions, tool bridge and its MCP fixture now select native loading. After syncing #469, all 12 scope tests, scaffold and workflow mapping passed. Standalone suite passed 1,609 with two skips. Hosted native run pending.

2026-12-21 PST · Codex · R28 · Corrected an initial tool-use requirement that failed read-only video results and shortened the workspace instructions. Scaffold and 159 CMO tests passed, one Linux UID test skipped. After CI and deployment verify video routing, install only video planning and review alongside existing reminders, verify delivery and submit the brief once.

## HERMES-FEASIBILITY · December 14, 2026 (PST)

Codex completed the [study](../../hermes-study/README.md). Scripted edits passed after correcting a false Claude completion. Process reattachment did not preserve final poll evidence. NO-GO pending paired Linux trials and verified admission. Reconcile overdue flows first. No deployment.
