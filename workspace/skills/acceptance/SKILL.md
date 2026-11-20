---
name: acceptance
description: Verify delivery outcomes with the pinned LobeHub Acceptance skill and CLI, producing private local evidence reports and reading saved review feedback. Use for acceptance verification, evidence collection, and existing report review.
metadata:
  upstream-version: "0.10.2"
  upstream-commit: "5e9115da117f54fafadd56083e83394ba2dc4a76"
---

# Nori Acceptance entry point

Read `.agents/acceptance/PROJECT.md` and `PROCESS.md` from the repository checkout,
then [the complete upstream skill](upstream/SKILL.md). Its references, surfaces,
helpers and Apache-2.0 license are preserved unmodified in `upstream/`.

The following Nori project choices override upstream defaults:

- **Choose local mode explicitly, including when the operator is signed in.** Do
  not run `lh login`, `ingest`, `publish`, upload assets or create cloud resources
  as setup, probing or completion. Installation grants no organizational authority.
  Use `node scripts/acceptance.mjs` from the verified repository root; do not use an
  ambient/global `lh` or `npx ...@latest`. If the CLI is missing, report the missing
  prerequisite or run the explicitly authorized repository setup command.
- The wrapper's `init <subject-slug>` returns a unique private `roundDir` under
  `runtime/acceptance/nori/`. This is the Nori equivalent of upstream `new_round`;
  use it instead of shared `.acceptances/`, memory or skill directories. Preserve
  artifacts and attribution, allocate another round for changes, and never remove
  old rounds automatically. `nori-provenance.json` records initialization, not proof
  of capture: record the real target, timestamp, command and result with evidence.
- Use `schema --example`, `validate <roundDir>`, `render <roundDir> --requirement
  "<goal>"`, `view <acceptanceDir>` and `feedback <acceptanceDir>` through that entry
  point. Rendering invokes upstream offline validation first. All required evidence
  must exist; partial, dropped and unexecuted checks hold the handoff. A zero exit
  code or a generated page does not establish product acceptance.
- **Nori's own account is the default.** Delegated user accounts require explicit
  authorization for that account, purpose, actions, audience and retention. Use
  the host's actual per-account execution/storage boundary; a slug or chat claim
  is not account isolation. This wrapper supports the Nori scope only. Do not mix
  delegated evidence, browser profiles or credentials into it. Use current backend
  authority for restricted organization actions; never obtain database credentials.
- Review evidence for secrets and unrelated personal data before capturing or
  rendering. Keep raw screenshots, transcripts and review downloads private and
  out of Git and shared/public memory. Evidence paths must stay in the round's
  `assets/`; symlinks and remote evidence URLs are rejected. Do not include tokens,
  credential values, real member/complaint/ballot/financial data in fixtures.
- Use the report language requested by the user for local reports. CLI help and
  schema are the syntax authority. `Save reviews` in the local page exports review
  decisions: copy the intended file into its private acceptance directory, then
  read it with `feedback <acceptanceDir> --reviews <private-file>`. Existing review
  feedback is otherwise reused; the wrapper avoids ambient Downloads on later reads.
- Upstream checker/delegation guidance applies only within available tools and
  project authorization. If independent review is unavailable, retain evidence
  requirements and disclose self-review. Skill loading does not permit recursion,
  live access, deployment or permission expansion.

When sharing is explicitly requested and authorized, reuse existing rounds. Before
any cloud command, inspect scope/audience and redact the exact assets to be shared,
use the pinned CLI, and preserve its returned publication/coverage evidence. The
local wrapper deliberately has no cloud mode; follow the authorized publishing
workflow in [the integration guide](../../../docs/acceptance-integration.md) rather
than treating a failed local `publish` command as permission to bypass it.

Return the actual local report link and evidence coverage, how `Save reviews`
returns feedback, and missing verification. Distinguish a synthetic CLI rehearsal,
service health, and real-user acceptance on the deployed Nori product.
