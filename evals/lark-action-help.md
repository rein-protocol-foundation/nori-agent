# Offline Lark action help

Keep the existing factory. One lookup per request saved 50,364 scripted bytes over 25 requests. A second lookup per request cost 42,737 bytes above baseline. We have no evidence about how often a model would need help or whether it would choose the right operation.

From the repository root on Node 24.16.0, run the [experiment](../tests/lark-action-help.test.mjs) and existing regression suite. Both use synthetic data and mocked transport.

```sh
node --test tests/lark-action-help.test.mjs
node --test tests/lark-workspace.test.mjs
```

## Static measurements

The test captures all four optional registrations from the repository plugin at the default flags. For the same admitted context it also wraps the resolved tools, replacing only the description. The compact view retains the family, action order, internal admission boundary, argument locations and task creation warning. Both variants keep the same schemas, guard and execution logic.

| Variant | Description text | Registered | Visible |
| --- | ---: | ---: | ---: |
| Existing | 3,950 | 6,129 | 5,663 |
| Concise | 1,185 | 3,364 | 2,898 |

All sizes are UTF-8 bytes. Description text is summed raw. Registered counts compact JSON of the resolved array of `{options,tool}` including labels and result source, excluding functions. Visible assumes all four `{name,description,parameters}` objects in one JSON array. These views overlap. Only visible enters scripted inputs. The historical 1,967-byte description count predates field lists and task guidance. These measurements use main at `6e405fc2`, not the separately installed host copy.

## Scripted requests

| Variant | Extra help calls | Query + reply bytes | Input | Output | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Existing | 0 | 0 | 295,266 | 3,372 | 298,638 |
| Concise, known arguments | 0 | 0 | 157,016 | 3,372 | 160,388 |
| Concise, one lookup each | 25 | 5,165 | 243,543 | 4,731 | 248,274 |
| Concise, two lookups each | 50 | 10,330 | 335,285 | 6,090 | 341,375 |

Each independent request starts with a fixed tool name and arguments. Input counts compact JSON of `{tools,history}` before each help query, before the call and before the final answer. History retains the request, all earlier help queries and replies, then the call and returned content. Output counts each emitted query, call and fixed final answer. Query + reply bytes are a breakdown, already charged through outputs and subsequent inputs. Total is input plus output. Transport, host framing, other tools, latency, tokens, caching and billing are unmeasured.

Every run completed 25/25 scripted calls with zero unexpected argument errors and identical mocked requests and results, including 25 auth and 25 business requests. Separately, each variant rejected all seven negative probes before authentication (missing or similar action, missing list, summary or range, numeric query value and unrelated body key). These probes and authorization tests are outside the successful trace totals. Mock success measures local acceptance only. No model selected an action or filled arguments.

## Scope and reuse

Help is a simulated local lookup by exact tool and action, outside the execution schema. It returns only that action's existing text, including any example. There is no fifth tool. A fresh guard and factory check is made on every lookup, with no saved admission or cached detail. Repeat lookups pay full cost. Keep previous text only in the same synthetic request with unchanged authority and configuration. On changes to caller, account, group, session, app, permissions, feature flags or plugin version, discard history and resolve a fresh catalog. Never use previous text as authorization. Tests switch admission and both optional actions in place. Denied contexts get no catalog, cross-account arguments get no help, and help generates zero fetches.

Remove the test to discard the experiment. No host change is proposed. Any separately authorized rollout must verify the installed Lark plugin version independently.
