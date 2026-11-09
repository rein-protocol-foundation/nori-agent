# Trusted Slack host access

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
core plugins and the guard itself). Enable entry hooks `allowConversationAccess`
and `allowPromptInjection` for the Slack-only operating guidance. The plugin registers
a before-tool-call accident guard and a Slack-only system-context policy.

This guard detects common literal destructive commands and patch deletions, including
ancestor targets. It permits edits and ordinary project work. It is intentionally NOT
a shell parser or a security boundary: variable expansion, arbitrary scripts, delegated
ACP processes, sudo and altered code can bypass it. Core edits can also damage the runtime
without deletion. The operating policy forbids bypasses and requires backups and validation.
Unrestricted sudo plus writable core cannot provide a hard non-deletion guarantee.
Package manager installation is allowed with the service user's existing sudo authority.

The 2026-11-06 host change preserved a private rollback copy of the Slack configuration
and controller AGENTS file under `runtime/host-permission-backups/`. The guard is deployed
under `runtime/host-guard/`, preserved across normal application updates. No private
configuration or conversation data belongs in Git. Local regression verification:
`node --test tests/host-guard.test.mjs`.

Discord continues to use its existing tool allowlist, community identity and router policy.
Do not treat model routing or AGENTS prose alone as filesystem isolation.
