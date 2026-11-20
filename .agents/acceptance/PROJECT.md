# Nori acceptance project adapter

Inspect `pwd`, the actual checkout and `uname` before selecting a surface. A local
macOS checkout is not the OCI deployment. Do not infer deployment, target paths,
SSH authorization or production credentials from this adapter.

Read root `AGENTS.md`, `README.md` and `docs/setup.md`. Use the supported repository
Node toolchain (`npm run toolchain:pnpm -- exec node ...`) when ambient Node differs.
The optional Acceptance CLI requires Node >=22.15; the Nori runtime requires the
stricter version in root `package.json`. No channel-specific integration is needed.

Prepare the pinned dependency explicitly: `node scripts/acceptance-dependency.mjs`.
Check it without installation: append `--check`. The install uses npm's committed
integrity lock, disables install scripts, and stays under ignored `.toolchain/`.

For a CLI-only outcome, use `node scripts/acceptance.mjs schema --example`, then
`init <subject-slug>`. Author the plan before new execution; write `result.json`,
`proposal.md`, optional `report.md` and captured `assets/` in the returned directory.
Use `validate`, `render --requirement`, `view` and `feedback` through that same script.
These use actual pinned LobeHub commands, not a replacement framework.

For web outcomes, read `workspace/skills/nori-browser/SKILL.md`; use its existing
pinned browser, credential vault and scoped sessions. Probe the actual app/port
before starting it. A headless host can use the supported engine-level capture;
visual changes still need inspected screenshots, and motion needs recordings.
For this development session, use only the UI automation surface allowed by the
host. This adapter does not grant an alternative driver capability.

For OCI outcomes, first verify existing explicit host authorization and the actual
target account, repository, process and endpoints. Use established host-maintenance
instructions and existing service configuration; never assume this workstation's
paths or localhost services describe OCI. Live Nori/model/channel acceptance is
pending until actually exercised with authorized test actors. Health probes or local
CLI smoke do not prove deployed end-user outcomes.

Default account: Nori. Keep delegated accounts under actual account-specific host
boundaries with explicit purpose/action/audience authorization. No database
credentials. Raw evidence belongs in private runtime storage, never shared memory.
