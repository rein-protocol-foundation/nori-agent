# Withdrawn Discord isolation adapter

**The `rein-discord` channel replacement was withdrawn on 2026-11-04 and deleted from the repository
on 2026-11-30 (#262).** The privacy audit still rejects any profile that requests it.
The previous installation guide and example configuration have been removed. See the
[withdrawal, dependency review and replacement design](../requirements/discord-isolation-redesign.md)
([中文](../requirements/discord-isolation-redesign-zh.md)).

Production was rolled back to the reviewed native Discord profile on 2026-11-04
(America/Los_Angeles). Ask Nori's no-mention setting and the original workspace, tools and memory
settings were restored. PR #36 remains deployed. Old and isolated session/notes stores were retained,
not merged or deleted. Native guild sessions remain channel-shared; rollback is not an isolation fix.

## Retained regression material

PR #6 implemented sender/conversation/audience hashes, scoped SQLite notes and reset/forget controls.
PR #7 extracted shared primitives used by Slack. Those boundaries and synthetic router fixtures
remain testable, but their production transport-replacement design did not preserve native Discord
capabilities or the intended memory experience. Matching the `discord` channel ID was insufficient.

The withdrawn entry, its legacy registration fixture and the `verify:discord-isolation` probe were
deleted in #262. The shared primitives moved to `packages/isolation-core`; their regression tests run
in `tests/isolation-core.test.mjs`. Router model-selection tests now use native Discord hook contexts
and the host's native route resolver instead of the legacy entry.

The old profile used one mention switch, a restricted public workspace and explicit owner-scoped
named notes. It disabled native recall/automatic memory flush and excluded channel history, quoted
bodies and media. Those restrictions are historical implementation choices, not replacement requirements.
The new design must preserve useful native behavior and automatic personal memory while enforcing
ownership and provenance throughout the history and memory pipelines.
