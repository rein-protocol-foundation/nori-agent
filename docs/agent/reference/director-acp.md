# Trusted Slack ACP coding slice

**Production status (2026-11-06):** the operator has replaced this restricted controller
policy in the production Slack profile with [trusted host access](../../human/trusted-slack-host-access.md).
The rein-acp policy plugin is disabled there; acpx remains configured. The instructions below
describe the opt-in restricted slice and its pilot configuration, not current production
Slack authorization. Re-enabling it requires restoring its matching controller tool policy.

Requirement **R-ACP-01 / AC-ACP-01**, updated by SA-OPS-01/#66: current members of the configured trusted private Slack channel can delegate ordinary coding work without a Foundation Director or Contributor role. The `rein-acp` compatibility package and `director-control` example agent name remain unchanged. True business-role requirements in `rein-operations` are unaffected.

The opt-in plugin uses current private Slack workspace/channel membership. Each human turn and spawn/list/wait/cancel call rechecks membership and its host requester; missing identity, membership revocation, timeout and Slack errors deny new control. It does not use a Foundation identity relay.

## Flow

1. A current channel member sends a task in the configured private Slack conversation.
2. Nori verifies the current host requester and private Slack workspace/channel membership.
3. The dedicated controller invokes native `sessions_spawn` with the configured harness and working directory, `runtime: "acp"`, `mode: "run"`, `thread: false`, and `streamTo: "parent"`.
4. The requester receives the accepted task identifier. Native OpenClaw ACP progress is relayed to the parent; Nori reports progress in the originating conversation/thread.
5. A status request uses native `subagents` with `action: "list"`; waiting and cancellation use `wait` and `cancel`. Native task ownership restricts these actions to the controller's session tree.
6. Native task completion returns the result to the parent. Nori reports success, failure, timeout or cancellation, plus changes and validation. Runtime completion turns are report-only and cannot spawn another task from child output.

