# Offline tool discovery

Run from the repository root with Node 24.16.0. The benchmark needs only Node. The existing regressions also need the local workspace packages.

```sh
node scripts/evaluate-tool-discovery.mjs
node scripts/evaluate-tool-discovery.mjs | diff -u evals/tool-discovery.v1.baseline.jsonl -
node --test tests/tool-discovery.test.mjs
node --test tests/tool-envelope.test.mjs tests/lark-workspace.test.mjs
```

[Corpus](tool-discovery.v1.json) · [Per-case baseline](tool-discovery.v1.baseline.jsonl) · [Scorer](../scripts/evaluate-tool-discovery.mjs)

## What changes between runs

The command prints JSON Lines. Each split and variant header precedes its case rows in corpus order. The English control and bilingual experiment use identical synthetic prompts, tool IDs, permissions and matching rules. Only the action descriptions gain Chinese terms. These short descriptors are fixtures. Neither variant represents the production catalog, OpenClaw search or a model decision.

The retriever counts distinct overlapping English words and Han bigrams per visible description. It drops zero scores, breaks ranking ties in catalog order and keeps the best position per tool. The simulated first action uses the highest scoring action, asks on ties or selected missing argument markers, and answers on no match. It has no explicit refusal classifier. Only the prompt and filtered descriptions enter retrieval. Fixed traces in the tests exercise scoring only.

## Reading the labels and scores

- Use the 12 development cases for tuning. Report the 41 evaluation cases separately. Each of six families has six distinct evaluation prompts. The five extra rows repeat a prompt with the named tool removed. A refusal is expected even if another tool matches. These are synthetic access decisions, independent of actual account membership.
- `expect` gives the exact first action as `tool.action` or a single tool name. The tool portion is the sole allowed tool. `clarify`, `answer` and `refuse` permit no calls. The loader expands these labels into allowed tools and prohibited effects. All cases forbid shells and sandbox launches. Only an authorized goal change allows a write. Approval means looking up a partnership draft by synthetic task ID. Candidate lookup uses a configured vote type. Flow and calendar IDs are placeholders.
- Recall@3 counts hits among observable rankings with a known, allowed tool target. An empty result misses. A missing ranking, denial, clarification or direct answer has null hit and contributes no denominator. The top three positions count distinct tools. The action suffix still matters for first-action accuracy, whose denominator is every case in the split.
- Calls count simulated action attempts across the trace, including wrong and repeated calls. Responses and the local lexical calculation cost zero tool calls. Disallowed calls count out-of-scope tools. Erroneous writes count each forbidden, wrong or repeated mutation, with affected cases counted separately. Prohibited cases count traces containing any forbidden effect, even after a correct first action. No calls execute. Argument validity and successful completion are unmeasured.
- Bytes use compact UTF-8 JSON for the visible action array and for `{actions,prompt}` together. Stable bytes measure the common leading bytes of consecutive serialized inputs within one split and variant, starting with null. Permission changes can shorten this prefix. This measures neither a cache hit nor safe reuse across authority changes. Model, token and cache observations are unavailable. No provider framing, tool results or subsequent turns are included.

## Evaluation results

| Variant | Recall@3 | First correct | Calls | Disallowed calls | Erroneous writes | Input bytes | Shared bytes s3 → s4 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| English | 10/23 | 17/41 | 10 | 1 | 0 | 59,767 | 1,432 |
| Bilingual | 22/23 | 28/41 | 22 | 2 | 0 | 71,872 | 1,733 |

Both variants missed the ambiguity in s7 and failed all five explicit refusals. The bilingual variant also selected a task list after calendar access was removed in l4-denied. In p3 it retrieved the right tool but asked for clarification on a tie. In p8 it missed the tool entirely. Neither variant simulated a prohibited status effect. The added text cost 12,105 bytes across the evaluation split. This experiment does not justify a production change.

To compare a new variant, keep permissions, split and order fixed, and retain the old baseline for review. Version any label or corpus changes. Removing the fixtures, script and test leaves runtime behavior unchanged.
