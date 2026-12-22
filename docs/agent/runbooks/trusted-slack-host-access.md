# Trusted Slack host access

🧭 [Handbook / 维护手册](../../human/README.md)

[中文说明](trusted-slack-host-access-zh.md)

Operator-requested development/RSI capability change; no change to PRD governance authority.

The operator-authorized Slack profile uses host tools for normal development and RSI.
For both `main` and `director-control`, configure:

```json
{
  "sandbox": { "mode": "off" },
  "tools": {
    "profile": "full",
    "exec": {
      "host": "gateway",
      "mode": "full",
      "applyPatch": { "enabled": true, "workspaceOnly": false }
    },
    "fs": { "workspaceOnly": false }
  }
}
```

Remove the old controller-only AGENTS instructions and the empty skills allowlist.
Disable the old `rein-acp` authorization/coordinator plugin, whose runtime invariant
requires the restricted controller tool surface. Keep `acpx` and the existing ACP
backend configured for optional delegation. Keep Slack account/channel admission
controls. Do not apply this configuration to the Discord profile.

Install `plugins/rein-host-guard` in a private preserved runtime directory, add it to
`plugins.load.paths` and `plugins.allow`, and enable its entry. Its config requires
`defaultCwd` and absolute `protectedPaths` (system directories, deployed OpenClaw,
core plugins and the guard itself). The plugin registers only a `before_tool_call`
accident guard (deletions, plus the optional channel read boundary below); its entry needs no `hooks` grants (`allowConversationAccess` and
`allowPromptModification`, formerly `allowPromptInjection`, are not required).

### Operating guidance (native Slack channel prompt)

[`templates/trusted-slack-operations.md`](../../../templates/trusted-slack-operations.md) is the only
source of the operating guidance. Install it as native Slack channel `systemPrompt` text:

```sh
node scripts/configure-trusted-slack-guidance.mjs --config <private openclaw.json> --out <candidate.json>
node scripts/configure-trusted-slack-guidance.mjs --config <candidate.json> --check
```

The helper writes the marked block to `channels.slack.channels["*"].systemPrompt` and inserts
it at the front of every Slack channel entry that already has its own `systemPrompt`; other
prompt text and all other settings are preserved, and rerunning replaces the block in place.
It refuses to create a missing `"*"` entry, because that would change Slack admission.
The input must be the plain-JSON private config (no JSON5 syntax or `$include`).

Production procedure: hold the updater lock (`sudo flock -n /var/lib/nori-updater/update.lock …`),
re-read the current private config and copy it to a dated root-only backup directory, generate
the candidate from that fresh copy, run `--check` and native `openclaw config validate` on it,
confirm that only `systemPrompt` fields under `channels.slack` changed, then install it over the
config with the original owner and mode. `systemPrompt` is hot-reloaded without a gateway
restart; recheck health afterwards. Never overwrite the config with an older copy.

Why native channel config, not a workspace `AGENTS.md`: in the shared gateway `main` serves
admitted Slack channels **and** internal Lark, and its workspace is the deployed repository
`workspace/`, so workspace text would reach Lark and every other `main` turn. Native Slack
resolves a channel's own `systemPrompt` first and then the `"*"` entry's, and only for Slack
channel messages and slash commands. Discord, Lark and the Community profile never read
`channels.slack`. A new channel added without its own prompt inherits the `"*"` guidance;
a channel given its own prompt must include the block, which `--check` reports.

Scope compared with the former plugin hook: the hook added the text to every turn whose
channel was Slack, including Slack-originated subagent turns. Native channel prompts reach
inbound Slack channel and thread messages and slash commands; Slack DMs are disabled.

Live drift reconciled on 2026-11-30 (owner decision): an uncommitted 2026-11-07 operator repair
had extended the runtime guard copy. Its longer guidance text (thread replies, memory instead of
config edits, execution-environment caveat) is now the template verbatim. Its gate to agents
with `sandbox.mode: off` and `exec.host: gateway` is unnecessary because every admitted Slack
channel binds to such an agent (`main`). Its Slack greeting hook, which set `toolsAllow: []` for
greeting-only turns, is retired: the guidance asks for prompt, concise greeting replies without
restarting earlier investigations, and the development channel prompt asks for greeting replies
without tools, so this is now prompt guidance, not hard enforcement.