**Refusal before storage (OpenClaw 2026.11.13, #330).** A non-member's message in the Director's channel is refused at `reply_dispatch` (priority -999, after Slack participation), before 11.13 stores it, so its text never reaches a later model request. `before_agent_run` still refuses as the backstop. The controller prompt and tool-time refusals carry the rule "A refused request must not be retried or investigated; after an authorization refusal, end the turn." Unlike task-loop's `rein_task`, Director tool calls do not check a delivery target: on 11.13 the `before_tool_call` context has no `deliveryContext`, so control still relies on the session key plus admission (#330 Q4) until upstream adds a delivery route to that context ([openclaw/openclaw#210147](https://github.com/openclaw/openclaw/issues/210147)). The dispatch refusal uses the same confirmed-membership cache as the task loop: within 30 seconds of revocation, at most one message enters history, and that turn does not run. `before_agent_run` and tool calls stay uncached. A narrow race remains: a cache hit while no operation is active, followed by another sender's run being admitted first and the message steered into it. `dispatchMembershipCache: false` switches the cache off. The #330 stop cutoff is task-loop only. See [slack-task-loop.md](slack-task-loop.md#authority-and-audience) for the hook order.

Queued/accepted does not mean running or completed. Only actual task/runtime evidence establishes status. A restarted gateway uses OpenClaw's persisted task and completion-delivery state; this plugin retains only in-flight human tool authorization, which must be re-established by a new user request after restart. Revocation blocks subsequent control calls; it does not retroactively undo already admitted external work.

## Configuration and execution boundary

Use a dedicated pilot Gateway profile with its own private Slack channel. ACP runs in an external host harness: the OpenClaw sandbox does not wrap it, and sandboxed parents cannot spawn ACP. Keep the existing `nori-development` agent sandboxed. Create a separate `director-control` agent with sandbox explicitly off, elevated tools disabled, and the explicit ACP capability surface shown below. OpenClaw requires coding capabilities in the inherited tool surface before it admits an external harness; the plugin blocks every local file/shell tool call by this controller and permits only delegation and task control. Configure the external harness with its own workspace/OS permissions; `cwd` chooses a directory, not a filesystem security boundary.

Example fragment (synthetic identifiers and paths; merge into a configured pilot profile):

```json
{
  "agents": {
    "entries": {
      "director-control": {
        "sandbox": { "mode": "off" },
        "tools": {
          "elevated": { "enabled": false },
          "allow": ["sessions_spawn", "subagents", "apply_patch", "edit", "exec", "process", "read", "write"]
        }
      },
      "codex": { "workspace": "/srv/rein-acp/pilot" }
    },
    "defaults": { "subagents": { "runTimeoutSeconds": 300 } }
  },
  "acp": {
    "enabled": true,
    "backend": "acpx",
    "allowedAgents": ["codex"]
  },
  "commands": { "allowFrom": { "slack": [] } },
  "tools": { "sessions": { "visibility": "tree" } },
  "bindings": [{
    "agentId": "director-control",
    "match": { "channel": "slack", "accountId": "default", "peer": { "kind": "channel", "id": "CFIXTURE1" } }
  }],
  "plugins": {
    "allow": ["rein-acp", "acpx", "slack"],
    "load": { "paths": ["/path/to/rein-agent/plugins/rein-acp"] },
    "entries": {
      "acpx": { "enabled": true },
      "rein-acp": {
        "enabled": true,
        "hooks": { "allowConversationAccess": true },
        "config": {
          "enabled": true,
          "channel": {
            "accountId": "default",
            "workspaceId": "TFIXTURE1",
            "channelId": "CFIXTURE1",
            "agentId": "director-control",
            "botTokenEnvVar": "SLACK_BOT_TOKEN"
          },
          "harnessAgentId": "codex",
          "cwd": "/srv/rein-acp/pilot"
        }
      }
    }
  }
}
```

Also configure the ordinary parent model/provider, native Slack admission and progress presentation as in [setup](setup.md). Foundation configuration is not required for ordinary ACP. The local plugin reuses the sibling `rein-router` membership helper; load from this repository checkout. It is not a standalone published package.

This small slice deliberately has no direct ACP channel bindings or Slack `/acp` command entry: those bypass the model/tool authorization path. Startup rejects ACP bindings or enabled Slack command admission. `commands.allowFrom.slack: []` disables Slack commands throughout this pilot profile, so do not merge that setting into an existing shared deployment without accounting for its command users. Native `sessions_spawn` ACP calls outside the configured controller are blocked while this plugin is enabled. Gateway operators retain their normal administrative authority.

The installed ACP backend must be healthy and the chosen external harness authenticated. Persistent/thread-bound ACP sessions, resume IDs, caller-selected harness/model/cwd, additional tools and recursive delegation are outside this slice. Configure native concurrency and run-time limits for the pilot. Ordinary Slack development and Router premium-model policy are unchanged; the ACP harness has its own model/auth configuration.

## Verification and acceptance

```sh
node --test tests/director-acp.test.mjs tests/router-development.test.mjs tests/router-foundation-admin.test.mjs
node scripts/verify-director-acp.mjs
node scripts/check.mjs
```

Use the repository's supported Node/toolchain. The native verification script starts an isolated loopback Gateway, loads the real plugin, supplies synthetic Slack membership responses, exercises native Slack ingress and ACP task admission, then checks task status, progress and parent completion. Slack transport, model responses and the ACP harness are fixtures; this is not live provider or live Slack acceptance.

Current local verification is recorded in [SA-OPS-01/#66 evidence](sa-ops-native-authority.md). The real pinned native ingress and ACP task runtime admit a trusted member without a Foundation role, reject a non-member, and report running status, progress and final result to the original Slack thread. Transport, inference and harness execution are synthetic. The earlier 2026-11-04 Director-only result is historical and does not define the current role policy.

Live pilot acceptance remains a separate operator action: verify the deployed revision/backend, send a tiny task from an approved current member, inspect running/final delivery, then verify membership-revocation denial. No real account setup, Slack message, deployment, paid harness request or production member-data change is performed by these local checks.

中文摘要：指定 Slack 私有频道的当前成员可委派普通 ACP 工作，无需 Foundation Contributor/Director 角色。保留固定 harness/cwd、单次任务、状态/等待/取消与原线程进度和结果；业务工具自己的角色检查不变。测试使用真实 native ACP 流程及本地合成后端，不代表真实 Slack 或生产验收。

## Development Codex credentials

With the native task loop enabled, operators can configure `developmentCodex` for one existing private development channel. Its `channelId` must be one of the configured additional channels. Set `names` to the managed development variables, `sourceFile` to an owner-only dotenv file, `bindingDir` to `/etc/nori-codex-development/bindings` and `cwd` to `/var/lib/nori-codex-development/workspace`. A current member can then ask Nori to give Codex a named credential. The `rein_task` action `bind_credential` takes only `credential`, returns its name and binding status, and refreshes the value for new launches. Existing running processes retain their original environments.

Configure a separate `codex-development` acpx adapter with command `/usr/bin/sudo` and arguments `["-n","-H","-u","nori-codex-development","--","/usr/local/bin/nori-launch-development-codex"]`. Install the repository launcher root-owned. Its dedicated Unix account needs a private Codex home, workspace, provider configuration and provider credential. The Gateway owns the setgid bindings directory with mode 2750 and the worker's private group. The worker reads bound values with mode 0640. The normal shared ACP adapter and other Slack routes retain their existing execution identities. The launcher reads only those bindings and the provider key.

#### Development agents run with full access

By owner decision of December 12, 2026, development agents in #nori-development run with full access and root. The boundary is the gated entry: a verified developer in the private channel. The Codex sandbox and the worker account are not the boundary. The `nori-codex-development` worker has no sandbox. It has passwordless sudo through `/etc/sudoers.d/nori-codex-development` (`ALL=(ALL) NOPASSWD: ALL`), so it can use Docker, set up test environments and do similar root work. Docker goes through sudo; the worker gets no docker group. Nothing in the launcher, codex-acp or the gateway unit sets `no_new_privs`, so setuid sudo works from inside Codex: the gateway runs with `NoNewPrivs: 0`, and `nori-slack` has `NoNewPrivileges=no` and `RestrictSUIDSGID=no`. With root the worker can read every host credential, including the gateway's. The credential-binding and read-protection rules that keep secrets out of main's Slack context still apply to main; they do not limit this worker.

- **Per session.** codex-acp starts each session in its `agent` mode whatever `config.toml` says: a workspace-write sandbox with network off and on-request approvals. The launcher therefore sets `INITIAL_AGENT_MODE=agent-full-access`. codex-acp then sends `danger-full-access` and approvals `never` for every session.
- **In config.** `codex-home/config.toml` sets `sandbox_mode = "danger-full-access"` and `approval_policy = "never"`, with no `[sandbox_workspace_write]` table.
- **HOME.** `HOME` is `/var/lib/nori-codex-development/home`, owned by the worker with mode 0700. The launcher fails closed without it. Checkouts go to `$HOME/dev-checkouts`, and gh, git and npm keep their state there.
- **GitHub.** The worker shares the gateway user's existing gh login. The apply script copies `/home/ubuntu/.config/gh` into `$HOME/.config/gh`, owned by the worker (directory 0700, files 0600), and sets `git_protocol https`, because the worker has no SSH key. It then runs `gh auth setup-git` as the worker, so plain `git clone` and `git push` over HTTPS authenticate through gh. The launcher passes no GitHub token. After the gateway's gh login changes, `deploy/acp/apply-development-codex-full-access --sync-gh` copies it again and verifies it, without printing the token.
- **Claude Code.** No development Claude Code adapter exists. The `claude` adapter is the bwrap-sandboxed pilot harness and is not used by #nori-development. A future development Claude adapter must run in `bypassPermissions` mode. claude-agent-acp reads the mode from `permissions.defaultMode` in its user settings; it takes no `--permission-mode` flag.

`deploy/acp/apply-development-codex-full-access` applies the host side. Without arguments it is a dry run. With `--apply` it does the following:

1. refuses while a development Codex or a human Slack run is active;
2. backs up `config.toml` and the launcher, and writes a rollback script;
3. creates the HOME, rewrites `config.toml` and installs the launcher;
4. copies the gateway's gh login into the worker HOME (HTTPS, `gh auth setup-git`);
5. installs the sudoers drop-in after `visudo -cf`, then checks the whole configuration with `visudo -c`;
6. verifies as the worker: launcher environment, writable HOME, DNS, `sudo -n id -u`, `gh auth status`, `gh api user` and `git ls-remote` over HTTPS.

The general `codex` ACP adapter (`nori-acp-pilot`) keeps its sandbox.

Verify with a synthetic value first, including a refresh and a denied read from the shared worker. For live acceptance require a fresh delegated Codex run, an authenticated provider read, the requested operation and a readback. To withdraw a binding, remove its name from configuration and its matching binding file. Terminate affected sessions and revoke the provider credential if immediate withdrawal is necessary.
