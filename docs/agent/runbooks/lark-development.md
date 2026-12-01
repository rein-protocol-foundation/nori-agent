# Internal Lark development

The shared gateway can opt up to four existing internal Lark chats into repository development. It keeps
its Main agent binding and sender/topic sessions. An approved sender must explicitly @mention
Nori in every group message, including replies in a topic. Main can delegate one-shot work to
the existing `nori-development` sandbox and report the outcome in the originating conversation.
The Router can consider eligible development models for complex coding when Jev is enabled.
The candidate adds delegation guidance to the approved account's native group prompt and
preserves existing guidance there. Community and other internal groups retain their existing
admission and effective tool policies.

## Tool caps

Every admitted group keeps its own exact native cap in `channels.feishu.groups[<chat ID>].tools.allow`.
On the live gateway the internal groups also allow the Lark workspace tools (`feishu_*`,
`nori_lark_*`) and the community groups allow only the two status tools. The candidate appends the
development tools to the development group's existing list and changes no other group's list:

- parent tools: `sessions_spawn`, `sessions_yield`, `tool_describe`;
- worker tools: `read`, `write`, `edit`, `apply_patch`, `exec`, `process`, `web_search`, `web_fetch`.

The worker tools are on the parent's list only because a native child inherits its parent group's
cap. While the opt-in is set, the Router's tool hook gates exactly these additions in every Lark
session: Main may use the parent tools only from an authorized, mentioned turn in the development
group, `sessions_spawn` must start one `nori-development` run in the sandbox, and Main can never use
the worker tools. Every other tool, including the Lark workspace tools, stays under its group's
native cap. In every Lark session, community groups included, a compact Tool Search call
(`dispatch_action`, or its `tool_call` alias) must carry exactly `{ id, args }`, or `{ id }` for a
call with no arguments. This is an intended change: the native dispatcher also accepts `toolId`,
`name`, `input`, dotted `args.*` keys and flattened arguments, and the model gets a clear reason to
retry.

An older installation with a single wildcard cap (`groups["*"].tools`) is first projected onto
each admitted group with the same status-only cap. The candidate refuses a layout it cannot preserve
exactly: a wildcard cap next to per-group caps, a missing group entry, `alsoAllow`, `deny`, tool
groups or globs, or a group that already grants a development tool.

The worker is a leaf. The candidate sets `agents.entries.nori-development.subagents` to
`allowAgents: []` and `requireAgentId: true`, and refuses a list that names an agent. The empty list
refuses every explicit target; `requireAgentId` refuses the implicit self-spawn, which OpenClaw
otherwise approves before it reads `allowAgents`. OpenClaw's spawn depth limit is global
(`agents.defaults.subagents.maxSpawnDepth`) and would also limit Slack Main, so the Router also
refuses `sessions_spawn` from a worker that a Lark turn started.

The worker inherits the development group's whole cap, which also lists that group's own tools,
such as the Lark workspace tools. For a worker that a Lark turn started, the Router allows only the
status tools, the eight worker tools and `sessions_yield`.

## Disabling

The Router's hook is the only layer that keeps Main from the worker tools on the development
group's native cap; OpenClaw has no per-agent group tool deny. Do not disable, unload or remove
`rein-router`, or unset `larkDevelopmentGroup`, while the projected caps remain. To turn the opt-in
off, restore the previous private config as a unit. The Router does not load when
`larkDevelopmentGroup` is set and the caps or worker settings drift, which leaves the same
exposure: if `rein-router` fails to load while the opt-in config is installed, restore the
previous config before the next Lark turn. A partly disabled config, with `larkDevelopmentGroup`
unset but the development tools still on the group's cap, cannot be re-enabled: the candidate
refuses it with `development_tools_already_granted`. Restore the previous config first.

## Prepare a candidate

Use the installed dual-account Lark profile with its existing approved group and sender
allowlists. The native Main route must use `rein-magpie/auto`, with no native fallbacks other
than the Router's own `rein-magpie/*` ladder, and allow the `nori-development` subagent. The worker needs an existing per-session sandbox, sandbox
execution, and disabled elevated execution. Install the requested shared workspace skill,
such as `rein-people`, where OpenClaw discovers it for this worker. The worker also needs the
repository checkout or approved access to it and any separately authorized GitHub credentials.
Check that the worker can access the project before activating the candidate. Verify native skill
discovery from the installed private runtime. For the People skill, run
`openclaw skills info rein-people --agent nori-development`.

Generate a separate file from the current private gateway JSON. Use the native Lark chat ID from
the internal account's allowlist, or a comma-separated list of every development group. This
command creates a new file with mode `0600` and refuses to overwrite an existing file.

```sh
node scripts/configure-lark-routing.mjs "$LARK_DEVELOPMENT_CHAT_IDS" \
  "$CURRENT_OPENCLAW_CONFIG" "$PRIVATE_CANDIDATE_CONFIG"
```

One group is stored in the Router's `larkDevelopmentGroup`; two to four are stored in
`larkDevelopmentGroups`. The two fields are never set together. To add a group to an existing
opt-in, pass the complete list, existing groups first: the candidate adds the development tools
to the new group only and leaves the opted-in groups as they are. Removing a group is not a
candidate; restore the config from before that group was added. Code from before the list field
(#366) refuses `larkDevelopmentGroups`, so `rein-router` would not load while the groups keep the
development tools: before rolling the code back below #366, restore the config from before the
second group was added. A one-group config keeps the singular field and is safe to roll back.
Each development group's runs
are bound to their own sender and topic session, so one group's mention never authorizes tools in
another.

Review the candidate and validate it with the pinned OpenClaw CLI using the usual private
runtime environment. Install it only during an authorized rollout. Keep the previous private
config for rollback. Restore it as a unit to remove the exact group tool policies and the Router
opt-in together. If a Lark group is added later, update the account allowlist and add its
exact group tool cap in the same config change. Router Console refresh preserves the host opt-in,
including with Router fallback routes.

Successful deployment still needs real-user acceptance. From the approved group, @mention Nori
with an authorized repository request and check that the sandbox worker is actually accepted,
runs the requested checks, and returns the result. An unmentioned thread reply must be silent.
