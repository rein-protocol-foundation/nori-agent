// Additional workspace operations for the admitted internal Lark account.
const internal = "lark-internal";
const nativeNames = [
  "feishu_doc",
  "feishu_chat",
  "feishu_wiki",
  "feishu_drive",
  ...[
    "get_meta",
    "list_fields",
    "list_records",
    "get_record",
    "create_record",
    "update_record",
    "create_app",
    "create_field",
  ].map((s) => "feishu_bitable_" + s),
];
const operations = {
  base: {
    create: ["POST", "/bitable/v1/apps", "{name,folder_token?}"],
    tables: ["GET", "/bitable/v1/apps/:base/tables"],
    create_table: [
      "POST",
      "/bitable/v1/apps/:base/tables",
      "{table:{name,fields?}}",
    ],
    fields: ["GET", "/bitable/v1/apps/:base/tables/:table/fields"],
    create_field: [
      "POST",
      "/bitable/v1/apps/:base/tables/:table/fields",
      "{field_name,type,property?}",
    ],
    records: ["GET", "/bitable/v1/apps/:base/tables/:table/records"],
    get: ["GET", "/bitable/v1/apps/:base/tables/:table/records/:record"],
    insert: [
      "POST",
      "/bitable/v1/apps/:base/tables/:table/records",
      "{fields}",
    ],
    update: [
      "PUT",
      "/bitable/v1/apps/:base/tables/:table/records/:record",
      "{fields}",
    ],
  },
  sheets: {
    create: ["POST", "/sheets/v3/spreadsheets", "{title,folder_token?}"],
    tabs: ["GET", "/sheets/v3/spreadsheets/:spreadsheet/sheets/query"],
    read: ["GET", "/sheets/v2/spreadsheets/:spreadsheet/values/:range"],
    write: [
      "PUT",
      "/sheets/v2/spreadsheets/:spreadsheet/values",
      "{valueRange:{range,values}}",
    ],
  },
  calendar: {
    calendars: ["GET", "/calendar/v4/calendars"],
    events: ["GET", "/calendar/v4/calendars/:calendar/events"],
    create: [
      "POST",
      "/calendar/v4/calendars/:calendar/events",
      "{summary,start_time:{timestamp},end_time:{timestamp}}",
    ],
    update: [
      "PATCH",
      "/calendar/v4/calendars/:calendar/events/:event",
      "event fields",
    ],
    availability: [
      "POST",
      "/calendar/v4/freebusy/list",
      "{time_min,time_max,user_id}",
    ],
  },
  tasks: {
    lists: ["GET", "/task/v2/tasklists"],
    list_tasks: ["GET", "/task/v2/tasklists/:list/tasks"],
    get: ["GET", "/task/v2/tasks/:task"],
    create_list: ["POST", "/task/v2/tasklists", "{name}"],
    update_list: [
      "PATCH",
      "/task/v2/tasklists/:list",
      "{tasklist,update_fields}",
    ],
    create: [
      "POST",
      "/task/v2/tasks",
      "{summary,description?,tasklists?:[{tasklist_guid}]}",
    ],
    update: ["PATCH", "/task/v2/tasks/:task", "{task,update_fields}"],
  },
};
export const toolNames = [
  ...nativeNames,
  ...Object.keys(operations).map((k) => "nori_lark_" + k),
];

// A missing or failing live reader must never revive a registration snapshot.
function admittedAccount(readConfig, agent, channel, account, sender, sessionKey) {
  try {
    const group = typeof sessionKey === "string" &&
      /^agent:main:feishu:group:(oc_[a-f0-9]{32})(?::|$)/i.exec(sessionKey)?.[1];
    const feishu = readConfig()?.channels?.feishu;
    const entry = feishu?.accounts?.[internal];
    if (
      agent === "main" &&
      channel === "feishu" &&
      account === internal &&
      feishu?.enabled !== false &&
      entry?.enabled === true &&
      group &&
      Array.isArray(entry.groupAllowFrom) &&
      entry.groupAllowFrom.includes(group) &&
      typeof sender === "string" &&
      sender &&
      Array.isArray(entry.groupSenderAllowFrom) &&
      entry.groupSenderAllowFrom.includes(sender)
    ) {
      return entry;
    }
  } catch {
    // Runtime errors may contain sensitive configuration.
  }
  return null;
}

function appSecret(account) {
  return typeof account.appSecret === "string"
    ? account.appSecret
    : process.env.LARK_INTERNAL_APP_SECRET;
}

