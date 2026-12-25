# Updating OpenClaw

🧭 [Handbook / 维护手册](../../human/README.md)

Nori-Agent does not fork OpenClaw. The official source is vendored as a git submodule at
`vendor/openclaw`, pinned to one reviewed commit. Rein behaviour lives in `plugins/`, so upgrading consists of reviewing the new pin, rebuilding the runtime, and checking plugin compatibility.

Read the pin from the repository instead of trusting a number in a document:

```sh
git -C vendor/openclaw rev-parse HEAD          # commit currently checked out
git ls-files -s vendor/openclaw                # pointer recorded by the index
git ls-tree HEAD vendor/openclaw               # pointer recorded by the last commit
node -p "require('./vendor/openclaw/package.json').version"
```

Check `engines` and `packageManager` in `vendor/openclaw/package.json` for the current requirements. At pin `4325eea` (v2026.11.13) they are Node `>=24.16.0 <25` or `>=26.1.0`, and pnpm `12.15.0`.

## Recurring updates (#295)

Decided after the 2026.9.5 → 2026.11.13 upgrade. That bump closed 32,081 upstream commits at once, needed a one-way state migration and about a day of fixes. Small, regular bumps avoid that.

- **Cadence.** Monthly, to the latest extended-stable line (`YYYY.M.33` and later patches), in the third week after `.33` ships. Take maintenance patches (`.34`, `.35`, …) only when a watched fix is in them. A security fix, or a fix we are waiting for, may jump the queue. Never fall more than two finished months behind.
- **Owner.** The #265 coordinator, or a scheduled task, starts one implementation agent per bump. The agent follows the repository model-routing policy. One independent review is required before merge, and the coordinator schedules merge and deploy.
- **Per bump, the agent:**
  1. Creates the branch `chore/openclaw-<version>` and runs `pnpm upstream:update <tag>`.
  2. Writes a short diff report:
     - commit count and release notes;
     - plugin SDK export changes;
     - deprecations and removed surfaces (`docs/plugins/sdk-migration/removed-surfaces.md`);
     - schema-version changes (`openclaw-schema-versions.ts`). A change here means a **one-way** state migration: OpenClaw 2026.9.5 exits 0 on migrated state.
  3. Updates `packageManager`, plugin `peerDependencies`, and Node in CI and in `deploy/nori-updater.example.json`, then fixes fixtures until `pnpm check` and `pnpm test` pass.
  4. Opens the PR with the report. CI must be green, and any `continue-on-error` must cite a tracking issue.
