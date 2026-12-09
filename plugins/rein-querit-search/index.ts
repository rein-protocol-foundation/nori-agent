import { createHash } from 'node:crypto';
import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import { readProviderJsonResponse } from 'openclaw/plugin-sdk/provider-http';
import {
  buildSearchCacheKey,
  externalContentStamp,
  mergeScopedSearchConfig,
  postTrustedWebToolsJson,
  readCachedSearchPayload,
  readWebSearchApiKey,
  resolveProviderWebSearchPluginConfig,
  resolveSearchCacheTtlMs,
  resolveSearchTimeoutSeconds,
  type SearchConfigRecord,
  writeCachedSearchPayload,
} from 'openclaw/plugin-sdk/provider-web-search';
import {
  createWebSearchProviderContractFields,
  type WebSearchProviderPlugin,
} from 'openclaw/plugin-sdk/provider-web-search-contract';
import { wrapWebContent } from 'openclaw/plugin-sdk/security-runtime';
import {
  QUERIT_CREDENTIAL_PATH,
  QUERIT_ENV_VARS,
  QUERIT_PLUGIN_ID,
  QUERIT_PROVIDER_ID,
  QUERIT_SEARCH_SCHEMA,
  buildQueritSearchRequest,
  resolveQueritEndpoint,
  shapeQueritResults,
} from './querit-search.mjs';

// Querit search responses are untrusted external bodies; cap them like the bundled providers.
const QUERIT_RESPONSE_MAX_BYTES = 4 * 1024 * 1024;

async function runQueritSearch(
  ctx: { config?: Record<string, unknown>; searchConfig?: Record<string, unknown> },
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const searchConfig = mergeScopedSearchConfig(
    ctx.searchConfig as SearchConfigRecord | undefined,
    QUERIT_PROVIDER_ID,
    resolveProviderWebSearchPluginConfig(ctx.config as never, QUERIT_PLUGIN_ID),
  ) as SearchConfigRecord | undefined;
  const queritConfig = (searchConfig?.[QUERIT_PROVIDER_ID] ?? {}) as Record<string, unknown>;
  const apiKey = readWebSearchApiKey(queritConfig.apiKey, QUERIT_CREDENTIAL_PATH, QUERIT_ENV_VARS);
  if (!apiKey) {
    return {
      error: 'missing_querit_api_key',
      message: `web_search (querit) needs a Querit API key. Set QUERIT_API_KEY in the Gateway environment, or configure ${QUERIT_CREDENTIAL_PATH}.`,
    };
  }
  const endpoint = resolveQueritEndpoint(queritConfig.baseUrl as string | undefined);
  if (!endpoint) {
    return {
      error: 'invalid_base_url',
      message: `plugins.entries.${QUERIT_PLUGIN_ID}.config.webSearch.baseUrl must be an https URL.`,
    };
  }
  const request = buildQueritSearchRequest(args, {
    defaultCount: typeof searchConfig?.maxResults === 'number' ? searchConfig.maxResults : undefined,
  });
  if ('error' in request) return request.error as Record<string, unknown>;

  const cacheKey = buildSearchCacheKey([
    QUERIT_PROVIDER_ID,
    createHash('sha256').update(apiKey).digest('hex'),
    endpoint,
    JSON.stringify(request.body),
  ]);
  const cacheTtlMs = resolveSearchCacheTtlMs(searchConfig);
  const cached = readCachedSearchPayload(cacheKey, cacheTtlMs);
  if (cached) return cached;

  const start = Date.now();
  const payload = await postTrustedWebToolsJson(
    {
      url: endpoint,
      timeoutSeconds: resolveSearchTimeoutSeconds(searchConfig),
      apiKey,
      body: request.body,
      errorLabel: 'Querit Search',
      ...(signal ? { signal } : {}),
    },
    response => readProviderJsonResponse<Record<string, unknown>>(response, 'Querit Search', {
      maxBytes: QUERIT_RESPONSE_MAX_BYTES,
    }),
  );
  signal?.throwIfAborted();
  const shaped = shapeQueritResults(payload, {
    count: request.count,
    wrap: text => wrapWebContent(text, 'web_search'),
  });
  const result: Record<string, unknown> = {
    query: request.body.query,
    provider: QUERIT_PROVIDER_ID,
    count: shaped.results.length,
    tookMs: Date.now() - start,
    externalContent: externalContentStamp(QUERIT_PROVIDER_ID),
    results: shaped.results,
    ...(shaped.truncated ? { truncated: true } : {}),
  };
  writeCachedSearchPayload(cacheKey, result, cacheTtlMs);
  return result;
}

export function createQueritWebSearchProvider(): WebSearchProviderPlugin {
  return {
    id: QUERIT_PROVIDER_ID,
    label: 'Querit Search',
    hint: 'Web search with site, language, country and date filters',
    onboardingScopes: ['text-inference'],
    credentialLabel: 'Querit API key',
    envVars: QUERIT_ENV_VARS,
    placeholder: 'querit-sk-...',
    signupUrl: 'https://querit.ai/',
    docsUrl: 'https://querit.ai/en/docs/reference/post',
    // Explicit selection only: never auto-detected ahead of the configured provider.
    autoDetectOrder: 900,
    credentialPath: QUERIT_CREDENTIAL_PATH,
    ...createWebSearchProviderContractFields({
      credentialPath: QUERIT_CREDENTIAL_PATH,
      searchCredential: { type: 'scoped', scopeId: QUERIT_PROVIDER_ID },
      configuredCredential: { pluginId: QUERIT_PLUGIN_ID },
      selectionPluginId: QUERIT_PLUGIN_ID,
    }),
    createTool: ctx => ({
      description:
        'Search the web using Querit. Returns titles, URLs, snippets and publication dates. Supports freshness or date ranges, language, country, and include/exclude site filters.',
      parameters: QUERIT_SEARCH_SCHEMA as never,
      execute: async (args, context) => {
        context?.signal?.throwIfAborted();
        return await runQueritSearch(ctx, args, context?.signal);
      },
    }),
  };
}

export default definePluginEntry({
  id: QUERIT_PLUGIN_ID,
  name: 'Nori Querit web search',
  description: 'Querit Search as a native web_search provider.',
  register(api) {
    api.registerWebSearchProvider(createQueritWebSearchProvider());
  },
});
