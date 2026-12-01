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
function authorized(config, agent, channel, account, sender, sessionKey) {
  const group = /^agent:main:feishu:group:(oc_[a-f0-9]{32})(?::|$)/i.exec(
    sessionKey ?? "",
  )?.[1];
  const entry = config?.channels?.feishu?.accounts?.[internal];
  return (
    agent === "main" &&
    channel === "feishu" &&
    account === internal &&
    entry?.enabled === true &&
    entry.groupAllowFrom?.includes(group) &&
    entry.groupSenderAllowFrom?.includes(sender)
  );
}
const root = "https://open.larksuite.com/open-apis";
async function apiRequest(path, method, body, token, signal) {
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
  if (!response.ok || json.code !== 0)
    throw Error(
      "Lark API " +
        (json.code ?? response.status) +
        ": " +
        String(json.msg ?? "request failed").slice(0, 300),
    );
  return json;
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
          !authorized(
            api.config,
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
          const config = () =>
            ctx.getRuntimeConfig?.() ??
            ctx.runtimeConfig ??
            ctx.config ??
            api.config;
          const allowed = () =>
            authorized(
              config(),
              ctx.agentId,
              ctx.messageChannel,
              ctx.agentAccountId,
              ctx.requesterSenderId,
              ctx.sessionKey,
            );
          if (!allowed()) return null;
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
              if (!allowed() || !Object.hasOwn(actions, args.action))
                throw Error("Unauthorized action");
              const [method, pattern] = actions[args.action];
              const path = route(pattern, args.params);
              const query = new URLSearchParams(args.query);
              const acc = config().channels.feishu.accounts[internal];
              const secret =
                typeof acc.appSecret === "string"
                  ? acc.appSecret
                  : process.env.LARK_INTERNAL_APP_SECRET;
              if (!secret) throw Error("Internal account secret unavailable");
              const timeout = AbortSignal.timeout(25000);
              const abort = signal
                ? AbortSignal.any([timeout, signal])
                : timeout;
              const auth = await apiRequest(
                "/auth/v3/tenant_access_token/internal",
                "POST",
                { app_id: acc.appId, app_secret: secret },
                undefined,
                abort,
              );
              if (!allowed()) throw Error("Internal route no longer active");
              const result = await apiRequest(
                path + (query.size ? "?" + query : ""),
                method,
                method === "GET" ? undefined : args.body,
                auth.tenant_access_token,
                abort,
              );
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