- **Deploy checklist** (lessons from 2026-12-01):
  - Run `~/.nori-hygiene/check-token-burn.sh 15` before the deploy and after it.
  - Run `check-wake-282.sh` after every restart. On an ALERT, follow the [token runaway runbook](../reference/oci-operations.md) ("Token 失控应急").
  - **Schema change.** Take an independent backup first (native `openclaw backup sqlite create`). The 11.13 migration took 139.8 s, so check that `/etc/nori-updater.json` `healthTimeout` covers it. It is 300 s since 2026-12-01; raise it under the updater lock for that deploy only.
  - **Emergency brake.** Before an emergency restart, hold the runaway sessions with `node scripts/restart-resume-hold.mjs` (#334).
  - **Acceptance.** Run the per-channel checks: Slack, Discord, both Lark accounts, routing, cron, ACP delegation. Schedule only one live acceptance per 15-minute window; the coordinator schedules them.
- **Rollback.** Within about 2 h, use the updater's `previous-candidate-*` (old code plus pre-migration state; see [updater recovery](updater-recovery-zh.md)). Anything written after the cutover is lost. Later than that, fix forward.
- **Upstream watch** (no model calls). Weekly, check:
  - the issues and PRs we depend on;
  - `src/plugins/compat/plugin-sdk-subpath-records.ts`, `removed-surfaces.md`, `src/cron/service/failure-alerts.ts`, `openclaw-schema-versions.ts` and `extensions/{slack,discord,feishu,acpx}`;
  - the keywords `BREAKING`, `deprecat`, `plugin-sdk`, `heartbeat`, `tool_call`.

### Read-only preview and weekly watch

With an existing OpenClaw checkout, run `pnpm upstream:update --extended-stable --report`
**before** switching revisions. This compares the checkout's HEAD (ignoring local edits)
with the newest numeric `[v]YYYY.M.33` through `.39` tag on its origin. Check that HEAD
matches the intended pin first. Use `pnpm upstream:update <ref> --report` for a specific
release. The helper fetches history in a temporary bare repo, so a shallow pin stays
shallow. Both commits must be available from origin. The digest takes the first 20
nonempty added CHANGELOG lines. Review the full changelog before accepting a bump.
**Omitting `--report` performs the normal detached checkout**, including with
`--extended-stable`.

The weekly Action is off unless an authorized maintainer sets the repository Actions
variable `OPENCLAW_WATCH_ISSUE` to an open local tracking issue number. Clear it to
disable future runs. It runs Mondays at 09:17 PST / 10:17 PDT, serializes runs and
checks all comment pages for the Actions bot's Monday marker in Los Angeles time.
Keep those comments intact. The first scan covers seven days. Later scans use the
last successful comment's upstream main SHA, including across missed weeks. If
history diverges or an API read fails, investigate before retrying. The script
does not post partial results or backfill separate comments for missed weeks.

Maintain the dependency numbers in `scripts/watch-openclaw.mjs` alongside the
upstream references in the handbook. The watch reads public issue/PR state, lists
up to 80 distinct file status/path pairs and 80 matching commit links with counts
and a range link. It searches commit subjects and bodies case-insensitively. Only
the designated local issue receives a comment. No upstream write or model is used.
For offline verification run `GIT_ALLOW_PROTOCOL=file node --test tests/update-openclaw.test.mjs tests/watch-openclaw.test.mjs`.
Live acceptance still needs authorized scheduled runs and comment links (#357).

**Cost** (estimated from the 2026-12-01 upgrade and its CI runs):

| | Monthly line bump | Maintenance patch | The 9.5 → 11.13 jump |
| --- | --- | --- | --- |
| Agent time | 6–12 h | 1–2 h | 65–100 h |
| Agent tokens | 5–12M | 1–2M | 55–100M |
| CI | 3–6 runs, 60–150 min | 1–2 runs, 20–40 min | 15–30 runs, 300–700 min |
| Live acceptance (model tokens) | 0.5–1M | ~0.2M | 1–3M |

A year of monthly bumps is about 72–144 h. Two half-yearly jumps would be about 200–300 h, each with a one-way-migration risk. Staying frozen also has a cost: on 2026-11-30 alone, wake bugs already fixed upstream burned about 41M tokens (#282).

## Ground rules

- Treat `vendor/openclaw` as read-only. Do not edit tracked files there, and never commit Rein
  code into it.
- Keep the pin on a detached commit. A submodule pointer records a commit; a branch name would
  move under you.
- Runtime config and state live under `runtime/` (gitignored). An update never touches them, and
  never touches `workspace/` or `plugins/`.
- Do not claim an update works until the rebuilt CLI loads `rein-operations` and answers
  `rein_status`.

## Reviewed update

From the repository root:

```sh
git -C vendor/openclaw rev-parse HEAD              # note the current pin
pnpm upstream:update <branch|tag|commit>    # default is main
```

What the script does, in order:

1. Rejects a ref that is not a plain branch, tag or commit name.
2. Refuses to continue when `vendor/openclaw` has local changes.
3. Runs `git fetch --depth=1 origin <ref>` and `git checkout --detach FETCH_HEAD`.
4. Prints the previous and candidate commit. It restarts no service and edits no Rein file.

If the fetch fails, the checkout stays on the previous commit. When the script finishes you are on
a detached candidate that is not yet trusted or committed. Do not run `git submodule update` before accepting/staging that candidate; it intentionally restores the recorded old pin. The previous commit remains available locally for the printed rollback and two-tree diff; fetching deeper history is needed for ancestry/bisect.

Check the candidate package's `engines` and `packageManager` before installing. If its OpenClaw version changes, update the plugin peer/build metadata in the working tree for the candidate, then retain those changes only after compatibility checks pass. Do not widen compatibility speculatively.

## Review the candidate

```sh
git -C vendor/openclaw log --oneline -1
git -C vendor/openclaw diff --stat <previous-sha> HEAD
pnpm --dir vendor/openclaw install --frozen-lockfile
pnpm --dir vendor/openclaw build
pnpm run check
pnpm test
pnpm openclaw plugins doctor
pnpm openclaw plugins inspect rein-operations --runtime --json
pnpm verify:plugin
```

Then start a local gateway and exercise the tool with synthetic data:

```sh
pnpm openclaw gateway run
pnpm openclaw gateway health --port 18791   # from a second terminal
pnpm smoke:gateway
```

Accept the update only when the plugin loads, `rein_status` answers, and the checks pass on the
candidate. Read upstream `CHANGELOG.md` for breaking changes before deciding.

## Compatibility fields

`plugins/rein-operations/package.json` states the window the plugin was built against:
`peerDependencies.openclaw`, `openclaw.compat.pluginApi` and `openclaw.compat.minGatewayVersion`.

Widen those only after a candidate passes the review above, and change them in the same commit as
the new pin so reviewers can see both together. The plugin imports only the public
`openclaw/plugin-sdk/plugin-entry` entry point; plugin APIs are still experimental upstream.

## Commit the new pin

```sh
git add vendor/openclaw
git commit -m "Update vendored OpenClaw to <version-or-sha>"
```

The commit records the submodule pointer. Reviewers then read the pointer change plus the
plugin-side compatibility edits, without diffing upstream source.

## Rollback

The script prints the exact rollback command, for example:

```sh
git -C vendor/openclaw checkout --detach <previous-sha>
```

To return to the commit the repository records instead:

```sh
git submodule update --checkout vendor/openclaw
```

After either form, rebuild `vendor/openclaw` before running the CLI again. Local config in
`runtime/openclaw/openclaw.json` and its generated token are preserved; nothing needs
regenerating.

## Shallow fetch caveat

Updates fetch with `--depth=1` to stay fast. If you need upstream history to read a diff or bisect:

```sh
git -C vendor/openclaw fetch --unshallow
git -C vendor/openclaw fetch --tags
```

Both require network access and are optional.

## If the plugin fails on a candidate

The plugin is the likely breakage point, not the runtime. Reproduce with
`pnpm openclaw plugins doctor`, adjust `plugins/rein-operations` to the new public SDK
surface, and re-run `pnpm test`. If the candidate cannot be made to work, roll the pin back, keep
Rein on the known-good commit, and report the incompatibility instead of editing upstream source.

## Automated coverage

`.github/workflows/openclaw.yml` selects checks by changed paths. Feature branches run on
`pull_request`; only `main` also runs on `push`, avoiding two runs for the same feature-branch
commit. A newer commit cancels the older run. Manual `workflow_dispatch` always selects all suites.

| Change | Checks |
| --- | --- |
| Nori business tools, tool-call reply guards, operations manifest or entry point | Nori plugin checks: all Rein Node tests, scaffold validation, offline routing corpus, real OpenClaw loader checks for default, backend-backed and legacy proposal tools |
| `plugins/rein-router/**` | Plugin checks plus Router/Magpie native probes, offline provider fixtures and Router Console browser checks |
| Upstream pin, dependencies, CI setup, shared runtime scripts, shared libraries (`packages/**`, including `packages/isolation-core`), native fixtures, or unfamiliar executable paths | All suites |
| Documentation, brand assets, or coding assistant development configuration only | Scaffold checks and CI scope tests; no OpenClaw installation/build |

Unit-test-only changes run the plugin suite; native fixture and explicitly enabled native-test
changes retain full integration. Browser tooling has its own existing browser workflow and still
runs the common plugin tests. Workspace/config changes follow `scripts/ci-scope.mjs`; ambiguous
paths and unavailable Git diff history fall back to all suites. The selector tests cover mixed
changes, deletions, renames, PR merge bases and failure propagation.

Plugin checks use the real pinned SDK, not a stub. Source, dependency store and build outputs
have separate caches. The source action reads the gitlink from the checked-out commit, fetches
that SHA directly on a miss, and saves a standalone, pristine checkout **before** installation.
Cache hits must match the pin and have no tracked, untracked or ignored worktree changes.
Source caches never include the parent repository's credentials, runtime profiles or installed
dependencies. There are no cross-revision restore keys.

Build reuse requires the exact upstream commit, Node and actual pnpm versions, OS/architecture,
and setup action. The upstream commit already identifies its manifests, lockfiles and build
scripts; Rein package metadata and its lockfile no longer invalidate the upstream build.
The dependency store still follows both lockfiles and the toolchain. Build caches include only
root/package `dist`, the runtime overlay and untracked upstream-declared generated assets.
Restored freshness stamp times are refreshed through the upstream helper without changing
their producer identity.

When routing or isolation is selected, a shared preparation job populates the source and build
caches first. Plugin-only changes prepare inline to avoid an extra runner and installation. Its cache post steps finish before the plugin, routing and isolation jobs start
in parallel on separate runners. Every original test and probe remains in its original suite;
parallelism does not share ports, runtime profiles or test workspaces. Cold builds happen in
preparation, while consumers normally restore the exact build. Cache eviction or a failed cache
save may still require a consumer to rebuild safely. Shared preparation adds runner overhead
on warm runs; compare end-to-end timings, not just individual job durations. All runtime
jobs check that upstream remains unchanged.

The existing `OpenClaw integration / integration` check remains as an always-running result gate.
It fails if change detection or required shared preparation fails, or any selected suite fails,
is cancelled or is unexpectedly skipped. Documentation-only changes report success after explicitly skipping runtime suites, so
branch protection does not wait for a path-filtered workflow that never started. Keep this aggregate
check required; individual conditional suites need not be required separately. Repository-root
`.codex/**`, `.claude/**`, `.opencode/**`, `opencode.json`, and `opencode.jsonc` follow the same
skip policy. Markdown instructions such as `AGENTS.md` and `CLAUDE.md` already follow the
documentation rule. Mixed changes still select coverage for every affected runtime path.
The lightweight scaffold workflow also tests the selector without installing OpenClaw. Changes to
the selector or OpenClaw workflow itself still select all suites. See
[GitHub's required-check guidance](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks).

To reproduce the common plugin checks after preparing the pinned runtime:

```sh
pnpm check
pnpm test
pnpm eval:subscriptions
pnpm verify:plugin
pnpm verify:proposal-tools
```

See [setup](../reference/setup.md) for the full local bootstrap and [architecture](../../archive/agent/architecture.md) for why the
boundary sits here.
