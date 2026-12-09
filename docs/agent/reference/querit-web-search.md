# Querit web search

`plugins/rein-querit-search` registers [Querit Search](https://querit.ai/en/docs/reference/post) as a
native OpenClaw `web_search` provider with the id `querit`. It uses only the public plugin SDK
(`registerWebSearchProvider`). It adds no hooks and no separate tools. Agents keep calling `web_search`.
`tools.web.search.provider` decides which provider answers.

## Behavior

- **Request.** `POST https://api.querit.ai/v1/search` with `Authorization: Bearer <key>`. The tool
  takes `query`, `count` (1–10, default 5 or `tools.web.search.maxResults`), and optional filters:
  - `freshness` (`day`, `week`, `month`, `year`), or `date_after` / `date_before` (`YYYY-MM-DD`). Use one or the other, not both.
  - `language`: `en`, `ja`, `ko`, `de`, `fr`, `es`, `pt` or `ru`.
  - `country`: one of Querit's 17 supported countries, as an ISO code or English name.
  - `include_domains` / `exclude_domains`: bare hostnames. A scheme, path or port is stripped.

  An unsupported language or country returns a tool error instead of silently searching worldwide.
- **Results.** Each result has `title`, `url` and `snippet`, plus `published` when Querit knows the
  page date. Querit reports an unknown date as `1970-01-01`, and the plugin drops it. Results with a
  non-http(s) URL are dropped.
  - **Size limits.** Snippets are cut at 1,200 characters, and title plus snippet text at 12,000
    characters per call. `truncated: true` marks a cut.
  - **Untrusted content.** Page text is wrapped with the SDK's `wrapWebContent`, like the bundled providers.
- **Errors.** A non-2xx response raises the SDK's redacted provider error. Querit can also report an
  error inside an HTTP 200 body (`error_code` other than 200); that is raised as
  `Querit Search error (<code>): <message>`.
- **Cache.** The native search cache applies (`tools.web.search.cacheTtlMinutes`). The cache key
  includes a hash of the key, the endpoint and the full request body.

## Configuration

```json5
{
  plugins: {
    allow: [/* …, */ "rein-querit-search"],
    load: { paths: [/* …, */ "<path>/plugins/rein-querit-search"] },
    entries: {
      "rein-querit-search": {
        enabled: true,
        config: { webSearch: { apiKey: { source: "file", provider: "querit-key", id: "value" } } },
      },
    },
  },
  secrets: {
    providers: {
      "querit-key": { source: "file", path: "<runtime>/nori-querit.key", mode: "singleValue" },
    },
  },
  tools: { web: { search: { enabled: true, provider: "querit" } } },
}
```

- **Key fallback.** Without a configured key, the plugin reads `QUERIT_API_KEY` from the Gateway environment.
- **Key file.** Keep it owned by the gateway user with mode 0600, outside Git.
- **Base URL.** `webSearch.baseUrl` optionally overrides the API base. It must be https; `/v1/search`
  is appended when missing.
- **Restart.** Changing `plugins.*` restarts the Slack channel account. Apply it as a planned restart;
  see [OCI operations](oci-operations.md).
- **Not auto-selected.** The provider never wins auto-detection (`autoDetectOrder` 900). It answers
  only when `tools.web.search.provider` is `querit`, or when a caller names it explicitly.

## Rollback

Set `tools.web.search.provider` back to the previous provider (`firecrawl` on OCI) and restart. The
Firecrawl entry and its key are left in place for this. Removing the Querit plugin entry, load path
and secret provider is optional cleanup.

## Billing

- **Plan limits.** Free and pay-as-you-go plans return at most 10 results and allow 1 and 10
  requests per second respectively. Each `web_search` call is one Querit request.
- **Cost field.** Querit returns a `cost` object on each response. The plugin does not pass it to the model.
- **Balance and usage.** Check the Querit dashboard.