### Channel read boundary for runtime state and credentials

Owner decision, 2026-11-30 PST: channel task sessions keep `exec` and the file tools, but
may not read, list, search or copy Nori's runtime state, credentials or plugin source. Only
the development channel and the operator main session keep full read access. The guard's
optional `readProtection` block enforces this in `before_tool_call`; without it the guard
only blocks deletions, as before.

Production policy (inside `plugins.entries["rein-host-guard"].config`, next to the existing
`protectedPaths` and `defaultCwd`; `R` stands for `/home/ubuntu/rein-agent`):

```json
"readProtection": {
  "exemptSessionKeys": ["agent:main:slack:channel:c0cd97xd6ca", "agent:main:main"],
  "paths": [
    "R/runtime/openclaw/state", "R/runtime/openclaw/agents", "R/runtime/openclaw/logs",
    "R/runtime/openclaw/config-backups", "R/runtime/openclaw/operator-backups",
    "R/runtime/openclaw/rein-acp", "R/runtime/magpie", "R/runtime/host-permission-backups",
    "R/runtime/host-guard", "R/plugins", "R/secrets", "/var/lib/nori-updater",
    "R/runtime/daily-agent-receipt/config.json", "R/runtime/daily-agent-receipt/sources.json",
    "R/runtime/daily-agent-receipt/state", "R/runtime/daily-agent-receipt/imports",
    "R/runtime/openclaw/media/daily-agent-receipt", "R/runtime/discord-onboarding/config.json"
  ],
  "globs": [
    "R/runtime/**/*.env", "R/runtime/**/*.sqlite*", "R/runtime/**/openclaw*.json*",
    "R/runtime/openclaw/*.key"
  ],
  "names": [
    ".env", ".env.*", "SECRETs.md", "providers.json", "logins.json", "auth-profiles.json",
    "openclaw*.sqlite*", "openclaw.json", "openclaw.json.*"
  ],
  "walkablePaths": [
    "R/runtime/openclaw/media", "R/runtime/openclaw/skills", "R/runtime/openclaw/plugin-skills",
    "R/runtime/seo/reports", "R/runtime/seo/reviews", "R/runtime/ai-news"
  ]
}
```

Write `R` out in full; the guard requires absolute paths. The production checkout's own
`.env*` and `SECRETs.md` match by name, and so does `runtime/magpie/config` (`providers.json`,
`logins.json`), which is also covered by its directory.

- **Development checkout inspection.** Main's exempt Slack channels and their threads may use
  GitHub CLI with jq selectors, inspect Git history and diffs, and search the deployment checkout
  root (the parent of the configured `workspace`) with ordinary `rg`, `find`, `fd` and `tree`.
  This permits filename discovery under the checkout. Explicit credential paths, environment
  dumps, token output and deletion checks still apply. Use plain `gh pr checks NUMBER` on gh 2.45.
- **Verified local use.** The baseline `credentials` rules apply first, including checks for
  process dumps and credential-printing commands. For a local host tool refused only by these
  rules, main can proceed in an interactive Slack user run if the exact channel or numeric
  thread belongs to both an enabled development route and an exempt main Slack channel. The
  plugin checks the requester, account, workspace, private channel and current membership via
  Slack on each such call. No wildcard grants, cron, child or operator fallback. File permissions,
  protected deletions, business permissions and message attachments keep their own checks.
- **Exposure response.** Prefer credential use inside the process. The host plugin filters
  recognized token formats, credential assignments and known secret environment values on
  transcript writes and native outbound hooks. ACP scans direct Slack report text and raw uploads.
  Detection is best effort. Persistence filters do not isolate the live model, arbitrary network
  clients, encoded content, compressed files or other logs. Native attachment checks cover paths,
  not arbitrary file contents. Never echo tokens or use shell sends to bypass a refusal.
  Install the reviewed `deploy/nori-cron-monitor.py` under `/opt/nori-updater` after backing up
  the installed copy. Its existing minute timer reads `rein_credential_event` from the gateway
  journal. Check #nori-alerts for transcript redaction, outbound refusal or possible delivered
  exposure. Each stage has a separate one-minute cooldown. For a delivery alert, contain the
  message, verify the affected service privately, revoke and rotate exposed credentials and
  review recent access. No values are included in alerts. Roll back the plugin and restore the
  prior monitor to undo both changes. Remove the channel exemption to withdraw the grant.
