# Production Discord routing defaults

The production Discord gateway must enable `rein-router` and use
`rein-magpie/auto` as its default model, just as the configured Slack deployment does.
Model routing does not grant tools, organization roles, or access to another channel's data.

On 2026-11-06 (America/Los_Angeles), the operator requested that production routing be
enabled by default. The previous Discord profile loaded only `rein-operations` and
used a direct Bailian model. The production launcher now applies the configured router
at every startup; a missing/disabled source router causes a visible startup error rather
than silently returning to direct inference. Fresh, unconfigured local bootstrap still
has no provider credentials or verified routes: it cannot provide production routing
until those prerequisites are supplied.

## Configuration and startup

`scripts/production-discord-router.mjs` exports the pure
`withProductionDiscordRouter(source, target, root)` merge. The source is the existing
console-managed `runtime/openclaw/openclaw.json`; the target is
`runtime/discord-catalog-prod/openclaw.json`.

The merge copies the configured router, Magpie provider, TypeSafe entry and decision model.
It sets the default to `rein-magpie/auto`, uses the declared fallback list, restricts the
router's channel list to Discord, and clears Slack admin senders and development channels.
It preserves Discord tool/channel policies, credentials, workspace and other plugins.
Existing explicit agent/session model overrides are not erased. Dynamic routing applies
to the default/auto path; it does not remove native manual model selection.

The private production launcher installs the helper as
`runtime/discord-catalog-prod/router-profile.mjs`, merges the source before starting the
gateway, and atomically writes the target only if it changed. It loads credentials through
the existing `loadMagpieGatewayEnvironment` helper with the Discord config path set.
This reuses the private Magpie key and saved Jev key without copying secret values into
repository files. The existing caller and Discord secret-provider settings remain intact.

The Magpie process remains owned by the router console; Discord does not start another
copy. Route catalog/settings changes made through the console are copied to Discord on
its next gateway startup. This is startup synchronization, not continuous mirroring.

## Installation, persistence and rollback

Install this helper and the launcher changes together. Application PR deployment does not
overwrite private `runtime/` files. The deployed launcher/helper/config survive normal
updates, but future helper source changes must explicitly update the installed private
copy. This record does not claim that merely adding the source file changes a fresh host.

The operator-authorized live installation backed up `run.mjs` and `openclaw.json`
under `runtime/discord-router-backups/<UTC timestamp>/`, holding the updater lock.
Only `nori-discord` was stopped/restarted. To roll back, stop that service, restore both
files from the same backup with their original ownership, and restart. Restoring only the
JSON is insufficient because the new launcher reapplies routing at startup.

No message delivery or real-user conversation is part of the health check. Verify config
validation, plugin loading, gateway health and model execution separately. Synthetic
merge regression tests run with:
`node --test tests/production-discord-router.test.mjs`.

## Unchanged access controls

Discord retains its existing guild/channel allowlist, disabled DMs, limited tool surface
and per-call backend Community Member checks. Router admin/development arrays are empty;
Slack identities and coding privileges are not imported. No workspace, history, memory,
channel setting or member record is deleted or reassigned.