const inactive = "Internal route no longer active";
const uncertain = "Lark write outcome unknown. Verify before retrying.";
const root = "https://open.larksuite.com/open-apis";
async function fetchJson(path, method, body, token, signal) {
  const response = await fetch(root + path, {
    method,
    redirect: "error",
    signal,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = await response.json();
  return response.ok && json?.code === 0 ? json : null;
}

// Keep abort reasons, network exceptions and Lark messages out of tool errors.
// Bound the wait even if a transport ignores the signal while reading the body.
async function apiRequest(path, method, body, token, signal) {
  if (signal.aborted) return null;
  const cancelled = Promise.withResolvers();
  const onAbort = () => cancelled.resolve(null);
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    return await Promise.race([
      fetchJson(path, method, body, token, signal),
      cancelled.promise,
    ]);
  } catch {
    return null;
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

export function route(spec, params = {}) {
  return spec.replace(/:([a-z]+)/g, (_, key) => {
    const val = params[key];
    if (
      typeof val !== "string" ||
      !val ||
      val.length > 250 ||
      /[\/\\?#\x00-\x1f]/.test(val) ||
      val === "." ||
      val === ".."
    )
      throw Error("Invalid path parameter: " + key);
    return encodeURIComponent(val);
  });
}
export default {
  id: "rein-lark-workspace",
  name: "Internal Lark workspace tools",
  register(api) {
    const current = () => api.runtime.config.current();
    api.on(
      "before_tool_call",
      (event, ctx) => {
        const compact = event.toolName === "tool_call" || event.toolName === "dispatch_action";
        const name = compact
          ? String(event.params?.id ?? "")
              .split(":")
              .pop()
          : event.toolName;
        if (!name?.startsWith("feishu_") && !toolNames.includes(name)) return;
        const req = ctx.requester;
        const args = compact ? event.params?.args : event.params;
        if (
          !admittedAccount(
            current,
            ctx.agentId,
            req?.channel,
            req?.accountId,
            req?.senderId,
            ctx.sessionKey,
          ) ||
          (args?.accountId && args.accountId !== internal)
        )
          return {
            block: true,
            blockReason:
              "Internal Lark workspace tools require an admitted internal group and sender.",
          };
      },
      { priority: 900 },
    );
    for (const [family, actions] of Object.entries(operations)) {
      const name = "nori_lark_" + family;
      api.registerTool(
        (ctx) => {
          const readConfig = ctx.getRuntimeConfig === undefined
            ? current
            : () => ctx.getRuntimeConfig();
          const account = () => admittedAccount(
            readConfig,
            ctx.agentId,
            ctx.messageChannel,
            ctx.agentAccountId,
            ctx.requesterSenderId,
            ctx.sessionKey,
          );
          const { sessionKey, sessionId, runId, requesterSenderId } = ctx;
          const appId = account()?.appId;
          if (typeof appId !== "string" || !appId) return null;
          return {
            name,
            label: "Lark " + family,
            resultContentSource: "network",
            description:
              "Lark " +
              family +
              ". Path variables go in params. Query string values go in query. JSON request fields go in body. " +
              Object.entries(actions)
                .map(
                  ([k, [m, p, b]]) => k + " " + m + " " + p + " " + (b ?? ""),
                )
                .join("; "),
            parameters: {
              type: "object",
              required: ["action"],
              additionalProperties: false,
              properties: {
                action: { type: "string", enum: Object.keys(actions) },
                params: {
                  type: "object",
                  additionalProperties: { type: "string" },
                },
                query: {
                  type: "object",
                  additionalProperties: { type: "string" },
                },
                body: { type: "object", additionalProperties: true },
              },
            },
            async execute(_id, args, signal) {
              const action = args.action;
              if (!Object.hasOwn(actions, action)) throw Error("Unauthorized action");
              const [method, pattern] = actions[action];
              const path = route(pattern, args.params);
              const query = new URLSearchParams(args.query);
              const timeout = AbortSignal.timeout(25000);
              const abort = signal ? AbortSignal.any([timeout, signal]) : timeout;
              // Bind primitive identities, even if the host mutates the context
              // or account in place to a different, also admitted principal.
              function activeAccount() {
                const live = account();
                if (
                  abort.aborted ||
                  live?.appId !== appId ||
                  ctx.sessionKey !== sessionKey ||
                  ctx.sessionId !== sessionId ||
                  ctx.runId !== runId ||
                  ctx.requesterSenderId !== requesterSenderId ||
                  (args.accountId !== undefined && args.accountId !== internal)
                ) return null;
                return live;
              }
              const initial = activeAccount();
              if (!initial) throw Error(inactive);
              const secret = appSecret(initial);
              if (!secret) throw Error("Internal account secret unavailable");
              const stillAllowed = () => {
                const live = activeAccount();
                return live && appSecret(live) === secret;
              };
              const auth = await apiRequest(
                "/auth/v3/tenant_access_token/internal",
                "POST",
                { app_id: appId, app_secret: secret },
                undefined,
                abort,
              );
              if (!stillAllowed()) throw Error(inactive);
              const token = auth?.tenant_access_token;
              if (typeof token !== "string" || !token)
                throw Error("Lark authentication failed");

              const result = await apiRequest(
                path + (query.size ? "?" + query : ""),
                method,
                method === "GET" ? undefined : args.body,
                token,
                abort,
              );
              // Recheck even when the request failed. Never inspect or
              // serialize result data after losing the original authority.
              const active = stillAllowed();
              if (!active || !result) {
                // Calendar free/busy uses POST for a read.
                if (method !== "GET" && action !== "availability")
                  throw Error(uncertain);
                throw Error(active ? "Lark request failed" : inactive);
              }
              return {
                content: [
                  { type: "text", text: JSON.stringify(result.data ?? {}) },
                ],
                details: { code: result.code },
              };
            },
          };
        },
        { name, optional: true },
      );
    }
  },
};