- **Baseline.** The credential block takes `paths`, `globs` and `names` like the outer block.
  The gateway journal and unit properties stay diagnostics, readable in the exempt sessions.
  Production value:

  ```json
  "credentials": {
    "paths": ["/home/ubuntu/.ssh", "/home/ubuntu/.config/gh", "/home/ubuntu/.codex", "R/secrets",
      "R/private", "R/runtime/magpie", "/etc/nori-codex-development", "/var/lib/nori-updater/config-backups",
      "R/runtime/seo/bing-api-key.txt"],
    "globs": ["R/runtime/**/*.env", "R/runtime/**/*.key", "R/runtime/**/*.json", "R/runtime/**/*.json.*",
      "R/runtime/**/*.sqlite*"],
    "names": [".env", ".env.local", ".env.production", "SECRETs.md", "providers.json", "logins.json",
      "auth-profiles.json", "caller-keys.json", "openclaw.json", "openclaw.json.*"],
    "walkablePaths": ["R/runtime/openclaw/logs", "R/runtime/openclaw/media", "R/runtime/openclaw/skills",
      "R/runtime/openclaw/plugin-skills", "R/runtime/seo/reports", "R/runtime/seo/reviews", "R/runtime/ai-news",
      "R/runtime/daily-agent-receipt/state", "R/runtime/daily-agent-receipt/imports"],
    "globExceptPaths": ["R/runtime/ai-news", "R/runtime/seo/config.json", "R/runtime/seo/reports", "R/runtime/seo/reviews", "R/runtime/seo/jobs.json",
      "R/runtime/daily-agent-receipt/config.json", "R/runtime/daily-agent-receipt/sources.json",
      "R/runtime/daily-agent-receipt/state", "R/runtime/daily-agent-receipt/imports",
      "R/runtime/openclaw/media/daily-agent-receipt", "R/runtime/discord-onboarding/config.json"]
  }
  ```

  Since December 15, 2026, pair receipt and onboarding JSON exceptions with the same outer
  `paths` entries. This keeps direct reads in the exempt development and operator sessions.
  Only state and imports need new credential walk permissions. Keep rollback copies outside
  those directories. Verify a source list and the selected day’s supplemental coverage before
  attributing a specific Codex installation to a receipt.

  `globExceptPaths` (December 6, 2026) lists exact `.json` files, or directories whose `.json`
  files the `globs` do not cover. Other glob matches there (`.env`, `.key`, `.sqlite`, `.json.*`),
  fixed `paths` and `names` still apply, and the entries are not walkable unless also listed in
  `walkablePaths`. Each entry must be a normalized literal path strictly inside a glob's fixed
  directory; the guard refuses to load with `/`, the glob directory itself, `..` or a wildcard. Production lists the AI news job directory, whose JSON is
  only channel IDs, public articles, plans, rehearsals and delivery receipts (its configuration,
  state and editions on December 6; the whole directory from December 7, because the job names
  `skills/ai-news/sources.json` and paths through shell variables such as `$ED/draft.json`), and
  the SEO weekly review's config locator, collected Search Console reports, reviews and job list
  (owner decision, December 6).
  `R/runtime/seo` holds `google-service-account.json` and `bing-api-key.txt`, which stay protected;
  that is why only its `reports` and `reviews` subdirectories are walkable (December 7). Until then
  `R/runtime/seo` itself was walkable, so a wildcard such as `cat R/runtime/seo/*` reached both keys.
  `R/runtime/ai-news` is walkable as a whole (December 7): the job runs inline Python from that
  directory, and the guard reads any `[...]` in it as a wildcard walk. Its two gateway configuration
  backups moved to `/var/lib/nori-updater/config-backups/ai-news-backups-20261116T112307Z`.
  Never keep a credential in a walkable directory; `scripts/check-cron-access.mjs` fails if one is
  there (see "Scheduled jobs" below). Code before this key rejects it, so
  remove it from the live configuration before reverting the plugin. See
  [AI news](../reference/ai-news.md#december-2026-outage-and-delivery-check).

  Runtime JSON is covered by pattern, not by name: the gateway configuration holds
  `gateway.auth.token`, and its many backups, candidates and validation copies carry the same values.
  The state and agent SQLite stores hold secret-store entries and auth profiles. Logs, media and
  skills stay readable and walkable in the exempt sessions, so `grep -r` over gateway logs still
  works there. Native diagnostics (`rein_self_status`, `rein_task cron_diagnosis`, scheduler
  list/status) are unaffected. Commands that use a credential without naming it, such as `git push`
  over the configured SSH key or `gh pr create`, are unaffected. A project's `.env.example` stays
  readable.
- **Who is exempt.** A session key equal to an exempt key, or one starting with it followed by `:`,
  is not checked. Development-channel thread keys look like
  `agent:main:slack:channel:c0cd97xd6ca:thread:<ts>`; `agent:main:main` is the CLI, TUI and Control UI
  session. Every other session is checked, and so is a call with no session key: other Slack
  channels, Lark, cron agent turns, OpenClaw's background curators, and subagents. Subagents
  are checked even when the development channel started them, because their key
  (`agent:main:subagent:<id>`) does not say where they came from. Cron `command` payloads run
  without model tools and are not affected.
- **What is refused.**
  - File tools: `read`, `write`, `edit`, `ls`, `pdf`, `view_image`, `image`, `memory_get` and the
    `message` tool's local media paths, on a protected path; `apply_patch` adding, updating, moving
    or deleting one.
  - Shell tools: `exec`, `process` (including `send-keys` arrays) and `terminal` arguments that name
    one. A name match counts anywhere in the command, so `cp …/openclaw.sqlite /tmp/x` and querying
    `/tmp/openclaw-inspect.sqlite` are both refused. This includes text that only mentions a name,
    such as `echo .env >> .gitignore` or a heredoc that mentions `.env`, and a development project's
    own `.env*` files: outside the exempt sessions those need a script or another file name.
  - Spelling variants: path-like `{a,b}` braces are expanded (more than 64 combinations become
    wildcards), `{x..y}` sequences and `[…]` classes count as wildcards, and quotes and backslashes
    inside a word are removed (`"$HOME"/rein-agent/…`, `sta\te`). A wildcard (`runtime/openclaw/*`,
    `lo*/x.log`, `*.env`) counts as a walk of its fixed directory.
  - Relative paths resolve against the working directory and any `cd`, `pushd` or `git -C`
    target. A multi-segment path whose first segment does not exist there is also tried against
    the working directory's ancestors, so `runtime/openclaw/state` typed from the workspace is
    caught. A project's own `plugins/` or `secrets/` folder, including new files in it, is not,
    when the command runs in the project or `cd`s into it first and the folder already exists.
    A project inside the production checkout, or one entered by `cd` from it, cannot create its
    first `plugins/` or `secrets/` folder through the shell.
    Fragments longer than 4096 characters, with more than 128 segments, or with a segment over 255
    are not treated as paths (for example an inline base64 blob). In every session, a call whose
    working directory is longer than 4096 characters or deeper than 128 levels is refused (far
    beyond any working directory a task uses), and a deletion command with more than 20,000 distinct literal
    operands is refused rather than checked one by one. Each call has a fixed budget for
    relative-path resolution (and at most 64 `cd` steps and 32 working directories), so very large
    scripts stay fast; beyond the budget only absolute paths and protected names are checked.
  - Tree walks (`grep -r`, `rg`, `find`, `tar`, `rsync`, `cp -r`, `ls -R`, `du`, …) on an ancestor of
    a protected path, such as `grep -rn … /home/ubuntu/`, and anywhere under a glob's fixed prefix
    (`runtime/`) except the `walkablePaths`. A walk without an explicit path operand (`rg TODO`) is
    judged by the directory it runs in: the last `cd` target, else the working directory. Only
    path-like arguments (containing `/`, `.`, `..` or a wildcard) count as operands.
  - Git commands that print contents in a repository that contains a protected path. The
    production workspace sits inside the production checkout's repository, so from the default
    working directory these are refused:
    - `log`, `show`, `diff`, `whatchanged`, `stash`, `reflog`, `range-diff` and `diff-*` with a patch
      option (`-p`, `-u`, `-U<n>`, `--unified…`, `--patch…`, `--cc`, `-c`, `-m`, `--full-diff`,
      `--word-diff…`, `--binary`, `-L/-G/-S…`), whatever summary flags accompany it. The same letters
      on other subcommands (`commit -m`, `push -u`, `fetch -p`) are not patch options;
    - `show` and `diff` unless an output-only option is given (`--stat…`, `--shortstat`, `--numstat`,
      `--dirstat…`, `--raw`, `--compact-summary`, `--name-only`, `--name-status`, `--summary`, `-s`,
      `--no-patch`, `--quiet`, `--exit-code`);
    - `archive`, `bundle`, `cat-file`, `format-patch` and `grep` always.

    `git status`, `git log` without a patch option (including `--oneline` and `--format`), the
    output-only forms above, and every git command in another repository still work. Only `git`
    in command position counts, so text that mentions `git diff` mid-sentence is not a call; a
    heredoc line that starts with `git diff` (or follows `then`) still counts. The repository is
    found from `-C`, `--git-dir` or `--work-tree` (resolved from the latest `cd` target), else the
    directory the command runs in.
  - Environment and journal: `env` or `printenv` without a command to run, bare `export`,
    `declare`, `typeset` or `set`, `compgen -e`, `bash -c env`, BSD-style `ps e…`, `systemctl
    show-environment` or `show` without `-p` (or with `-p Environment`), `/proc/*/environ` and
    `journalctl`. `exec` children inherit the gateway's environment, and OpenClaw strips only
    dangerous variable names, so the gateway's credential variables would otherwise print.
    `sudo` with common options (`-u <user>`, `-E`, `-i`, `-s`, …; not every long option) before `env`, `/usr/bin/env`, `command env`, `bash -lc env`, `env --` and `env 2>&1 | …`
    count too. `env VAR=x cmd`, `env -u VAR cmd`, `export FOO=1`,
    `set -e`, `ps -ef` and `systemctl show <unit> -p ActiveState` still work. `systemctl status`
    is allowed and prints the last few journal lines; use `-n0` when only the state is needed.
- **What still works.** Ordinary `exec`, skill scripts that read their own configuration
  internally (`nori-seo`, `nori-oci-ops`), reads and tree walks in the `walkablePaths` (inbound media,
  `runtime/seo`, skills and plugin skills), `ls` of non-protected directories such as
  `runtime/openclaw` (a plain `ls` of a protected path's parent shows names, not contents),
  `git status` and summary git commands, development checkouts and project
  folders (except files named like a protected name), and every path in the exempt sessions. The
  deletion guard runs first and still applies everywhere. Inside a `walkablePaths` directory a
  wildcard such as `media/*.env` is not refused; the literal name `media/x.env` is.
- **Refusal text.** The model gets `readBlockReason` from `guard.mjs`, which tells it to do the
  requested task with its own tools and not to retry through other paths.
- **Limits.** This reads literal tool arguments. Variables other than `$HOME`, command
  substitution, encodings, scripts that compute a path or print their environment (for example
  `node -e 'console.log(process.env)'`), symlinks created at run time and ACP harness processes
  (acpx has no `before_tool_call` wiring) can evade it. The operating guidance
  forbids that, and it stops the accidental exploration seen on 2026-11-30. It is not OS-level
  isolation: OpenClaw has no native path-level deny for `exec`. A hard boundary needs either a
  native per-channel `tools.deny` of `group:runtime` and `group:fs` (which also removes skill
  scripts and refuses ACP spawns in those channels) or sandboxing those channels as another OS
  user, as the `nori-development` ssh sandbox does. Each is a capability change for the owner to decide.
- **Upgrade check (v2026.11.13).** The guard uses only `event.toolName`, `event.params` and
  `ctx.sessionKey`; the before-tool-call event and these context fields are unchanged in
  v2026.11.13, which adds `ctx.trigger` (metadata, not authorization). That release renames the
  compact Tool Search dispatcher from `tool_call` to `dispatch_action`. The guard unwraps both
  envelopes (`{ id, args }`, with or without the `openclaw:core:` prefix) and checks the inner
  tool, for deletions and reads alike. Slack channel tool policy keys must be channel IDs from
  that release on; name keys need `dangerouslyAllowNameMatching`.

Deploy. First check where the gateway loads the guard: the `rein-host-guard` entry in the private
config's `plugins.load.paths`. Since 2026-12-01 02:21 PST production loads the checkout's
`plugins/rein-host-guard` (before that, the preserved `runtime/host-guard` copy). Still read the
live value before deploying, especially on another host.
- **Loaded from `runtime/host-guard`:** under the updater lock, back up that directory and the
  private config, copy the reviewed `plugins/rein-host-guard` files into it, add `readProtection` to
  the entry, run native `openclaw config validate`, install the config with the original owner and
  mode, and restart the shared gateway once. The copy's old schema rejects `readProtection`, so
  the files must be copied before the config changes. Rollback: restore both backups and restart.
- **Loaded from `plugins/rein-host-guard`:** merge and let the updater deploy as usual; without
  `readProtection` the merged code behaves as before. Then, under the updater lock, back up the
  private config, add `readProtection`, validate, install and restart once. Rollback: remove
  `readProtection` (or restore the config backup) and restart; reverting the merge restores the
  previous code.

Either way, run `~/.nori-hygiene/check-token-burn.sh 15` before and after. Removing `readProtection`
alone always restores the deletion-only guard. This change does not touch how operating guidance
is delivered: the production guard copy has had no prompt hook since 2026-11-30 (checked on
2026-12-01), and the guidance is native Slack `systemPrompt`. Install the updated template with
`configure-trusted-slack-guidance.mjs` as described above; it hot-reloads independently of the guard.

This guard detects common literal destructive commands and patch deletions, including
ancestor targets. It permits edits and ordinary project work. It is intentionally NOT
a shell parser or a security boundary: variable expansion, arbitrary scripts, delegated
ACP processes, sudo and altered code can bypass it. Core edits can also damage the runtime
without deletion. The operating policy forbids bypasses and requires backups and validation.
Unrestricted sudo plus writable core cannot provide a hard non-deletion guarantee.
Package manager installation is allowed with the service user's existing sudo authority.

The 2026-11-06 host change preserved a private rollback copy of the Slack configuration
and controller AGENTS file under `runtime/host-permission-backups/`. Since 2026-12-01 02:21 PST
the gateway loads the guard from the checkout's `plugins/rein-host-guard`; the older
`runtime/host-guard/` copy is no longer loaded. No private
configuration or conversation data belongs in Git. Local regression verification:
`node --test tests/host-guard.test.mjs tests/host-guard-read.test.mjs`.

Discord continues to use its existing tool allowlist and backend community identity checks.
At the initial host-access rollout, Discord used a fixed Qwen model without rein-router.
A subsequent independent configuration change enabled rein-router and rein-magpie/auto;
the PR follow-up verified this and preserves it. Model routing is not the permission boundary.
Do not treat model routing or AGENTS prose alone as filesystem isolation.


### Scheduled jobs

Cron `agentTurn` jobs run in non-exempt sessions (`agent:<agent>:cron:<job id>`), so both read
boundaries and the run budget apply to them. A refusal there has no reader: the model writes a
summary, the run ends `ok`, and no failure alert fires. From December 1 to 6, 2026 that stopped AI
news for a week (see [AI news](../reference/ai-news.md#december-2026-outage-and-delivery-check)).
Two checks now keep it from happening silently:

- **Pre-check before the jobs run.** `scripts/check-cron-access.mjs` is a read-only command job
  (`nori-cron-access-precheck`, 06:45 America/Los_Angeles daily). For every enabled `agentTurn`
  job it replays the tool calls of its last runs (default: 3 runs in 8 days) against the live
  guard configuration and run budget, and it lists credential files in directories walkable for
  both guards. Any call the current rules refuse, a run at or over its current budget, or an
  exposed credential exits 1, and the native failure alert reaches #nori-alerts. Use of 75% of a
  limit is printed as `warn`. Run it by hand after every guard or budget change, and on a
  candidate before installing it:
  `node scripts/check-cron-access.mjs --config <candidate openclaw.json> --days 14 --runs 6`.
- **Alert during a run.** rein-host-guard and rein-router log one `rein_cron_blocked` line per
  refusal or budget stop in a cron session, with the job ID, tool and rule but no arguments. The
  independent Cron monitor (`deploy/nori-cron-monitor.py`, `blockJournal` in
  `/etc/nori-cron-monitor.json`) reads these from the `nori-slack.service` journal every minute
  and posts one "定时任务被规则拦下" notice per job and 30 minutes to #nori-alerts.

When a new scheduled job needs files under `runtime/`, give its JSON state a `globExceptPaths`
entry, make its working directory walkable only if nothing protected lives there, and give it a
session budget (`runBudget.sessions["agent:main:cron:<job id>"]`). The AI news and SEO weekly
jobs have 120 tool calls, 6M prompt tokens and no exec/read streak limit. Then run the pre-check.

## Channel boundaries

**Update 2026-11-29:** since [2026-11-17](../../archive/agent/shared-gateway-acceptance-2026-11-17.md) Slack,
Discord and Lark run in one shared gateway on port 18791, and every admitted Slack channel,
including the development channel, binds to `main`; the two-gateway and `director-control`
description below is the original 2026-11-06 layout. The operating-guidance boundary is the native Slack channel
configuration described above, not a separate process.

Slack and Discord use separate gateway processes and private configurations (ports 18791
and 18793). Each disables the other channel. The Slack development channel binds to
director-control; other admitted Slack traffic binds to main. The older sandboxed
nori-development agent is unchanged.

Slack DMs remain disabled; channels use allowlist admission and require mentions. Some
channels have sender lists, others do not; the development channel includes a wildcard.
Thus admitted Slack traffic is trusted, not exclusively backend-verified Directors.
Disabling rein-acp also removes its per-call Director authorization. Governance tools
retain their separate backend checks.

Discord DMs and native commands remain disabled. One guild and two channels are allowed;
one channel requires mentions, the other does not. Its tool allowlist includes web search,
web fetch, messaging, four resource/event read tools, three identity-binding tools,
rein_status and rein_member_status. Shell, filesystem, session delegation and governance
tools are excluded. Catalog calls verify Community Member linkage every time.
Both gateways share the host and workspace path; this is not OS-level isolation.

## Rollout, evidence and rollback

The operator-authorized production change was installed on 2026-11-06 (America/Los_Angeles)
BEFORE this PR. This PR records that existing deployment, not a future first rollout.
Only Slack was restarted; both gateway health probes subsequently passed.
The active application checkout and OpenClaw upstream source remained unchanged.

A non-delivering embedded director-control agent turn executed printf NORI_HOST_OK,
sudo -n true, wrote a temporary marker and read it back. Passwordless sudo already existed;
no sudoers grants were added. No software was installed for testing and no Slack message
was sent. Real Slack end-to-end acceptance remains pending.

The custom guard is first-party repository code, not a community plugin. Production protects
the listed system directories, deployed vendor/openclaw, the ENTIRE plugins directory and
the guard directory. This is not a complete system-file inventory. Complex commands may
also be falsely blocked. The 14 focused tests cover common literal cases, not arbitrary-code
resistance or delegated ACP processes.

The guard now deploys with the checkout, so a merge followed by the updater's restart updates it. If a
host is ever pointed back at a `runtime/host-guard` copy, merging source does NOT refresh that copy:
back it up, copy reviewed plugin files, validate config, restart Slack and recheck health. Do not copy runtime probe logs into source.

Guidance rollback: under the updater lock, restore the backed-up `channels.slack.channels`
prompts and the previous runtime guard copy (which contains the old prompt hook) together with
its `hooks` grants, validate, and restart the shared gateway.

Rollback: acquire the deployment lock, ensure no update transaction is active, restore the
matching private Slack config AND controller AGENTS backup, validate, and restart Slack.
The old rein-acp plugin and restricted controller surface must be restored together.
Keep the unreferenced guard files; Discord needs no rollback. See the auto-update guide.

Loader verification: npm run toolchain:pnpm -- exec node scripts/verify-host-guard.mjs (isolated temporary configuration; no live accounts; asserts the only registered hook is `before_tool_call`).
Guidance helper tests: `node --test tests/trusted-slack-guidance.test.mjs`.
