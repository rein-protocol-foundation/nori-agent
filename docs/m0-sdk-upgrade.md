# M0 SDK upgrade evaluation

Status: **candidate investigation; no production upgrade or M0 acceptance**.
Requirement: PRD v0.5.1 M0; work packages [memory #55](https://github.com/rein-protocol-foundation/nori-agent/issues/55),
[deadline #54](https://github.com/rein-protocol-foundation/nori-agent/issues/54) and
[compatibility #56](https://github.com/rein-protocol-foundation/nori-agent/issues/56).

## Reviewed inputs

| Input | Revision / requirement |
| --- | --- |
| Current delivered Nori | `412f88c9699b88c965ea9c852bec238bc594ca77`, PR #51 |
| Current OpenClaw | `4a11f89e840b2bb3eedcad2820ab25b8520905b6`, version `2026.9.5` |
| Candidate official OpenClaw | `9fb5cdc3039aa23bb4a8bba828ad0820d6bbab5e`, version `2026.11.1` |
| Candidate toolchain | Node `>=24.16.0 <25` or `>=26.1.0`; pnpm `12.15.0` |
| Source work | Local branch `tempest/m0-upstream-audience` |
| Independent OCI validation | `/home/ubuntu/nori-m0-sdk-20261101` |

The candidate is frozen to an inspected official commit rather than moving main. Installation and
build outputs belong to the isolated candidate checkout, never the live dependency tree. Upstream
tracked files stay read-only. Review the new pin and all Rein compatibility checks before recording
an accepted dependency change or deploying it.

## Source findings to verify in the actual runtime

- `MemoryPluginCapability.providerRuntime` now receives a host-issued caller-bound lease and
  `MemoryAudience`. It distinguishes owner-private and conversation audiences and carries generation,
  revocation and delegated-lineage checks. This is the first option to evaluate before proposing
  another upstream API.
- `providerFlushPlanResolver` supports provider-owned persistence tools, with the original audience
  delegated to the native detached flush. It can preserve automatic capture without making the public
  workspace a writable personal-memory store.
- The native memory-core still selects a legacy runtime and daily file flush. Merely updating the pin
  does not transform it into an owner-aware store. Its shared workspace memory cannot be treated as
  per-member data.
- The bundled Knowledge provider supports conversation-partitioned capture/flush but changes the
  memory tools and storage/UI. Review ordinary-member continuity across reset, owner-DM behavior,
  primary-agent capabilities and migration before choosing it. A native memory-provider change is
  not transparent just because the SDK is native.
- The inspected memory-lancedb provider only admits owner-private reads; it does not supply general
  Community-member private memory by itself.
- `before_agent_run` still returns pass/block, and `agent_turn_prepare` contributes prompt context
  only. Neither inspected hook accepts a tightened deadline. Provider stream context still does not
  establish an auxiliary call's initiating user/channel/admission lease. Check other supported seams
  in the built runtime rather than weakening the existing scoped policy.

## Validation gates

1. Candidate dependency install/build using its own pinned package manager and isolated HOME/state.
2. Existing Rein tools, loader, native Slack/Discord, filesystem/skills, Magpie routing/admission and
   console compatibility. Repair Nori integration through public SDK exports only.
3. Actual native memory audience/capture/recall tests with two synthetic admitted users, public room,
   distinct DM sessions, restart/reset, stale grants and filesystem-bypass attempts. Visible model
   refusals alone are insufficient.
4. Demonstrate a real host-enforced run deadline and original-budget/model preference propagation
   through auxiliary calls; unsupported seams remain explicit blockers.
5. Preserved-state migration and two real test-account acceptance before shared-Gateway activation.

### Initial Oracle results (November 8, 2026)

The independent candidate installed with pnpm 12.15.0 and completed its upstream build in 6m29s.
The upstream UI build printed budget exceedances (document, JavaScript and CSS); the build still
exited successfully. These are candidate baseline observations, not changes made to upstream.

The unchanged Rein workspace installed with its own pnpm 12.4.2. Its full Node suite passed
1,281 tests, with two existing conditional skips and zero failures. The actual candidate loader
passed the simulator, backend and scoped-agent-profile inspection scenarios without plugin errors.
These checks do not yet prove channel, state-migration, memory or routing compatibility.

The loader's TypeScript runner attempted to stage the candidate's pinned Bun fork and then used
Node when staging was unavailable. Node 24.16.0 remains engine-compatible, but the candidate warns
that its recommended security patch is 24.22.1+ (or 26.12.1+). Record the final chosen toolchain and
rerun affected gates before accepting the upgrade; do not mistake fallback execution for Bun proof.

The actual Gateway/Knowledge probe then passed two synthetic member DMs, public-room history and
memory sharing, cross-agent exclusion, process restart and an observed native `/new` reset. DM A's
private canary did not enter DM B, the public model context or main. Its memory remained available
after restart and reset. The reset preserved the session UUID, so the initial assumption that every
reset creates a new Knowledge partition was incorrect. The probe now checks the actual native reset
hook rather than inferring reset from a UUID change. Automatic flush and live accounts remain untested.

Native filesystem/shared-skill checks passed after replacing the fixture's retired default marker
with explicit agent ownership. The native Slack regression passed after decoding the newer named
tool-result envelope. Magpie's actual scoped routing probe still fails before inference with
`rein_router_gateway_credential_mismatch`; its route ceiling was not relaxed to hide the failure.
This is an unresolved integration defect, not an acceptable upgrade outcome.

The credential failure was traced to comparing native stream-option SecretRef sentinels against
plaintext configured keys. The candidate fix makes the existing credential owner explicit:
`rein-router` uses only its validated configured global/singleton key and replaces all accepted
authentication headers. Caller `apiKey` hints are neither resolved nor forwarded, and cannot supply
a missing key or select an eligible route. Runtime config binding, trusted ingress admission, exact
endpoint/model checks, singleton catalog verification and budget/fallback enforcement remain in place.
The fix must pass actual Magpie requests plus forged-hint/header and missing-configured-key tests
before acceptance. Sentinel protection is not disabled and no private SDK resolver is imported.

## Subsequent milestones

M1 [#60](https://github.com/rein-protocol-foundation/nori-agent/issues/60) covers native task intake,
delegation and status. M2 [#58](https://github.com/rein-protocol-foundation/nori-agent/issues/58) covers
continuation, recovery, cancellation and retained results. M3
[#59](https://github.com/rein-protocol-foundation/nori-agent/issues/59) covers one exact-action-approved
Lobster test-send workflow. Their implementation may proceed independently where feasible, while
acceptance follows the PRD's M0 prerequisite. None is complete merely because its issue or design exists.

## Runtime disposition

Purpose: validate the newer official contracts needed to finish M0 while preserving native behavior.
Expected impact during investigation: isolated test processes and dependency/build storage only.
No local production profile or OCI service configuration is switched, and no credentials, histories,
personal memory or live bot consumers are copied into the candidate. Production remains at its
reviewed pin. A failed candidate can be retained for diagnosis without rolling back live services.
