const toolName = 'rein_tool_bridge_read';
const timeoutMs = 5000;
const maxResponseBytes = 16 * 1024;
const maxQueryLength = 256;
const operationName = /^[a-z][a-z0-9_]{0,47}$/;
const fieldName = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
const scopeId = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const originPattern = /^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?\/?$/i;
const pathPattern = /^\/(?:[A-Za-z0-9_.~-]+\/)*[A-Za-z0-9_.~-]*$/;
const envName = /^[A-Z][A-Z0-9_]{0,79}$/;
const bearerToken = /^[A-Za-z0-9._~+/-]{1,4096}=*$/;

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasOnlyKeys(record, keys) {
  return isRecord(record) && Object.keys(record).every(key => keys.includes(key));
}

function isId(value, pattern) {
  return typeof value === 'string' && pattern.test(value) && value.trim() === value;
}

function isList(value, max, check) {
  return Array.isArray(value) && value.length > 0 && value.length <= max &&
    new Set(value).size === value.length && value.every(check);
}

function validScope(scope) {
  const fields = ['agentId', 'channel', 'accountId', 'conversationId', 'senderIds'];
  return hasOnlyKeys(scope, fields) && fields.slice(0, -1).every(field => isId(scope[field], scopeId)) &&
    isList(scope.senderIds, 32, id => isId(id, scopeId));
}

// A shared prefix must always describe the same container, or one scalar leaf.
function compileProjection({ responseKeys, responseProjection }) {
  const root = { fields: new Map() };
  if (!Array.isArray(responseProjection) || !responseProjection.length || responseProjection.length > 32) return null;

  for (const rule of responseProjection) {
    if (!hasOnlyKeys(rule, ['path', 'type'])) return null;
    const { path, type } = rule;
    if (!Array.isArray(path) || path.length > 8 || !responseKeys.includes(path[0]) ||
      !['string', 'boolean', 'number'].includes(type)) return null;
    let node = root;
    for (const key of path) {
      if (node.type) return null;
      if (key === '[]') {
        if (node.fields) return null;
        node.items ??= {};
        node = node.items;
      } else {
        if (node.items || !isId(key, fieldName) || key === 'constructor' || key === 'prototype') return null;
        node.fields ??= new Map();
        if (!node.fields.has(key)) node.fields.set(key, {});
        node = node.fields.get(key);
      }
    }
    if (node.type || node.fields || node.items) return null;
    node.type = type;
  }
  return root.fields.size === responseKeys.length ? root : null;
}

function projectValue(value, node) {
  if (node.fields && isRecord(value)) {
    const result = Object.create(null);
    for (const [key, child] of node.fields) {
      if (Object.hasOwn(value, key)) result[key] = projectValue(value[key], child);
    }
    return result;
  }
  if (node.items && Array.isArray(value)) return value.map(item => projectValue(item, node.items));
  if (node.type && (value === null || (typeof value === node.type &&
    (node.type !== 'number' || Number.isFinite(value))))) return value;
  throw Error('unexpected response shape');
}

function operationConfig(name, operation) {
  const fields = ['description', 'origin', 'path', 'queryKeys', 'responseKeys', 'responseProjection', 'bearerTokenEnv', 'scopes'];
  const valid = isId(name, operationName) && hasOnlyKeys(operation, fields) &&
    isId(operation.origin, originPattern) && operation.origin.length <= 300 &&
    isId(operation.path, pathPattern) && operation.path.length <= 256 &&
    !operation.path.split('/').some(segment => segment === '.' || segment === '..') &&
    typeof operation.description === 'string' && operation.description.trim().length > 0 &&
    operation.description.length <= 160 && !/[\u0000-\u001f\u007f]/.test(operation.description) &&
    (operation.queryKeys === undefined || isList(operation.queryKeys, 16, key => isId(key, fieldName))) &&
    isList(operation.responseKeys, 16, key => isId(key, fieldName)) &&
    (operation.bearerTokenEnv === undefined || isId(operation.bearerTokenEnv, envName)) &&
    isList(operation.scopes, 16, validScope);
  const origin = valid ? URL.parse(operation.origin) : null;
  const projection = valid && operation.responseProjection !== undefined ? compileProjection(operation) : undefined;
  if (!origin || projection === null) throw Error('rein_tool_bridge_config_invalid: invalid operation definition');
  return { ...operation, projection, url: new URL(operation.path, origin).href };
}

function authorizedFor(operation, ctx) {
  return operation.scopes.some(scope =>
    ctx.agentId === scope.agentId && ctx.messageChannel === scope.channel &&
    ctx.agentAccountId === scope.accountId && ctx.nativeChannelId === scope.conversationId &&
    scope.senderIds.includes(ctx.requesterSenderId));
}

function invocationAllowed(ctx) {
  return typeof ctx.assertInvocationCurrent === 'function' && !ctx.backgroundRun &&
    (ctx.inputProvenance === undefined || ctx.inputProvenance?.kind === 'external_user');
}

function bridgeError(id, category) {
  const error = Error(id);
  if (category) {
    let suggestion = 'Try again later.';
    if (category === 'invalid_query') suggestion = 'Check the allowed query keys and values.';
    if (category === 'too_large') suggestion = 'Narrow the query to request less data.';
    error.details = { category, suggestion };
  }
  return error;
}

// Only local checks and SDK callbacks create these failures. Never forward a provider error.
class ResponseFailure extends Error {
  constructor(category) {
    super();
    this.category = category;
  }
}

