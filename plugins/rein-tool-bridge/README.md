# Nori REST tool bridge

Enable this optional OpenClaw plugin to expose a small registry of read-only JSON API operations.
Each turn sees only the operation names approved for its native agent, channel, account,
conversation, and sender. Approved turns share one tool, `rein_tool_bridge_read`. OpenClaw's
regular tool policy and Tool Search apply.

## Try the example

From the repository root, run the synthetic catalog lookup and scope checks.

```sh
node --test tests/tool-bridge.test.mjs
```

The fixture loads [example.openclaw.json](example.openclaw.json) and retrieves the display name
and availability of a synthetic item. It uses an in-process response and requires no provider,
credential, submodule, or network access.

## Configure an endpoint

1. Merge the example into the Gateway config. Keep the existing allowlists and tool policy.
   Use an absolute path to `plugins/rein-tool-bridge` in `plugins.load.paths` on the Gateway host.
2. Replace the example origin and path with the exact HTTPS origin and fixed GET path that the
   service owner approves. Use a service account with the smallest read scope and omit
   `bearerTokenEnv` if the endpoint is public. For Bearer auth, set `bearerTokenEnv` to the name of
   a variable in the Gateway environment.
3. List the input names the operation can pass in its query string and the top-level JSON response
   fields it can return. Use the projection below to limit nested values. Confirm that every returned field can be
   shown to everyone with access to the conversation and its transcript. Configure a dedicated
   endpoint if the API's existing response cannot be shared in that scope.
4. Replace the sample scope with exact native IDs from the admitted channel account. Enable the
   optional tool in `agents.entries.<agent>.tools`. Append it to an existing `allow` list or
   use `alsoAllow` when no allowlist exists. Preserve all other policy. Restart or reload the Gateway and inspect the installation with
   `openclaw plugins inspect rein-tool-bridge --runtime`. Rehearse an approved and a denied turn
   with synthetic data before using the configured service.

An approved turn can call the sample operation with
`{"operation":"catalog_lookup","query":{"item":"demo"}}`. The Gateway sends a single GET
request with allowlisted query strings. Method, host, path, credentials and the scope come from
operator configuration and the runtime. The bridge rejects redirects and private or local targets
through OpenClaw's DNS-pinned fetch guard. It caps the request at five seconds and the decoded
JSON body at 16 KiB. Results are marked as external API data and include only configured fields
that exist in the returned object. Disable the plugin entry or remove the operation to revoke
access. Native channel admission still controls who can enter the conversation.

## Return only approved leaves

Without `responseProjection`, each `responseKeys` entry returns its **entire nested value**.
Review existing endpoints for new or sensitive fields before sharing their results.
To expose only item names, configure these two properties together on the operation.

```json
{
  "responseKeys": ["items"],
  "responseProjection": [
    { "path": ["items", "[]", "name"], "type": "string" }
  ]
}
```

For `{"items":[{"name":"Kit","contact":"private","extra":{"note":"private"}}]}`
the wrapped JSON becomes `{"items":[{"name":"Kit"}]}`. Only administrators configure paths.
The caller still supplies just the operation and optional query.

- Supply 1–32 distinct paths of 1–8 segments, counting the root and each `[]`.
  Every root must appear in `responseKeys` and every listed root needs a rule.
  Paths can share prefixes but cannot disagree on a container or select both a leaf and its descendants.
- Each field segment selects an own property by its literal name. `["a.b"]` selects the key
  `a.b`, while `["a","b"]` descends into `a`. Use 1–64 ASCII letters, digits, dots,
  hyphens or underscores starting with a letter. Projection excludes `constructor`,
  `prototype` and `__proto__`. Only `[]` traverses arrays, in order, preserving length.
- Missing fields are omitted. Empty objects and arrays stay empty. A leaf accepts
  `null` or its declared type (`string`, finite `number` or `boolean`). A null container,
  wrong type or single mismatched array element fails the whole read with
  `rein_tool_bridge_unavailable` and no details. The 16 KiB limit applies before selection.

Review the selected values and array lengths for audience safety. **Disable operations
that depend on projection before rolling back** or removing the rules. Re-enable them
only after reviewing the full nested response or restoring projection.

## Handle a failed read

Direct callers can still match the exact `Error.message`. An authorized query failure
(`rein_tool_bridge_invalid_arguments`) or read failure (`rein_tool_bridge_unavailable`)
may also include a JSON-serializable `error.details` object with one local suggestion.

| `category` | `suggestion` |
| --- | --- |
| `invalid_query` | Check the allowed query keys and values. |
| `too_large` (HTTP 413 or reader overflow) | Narrow the query to request less data. |
| `timeout`, `http_error`, `invalid_mime`, `invalid_json` | Try again later. |

Treat missing details as a generic failure. The bridge omits diagnostics for unknown or
hidden operations, stale or cancelled invocations, unavailable credentials and uncertain
causes. A host that displays only the error message will still show the original identifier.
The bridge never retries automatically.

## Use an existing MCP server

For a service that already provides MCP, use OpenClaw's native client registry. In the Control UI,
open **Settings → MCP**, or save the service's HTTPS Streamable HTTP endpoint under
`mcp.servers` with `openclaw mcp set`. Select the required read tools with
`openclaw mcp tools <name> --include <tool-names>` and apply the agent's normal tool policy.
Use the service's supported auth method and review which agents and requesters can use the server.
See the [OpenClaw MCP guide](https://docs.openclaw.ai/tools/mcp) for configuration and verification.

For a local trial, `pnpm verify:plugin` registers the example with the pinned native loader
and probes the synthetic [stdio catalog](../../tests/fixtures/tool-bridge-mcp.mjs) through
OpenClaw in a temporary profile. It does not change the live registry. The two paths have
separate permissions. The REST scope list does not grant or restrict access to a native MCP
server. Use only read-safe endpoints whose entire approved response can reach that audience.
