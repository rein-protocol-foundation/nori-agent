# Reproduce the isolated probes

Use a disposable macOS development environment. Respect current permission preflight, start with one case, inspect the result and stop on hangs. The archived December run used Node 26.13.1, Python 3.14.11, Codex CLI 0.177.1, Claude Code 2.1.332, Git and uv. workers.py uses BSD sed. Linux requires adapting that one command. Use a restricted account with no production access. No live credentials are required. The environment reset is not an OS sandbox. The fixed test commands write only new temporary trees. Do not substitute untrusted input. Retain scratch directories only for inspection and remove only the newly allocated test homes after subprocess exit.

From the Nori repository root, in Bash, prepare new scratch paths. These commands are documentation. No branch switch or submodule initialization is needed.

```bash
set -eu
export P="$PWD/docs/hermes-study/poc"
export D="$(mktemp -d)"
export H="$D/h" NORI="$D/n" PY="$D/py/bin/python"
mkdir "$NORI"
git archive 98368fa0d05fa4e7e56aeca4a45102b79e522e99 plugins packages scripts tests config bin deploy templates workspace/skills/nori-task-loop package.json | tar -x -C "$NORI"
git clone --depth 1 --branch v1.0.3 https://github.com/NousResearch/hermes-agent.git "$H"
test "$(git -C "$H" rev-parse HEAD)" = 0d1146454c1f98757ec420f14ab480c29dc8367e
uv venv --python 3.14 "$D/py"
uv pip install --python "$PY" -e "$H" pytest pytest-asyncio
(cd "$NORI/packages/reply-presentation" && npm install --ignore-scripts --no-audit --no-fund)
mkdir -p "$NORI/node_modules/@rein-protocol"
for dir in "$NORI"/packages/*; do ln -s "$dir" "$NORI/node_modules/@rein-protocol/"; done
cd "$P"
bash run.sh probe.py
```

For each additional experiment call `bash run.sh NAME.py` separately. coordinator drives AIAgent. parallel uses concurrent disposable trees. drop briefly closes the first model connection. resilience deliberately exits a scratch owner process and kills a disposable shell. The uninitialized historical control omitted the startup recover_from_checkpoint line in the child branch. Never point these scripts at a live home. run.sh uses env -i, creates a fresh HOME each invocation, and passes the selected source trees and executable PATH. All synthetic endpoints bind ephemeral loopback ports. The worker flags and keys are fixture values. The two workers' HTTP payloads are generated locally. The wire Boolean indicates whether the scripted server is sending the final turn. The baseline log columns are worker, elapsed seconds, return code, main model request count, verified edit, expected answer present. The coordinator count is cumulative.

To prepare the baseline install the published OpenClaw package under the **scratch archive only**.

```bash
mkdir -p "$NORI/vendor/openclaw"
(cd "$NORI/vendor/openclaw" && npm pack openclaw@2026.11.13 --silent &&
 tar -xzf openclaw-2026.11.13.tgz --strip-components=1 &&
 npm install --omit=dev --ignore-scripts --no-audit --no-fund --legacy-peer-deps)
bash run.sh baseline.py
```

Check printed booleans, including baseline and restart results, even on a zero exit. To replay supporting selections, use a scratch HOME and HERMES_HOME, cleared credentials and PYTHONPATH set to H. Run separately after preflight. Set the environment variables below inside a clean shell with no production access.

```bash
export HOME="$(mktemp -d)"
export HERMES_HOME="$HOME/hermes" PYTHONPATH="$H"
(cd "$NORI" && node --test tests/{codex-failure-handling,artifact-handoff,host-guard,cron-alert-format,task-continuation,slack-task-loop,reply-markdown}.test.mjs)
(cd "$H" && "$PY" -m pytest -q tests/terminal_backends/test_process_{checkpoint_readopt,registry_completion_races,registry_owner_chain}.py tests/tools/test_process_registry.py)
(cd "$H" && "$PY" -m pytest -q tests/gateway/test_slack_{dedup_ttl,send_retry,thread_context_allowlist,thread_require_mention}.py)
(cd "$H" && "$PY" -m pytest -q tests/e2e/core/chaos/test_agent_turn_liveness.py)
```

Importer selection was `"$PY" -m pytest -q tests/test_openclaw_script*.py` from agent-importers at the [pinned plugin revision](../hermes-capability-analysis.md#h7--import-boundary). No production config is an input. Dependency trees were resolved at run time, not frozen transitively. For the historical appendix extract plugins/rein-{discord,slack} from bd0ff96^ and plugins/rein-lark-acknowledgements from 5246f27^ into the scratch source, then run `python3 inventory.py "$NORI"`. Run `python3 estimate.py` independently for totals. Log labels c2 and base4 denote the final corrected runs. res2 is the initialized restart. htest, stest, itest and chaos denote processes, Slack, importer and Linux chaos.