async function readResponse(response, readJson) {
  if (!response.ok) {
    if (response.status === 413) throw new ResponseFailure('too_large');
    if (response.status >= 400 && response.status <= 599) throw new ResponseFailure('http_error');
    throw Error('unclassified response');
  }
  if (!/^application\/(?:json|[a-z0-9!#$&^_.+-]+\+json)(?:\s*;|\s*$)/i.test(
    response.headers.get('content-type') ?? '',
  )) throw new ResponseFailure('invalid_mime');
  try {
    return await readJson(response, 'REST tool bridge', {
      maxBytes: maxResponseBytes,
      onOverflow: () => new ResponseFailure('too_large'),
      onIdleTimeout: () => new ResponseFailure('timeout'),
    });
  } catch (error) {
    // The pinned provider reader wraps JSON.parse failures with their original cause.
    if (error instanceof SyntaxError || error?.cause instanceof SyntaxError) {
      throw new ResponseFailure('invalid_json');
    }
    throw error;
  }
}

function callUrl(operation, args) {
  const query = args.query === undefined ? {} : args.query;
  const allowed = operation.queryKeys ?? [];
  if (!hasOnlyKeys(query, allowed) || !Object.values(query).every(value =>
    typeof value === 'string' && value.length <= maxQueryLength && !/[\u0000-\u001f\u007f]/.test(value))) {
    throw bridgeError('rein_tool_bridge_invalid_arguments', 'invalid_query');
  }
  const url = new URL(operation.url);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  return url.href;
}

export function registerToolBridge(api, { fetchGuard, readJson, wrapResult, env = process.env }) {
  const config = api.pluginConfig ?? {};
  const registry = config.operations === undefined ? {} : config.operations;
  if (!hasOnlyKeys(config, ['operations']) || !isRecord(registry) || Object.keys(registry).length > 16) {
    throw Error('rein_tool_bridge_config_invalid: invalid registry');
  }
  const operations = new Map(Object.entries(registry).map(([name, operation]) => [name, operationConfig(name, operation)]));
  if (operations.size === 0) return;

  api.registerTool(ctx => {
    if (!invocationAllowed(ctx)) return null;
    const visible = [...operations].filter(([, operation]) => authorizedFor(operation, ctx));
    if (visible.length === 0) return null;

    const queryKeys = new Set(visible.flatMap(([, operation]) => operation.queryKeys ?? []));
    return {
      name: toolName,
      label: 'Read a configured REST API',
      description: 'Read a configured REST API using one of these operations. ' +
        visible.map(([name, operation]) => {
          const query = operation.queryKeys?.length ? ` Query keys ${operation.queryKeys.join(', ')}.` : '';
          return `${name} — ${operation.description}${query}`;
        }).join('\n'),
      resultContentSource: 'network',
      parameters: {
        type: 'object',
        required: ['operation'],
        additionalProperties: false,
        properties: {
          operation: { type: 'string', enum: visible.map(([name]) => name) },
          query: {
            type: 'object',
            additionalProperties: false,
            properties: Object.fromEntries([...queryKeys].map(key => [key, { type: 'string', maxLength: maxQueryLength }])),
          },
        },
      },
      async execute(_callId, args, signal) {
        if (!hasOnlyKeys(args, ['operation', 'query'])) throw Error('rein_tool_bridge_invalid_arguments');
        const operation = operations.get(args.operation);
        const isAuthorized = () => {
          try {
            if (!operation || !invocationAllowed(ctx) || !authorizedFor(operation, ctx)) return false;
            ctx.assertInvocationCurrent();
            signal?.throwIfAborted();
            return true;
          } catch {
            return false;
          }
        };
        const assertAuthorized = () => {
          if (!isAuthorized()) throw Error('rein_tool_bridge_forbidden');
        };
        assertAuthorized();
        const url = callUrl(operation, args);
        const token = operation.bearerTokenEnv ? env[operation.bearerTokenEnv] : undefined;
        if (operation.bearerTokenEnv && (typeof token !== 'string' || token.length > 4096 || !isId(token, bearerToken))) {
          throw Error('rein_tool_bridge_credential_unavailable');
        }
        const headers = { Accept: 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;

        try {
          const { response, release } = await fetchGuard({
            url,
            requireHttps: true,
            maxRedirects: 0,
            timeoutMs,
            signal,
            beforeRequest: assertAuthorized,
            capture: false,
            auditContext: 'rein-tool-bridge',
            init: { method: 'GET', headers },
          });
          let text;
          try {
            const result = await readResponse(response, readJson);
            const projected = operation.projection
              ? projectValue(result, operation.projection)
              : Object.fromEntries(operation.responseKeys
                .filter(key => Object.hasOwn(result, key)).map(key => [key, result[key]]));
            text = JSON.stringify(projected);
            if (token && text.includes(token)) throw Error('unsafe response');
          } finally {
            await release();
          }
          assertAuthorized();
          return { content: [{ type: 'text', text: wrapResult(text) }], details: {} };
        } catch (error) {
          let category;
          if (error instanceof ResponseFailure) category = error.category;
          else if (error instanceof Error && error.name === 'TimeoutError') category = 'timeout';
          if (category && !isAuthorized()) category = undefined;
          throw bridgeError('rein_tool_bridge_unavailable', category);
        }
      },
    };
  }, { name: toolName, optional: true, workspaceAccess: false });
}
