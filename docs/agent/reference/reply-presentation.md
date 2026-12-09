# Reply formatting in Slack, Discord and Lark

Nori formats ordinary replies at OpenClaw's outgoing message hook. Each native adapter renders the resulting text, chooses the destination, splits long messages and owns delivery. The managed Slack task report goes directly to Slack and uses the same Markdown normalizer before its single receipt-tracked post.

| Surface | While the turn runs | On completion |
| --- | --- | --- |
| Slack | The native typing status and configured typing reaction acknowledge the request. Threaded replies can use the native answer stream after delivery guards accept the text. | Slack renders supported Markdown. Ordinary adapter sends convert it to Slack mrkdwn. Reviewed task reports use the Web API Markdown field. |
| Discord | Native typing and mention acknowledgements provide a waiting signal. The profile selects progress drafts where OpenClaw permits them. | Discord renders native emphasis, lists, masked links and fenced code. A deep heading becomes a level-three heading. |
| Lark (Feishu channel) | The native typing indicator acknowledges the turn. CardKit updates depend on the account's card permissions and OpenClaw's preview gate. | The adapter selects a Markdown card for text and retains its native attachment, mention and card fallback handling. |

Both the existing Nori delivery guards and this optional formatter register modifying hooks. OpenClaw 2026.11.13 checks the gateway-wide hook registry before exposing eager drafts. It can buffer or suppress them even for a different channel on the same gateway. With guards active, an operator should expect native waiting indicators followed by the accepted answer. A future upstream interface for progress could expose a fixed set of public activity states after admission, independently of draft answer text. This would let guarded channels show live task cards throughout a run. [Pinned inbound delivery contract](../../../vendor/openclaw/docs/plugins/sdk-channel-inbound.md)

Native per-channel `full` usage footers show available runtime context and model facts. Existing account options, usage templates and session choices take precedence. In an authorized chat, `/usage tokens` selects turn input/output counts and `/usage reset` restores the configured default. A managed task report can be delivered after a restart and carries its reviewed content without an invented model-usage snapshot.

## Answers replaced by the completion check

OpenClaw 2026.11.13 asks once, after a user turn that used tools, whether anything can still advance (`openclaw.plan-completion-check`). The reply to that check becomes the turn's final reply. Its prompt tells the model to reply `NO_REPLY` when nothing can advance, and in that case the earlier answer is delivered. Sometimes the model replies with a short status line instead, such as "the details are ready, tell me if you need more". The person then receives only that status line, and the earlier answer is never sent. This happened on iMessage on December 8, 2026.

`keepAnswerAfterCompletionCheck.channels` turns on a correction for the listed channel ids. The native check still runs. If the model did more tool work after the check, its reply is delivered unchanged. If it did no tool work, the reply to the check is handled by type:
- **Full answer:** at least 80% as long as the earlier answer. Delivered unchanged.
- **Status line:** no correction wording, and no link, address, number, time or code that the earlier answer lacks. The earlier answer is delivered instead.
- **Short addition or correction:** anything else. The earlier answer is delivered, followed by this reply. The transcript is not changed. The correction applies only to text-only replies, and only when the earlier answer was not already sent as a streamed block.

```json
"rein-reply-presentation": {
  "enabled": true,
  "hooks": { "allowConversationAccess": true },
  "config": { "keepAnswerAfterCompletionCheck": { "channels": ["photon"] } }
}
```

The `before_agent_finalize` hook reads the run's messages, so the plugin entry needs `hooks.allowConversationAccess`. This is a `plugins.*` write, so apply it in a planned restart. To roll back, remove the `config` block and the hook grant. On Slack, the development channel gives this instruction in its prompt and finalizes status answers itself (#408). Add Slack or Discord only after a separate review.

## Existing profiles

Check the retained profile after a code update with `node scripts/configure-reply-presentation.mjs --check-registration openclaw.json`. This reads the plugin entry, allow/deny settings and load path, returns a nonzero status for missing registration and leaves the profile in place. Confirm actual loading at gateway startup and appearance in the client separately.

From the release checkout with its workspace packages installed, generate a new candidate. Include `--upgrade-lark-rendering` to migrate the old Nori Feishu root pair of `renderMode: raw` and `streaming.mode: off`. Inspect any account-specific overrides, which still win. Supply a JSON file and a new output path.

```sh
node scripts/configure-reply-presentation.mjs openclaw.json openclaw.presentation.json --upgrade-lark-rendering
```

The command leaves the active file in place. Review the candidate and validate it against the installed runtime before activating it in the normal release window. The native Feishu implementation uses the existing account. There is no second bot to enroll. Retain the prior profile for rollback. Disabling `plugins.entries.rein-reply-presentation.enabled` turns off the normalization hook, while restoring the prior channel and usage settings also rolls back the profile defaults. The direct Slack report formatting follows the deployed Rein code version.

## Acceptance in clients

Use a synthetic report in a permitted thread on each platform. Include a Chinese heading, adjacent bold and punctuation, italic and strikethrough, a link, a nested checklist, a table and a code sample containing literal `\n` and `**`. Compare an ordinary reply with a long reply and a reply carrying an attachment. On Slack also check a managed task report. On Lark check each configured bot. Read the result on mobile and desktop, including one tool-using turn, an explicit usage override and one cancelled turn. Check the original thread, number of delivered answers, readable fallback, and any platform permission failure.

The formatter uses a CommonMark syntax tree with GitHub Flavored Markdown extensions. Source ranges preserve code examples, link targets, native controls and escaped syntax. Reference links become inline links, task states use checkbox glyphs, and unsupported separators and footnotes become readable text. Native table modes govern layout. The newline repair targets recognizable escaped paragraphs and structural breaks in prose. Literal code, file paths and ambiguous single escape sequences can legitimately contain backslashes. Nonstandard extensions such as embedded HTML applications, Mermaid diagrams and LaTeX have no common interactive renderer across these clients.
