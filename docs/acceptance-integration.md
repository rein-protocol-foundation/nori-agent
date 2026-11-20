# Acceptance integration

Nori uses the complete upstream [LobeHub Acceptance skill](https://github.com/lobehub/acceptance/tree/5e9115da117f54fafadd56083e83394ba2dc4a76/skills/acceptance)
through a project entry point that explicitly renders private local reports. It
does so even if an operator has signed into LobeHub elsewhere. This optional
integration adds no channel registration, model, browser driver, production
authority or replacement testing framework.

The upstream bundle is unmodified under `workspace/skills/acceptance/upstream/`,
including all references, surfaces, helper scripts and its Apache-2.0 license.
The Nori skill entry point and `.agents/acceptance/` project adapter describe how
to use it here. Source pin: `5e9115da117f54fafadd56083e83394ba2dc4a76`, skill
`0.10.2`. The separately versioned CLI is [`@lobehub/cli` 0.0.120](https://registry.npmjs.org/@lobehub/cli/0.0.120).
`config/acceptance.lock.json` records source-file SHA-256 digests and CLI package
integrity; `acceptance-package-lock.json` pins its full npm dependency tree.

Use the supported repository Node toolchain from `README.md`. The CLI itself
requires Node >=22.15; Nori has a stricter runtime requirement. First install and
verify the optional pinned CLI explicitly:

```sh
npm run toolchain:pnpm -- exec node scripts/acceptance-dependency.mjs
npm run toolchain:pnpm -- exec node scripts/acceptance-dependency.mjs --check
npm run toolchain:pnpm -- exec node scripts/acceptance.mjs schema --example
npm run toolchain:pnpm -- exec node scripts/acceptance.mjs init my-delivery
```

The bootstrap installs under ignored `.toolchain/acceptance-cli/0.0.120/` with
`npm ci --ignore-scripts` and the committed integrity lock, then verifies the
complete CLI package against reviewed digests. It does not install globally,
log in, start a browser or upgrade automatically. Re-running setup verifies the
existing installation; a digest mismatch stops it. Review a new source/version,
refresh the pins together and rerun checks before upgrading. Do not overwrite a
prepared release to recover from an integrity mismatch.

`init` returns a unique `roundDir` under `runtime/acceptance/nori/`. Write the
agreed plan in `result.json` before new execution; capture actual results into
its `assets/`, then complete `cases[]`, `summary`, `proposal.md` and any narrative
`report.md`. Consult the installed CLI schema and pinned report reference. A
CLI result can use text; a user-visible web change needs the actual consuming UI
and inspected media. Tests/builds/lint belong in narrative, never acceptance checks.

```sh
node scripts/acceptance.mjs validate <roundDir>
node scripts/acceptance.mjs render <roundDir> --requirement "The observable delivery goal"
node scripts/acceptance.mjs view <acceptanceDir>
node scripts/acceptance.mjs feedback <acceptanceDir>
```

Replace placeholders with the actual paths returned by initialization/rendering.
The entry point calls the pinned CLI directly using the current Node executable.
The verified CLI help describes `run render` as offline, with no login or upload;
`run validate` and `run schema` are offline too. View and feedback receive existing
absolute local directory paths, so they select the CLI's local reader. The wrapper
exposes these commands only; `publish`, `ingest`, `login`, remote IDs, upload/remote
target flags and automatic opening are rejected before native CLI invocation.
Ambient tokens, organization secrets, `NODE_OPTIONS` and CLI configuration are
not passed to the child; it uses its own `LOBEHUB_CLI_HOME` under private runtime.

Rendering performs upstream offline validation first and checks the returned
mode, complete coverage, missing/failed evidence, dropped programmatic checks and
unexecuted checks. Failed or partial output is not a completed acceptance. Render
failures that still create a report retain the CLI's actual local link and
coverage JSON with a nonzero exit, so the incomplete result remains reviewable.
Schema/evidence validation failures stop before rendering and retain the draft.
Offline validation cannot inspect media, validate account language/remote plan membership,
or independently judge a product outcome; the execution owner must retain those
boundaries. The generated local HTML includes evidence: its path is not a public
share link, and access must stay private.

For review, open the actual `reportUrl` from render output. **Save reviews** exports
decisions from the page. Copy only that intended download into its private
acceptance directory and import it explicitly:

```sh
node scripts/acceptance.mjs feedback <acceptanceDir> --reviews <acceptanceDir>/review-download.json
```

The CLI verifies the review's acceptance ID and retains decisions in its own
review log. Later wrapper reads pass the existing review log explicitly, avoiding
automatic imports from ambient Downloads. On first render the upstream CLI mints
a fresh random acceptance ID and can perform its normal matching-download lookup;
there is no previously existing acceptance to import. A saved reviewer rejection
does not change the original observations; repair it in a new immutable round.
The wrapper never records a human approval automatically.

Storage and authority boundaries:

- The default is Nori's own account. The wrapper supports this one local scope.
  Delegated accounts require explicit authorization covering the account, purpose,
  operations, audience and retention, plus the host's real per-account process,
  browser/profile and storage boundaries. A subject slug is not isolation.
- `runtime/` is Git-ignored; root `.acceptances/` is ignored as a precaution for
  upstream helpers. No raw screenshots, logs, transcripts, credentials or review
  files belong in committed skills, shared/public memory or tracked docs. Redact
  secrets and unrelated data before capture; the wrapper cannot classify every
  sensitive value. Do not provide database credentials to Nori.
- Private scope/round directories use mode `0700`; initialization metadata uses
  `0600`. Paths must remain inside the initialized Nori scope. Symlinked storage,
  nonregular files, external evidence paths and remote evidence URLs are refused.
  Host filesystem access control remains the security boundary; this is not a
  sandbox against other code with the same OS identity.
- Initialization provenance records actual cwd, host/platform, source reference,
  dirty status and pins. It is not capture evidence. Each captured artifact must
  state its actual command/target/time and distinguish fixtures from live results.
  Any rendered round, including an incomplete one, seals input files with SHA-256 digests; later reads reject
  modified inputs and require a new round. This detects accidental edits; the
  seal is not a cryptographic attestation against the same filesystem owner.
- Same-acceptance native operations hold a lock. A clean exit releases it; after
  a crash, inspect the writer before manually clearing only `.nori-lock`. No
  automatic stale-lock deletion or evidence purge occurs. Keep existing evidence
  until its owner authorizes removal under their retention policy.

For an authorized cloud share, first finish and inspect the local result. Reuse
existing user authorization when it covers the exact report, redacted assets and
audience; otherwise the user must authorize that external action. Use the verified
pinned CLI for the separately authorized `acceptance publish <acceptanceDir>`
workflow, reuse the existing rounds and record the actual returned publication
URL and coverage. Publishing personal-account reports can expose them to anyone
with the link; use the appropriate authorized workspace/audience. No sign-in,
publishing, asset upload, account delegation or deployment was executed as part
of implementing this integration. The wrapper has no cloud bypass flag.

Verification:

```sh
node --test tests/acceptance.test.mjs
node scripts/acceptance-smoke.mjs
node scripts/check.mjs
npm run toolchain:pnpm -- exec node scripts/verify-workspace-skills.mjs
git diff --check
```

The focused tests cover pinned source provenance, explicit local selection with
ambient authentication, private initialization, path/symlink/review boundaries,
input retention across restart and concurrent-operation locking. The real local
CLI smoke records a CLI draft and an upload refusal with a synthetic token, renders
2/2 text-bearing checks, imports a clearly synthetic reject review, and reads and
rerenders across fresh processes. It retains its report under ignored runtime.
An additional unexecuted draft proves incomplete rendering returns a nonzero exit
while retaining its actual local report, diagnostics and input seal.
Its self-review is disclosed. This is integration evidence, not independent human
acceptance, live OCI verification or deployed Nori/model/channel acceptance.

Disable by removing the optional workspace skill from the configured workspace
or using native OpenClaw skill configuration. No runtime plugin or channel settings
need changing. Preserve private reports and existing CLI versions for recovery;
removing the skill does not authorize deleting its evidence or delegated accounts.
