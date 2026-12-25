// Additional workspace operations for the admitted internal Lark account.
import { verifiedWrite, prepareSheetWrite, writableSheet, matchesReceipt, differences } from "./verified-sheet-write.mjs";
import { summaryAction, taskPages, boundedJson, localCursor } from "./task-summaries.mjs";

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
// Only expose fields for the advertised operation. Keep nested application data
// (record fields, cell values, task patches, etc.) under the caller's control.
const page = ["page_size", "page_token"];
const userId = ["user_id_type"];
const recordWrite = [...userId, "client_token"];
const eventFields = [
  "summary", "description", "need_notification", "start_time", "end_time",
  "vchat", "visibility", "attendee_ability", "free_busy_status", "location",
  "color", "reminders", "recurrence", "schemas", "attachments", "event_check_in",
  "source", "description_rich",
];
const operations = {
  base: {
    create: {
      method: "POST", path: "/bitable/v1/apps",
      body: ["name", "folder_token", "time_zone"], example: "{name,folder_token?}",
    },
    tables: { method: "GET", path: "/bitable/v1/apps/:base/tables", query: page },
    create_table: {
      method: "POST", path: "/bitable/v1/apps/:base/tables",
      body: ["table"], example: "{table:{name,fields?}}",
    },
    fields: {
      method: "GET", path: "/bitable/v1/apps/:base/tables/:table/fields",
      query: [...page, "view_id", "text_field_as_array"],
    },
    create_field: {
      method: "POST", path: "/bitable/v1/apps/:base/tables/:table/fields",
      query: ["client_token"],
      body: ["field_name", "type", "property", "description", "ui_type", "is_hidden"],
      example: "{field_name,type,property?}",
    },
    records: {
      method: "GET", path: "/bitable/v1/apps/:base/tables/:table/records",
      query: [...page, ...userId, "view_id", "filter", "sort", "field_names",
        "text_field_as_array", "display_formula_ref", "automatic_fields"],
    },
    get: {
      method: "GET", path: "/bitable/v1/apps/:base/tables/:table/records/:record",
      query: [...userId, "text_field_as_array", "display_formula_ref", "with_shared_url", "automatic_fields"],
    },
    insert: {
      method: "POST", path: "/bitable/v1/apps/:base/tables/:table/records",
      query: recordWrite, body: ["fields"],
    },
    update: {
      method: "PUT", path: "/bitable/v1/apps/:base/tables/:table/records/:record",
      query: recordWrite, body: ["fields"],
    },
  },
  sheets: {
    create: {
      method: "POST", path: "/sheets/v3/spreadsheets",
      body: ["title", "folder_token", "without_mount"], example: "{title,folder_token?}",
    },
    tabs: { method: "GET", path: "/sheets/v3/spreadsheets/:spreadsheet/sheets/query" },
    read: {
      method: "GET", path: "/sheets/v2/spreadsheets/:spreadsheet/values/:range",
      query: ["valueRenderOption", "dateTimeRenderOption", ...userId],
    },
    write: {
      method: "PUT", path: "/sheets/v2/spreadsheets/:spreadsheet/values",
      body: ["valueRange"], example: "{valueRange:{range,values}}",
    },
  },
  calendar: {
    calendars: { method: "GET", path: "/calendar/v4/calendars", query: [...page, "sync_token"] },
    events: {
      method: "GET", path: "/calendar/v4/calendars/:calendar/events",
      query: [...page, ...userId, "anchor_time", "sync_token", "start_time", "end_time"],
    },
    create: {
      method: "POST", path: "/calendar/v4/calendars/:calendar/events",
      query: [...userId, "idempotency_key"], body: eventFields,
      example: "{summary,start_time:{timestamp},end_time:{timestamp}}",
    },
    update: {
      method: "PATCH", path: "/calendar/v4/calendars/:calendar/events/:event",
      query: userId, body: eventFields,
    },
    availability: {
      method: "POST", path: "/calendar/v4/freebusy/list", query: userId,
      body: ["time_min", "time_max", "user_id", "room_id", "include_external_calendar", "only_busy", "need_rsvp_status"],
    },
  },
  tasks: {
    lists: { method: "GET", path: "/task/v2/tasklists", query: [...page, ...userId] },
    list_tasks: {
      method: "GET", path: "/task/v2/tasklists/:list/tasks",
      query: [...page, ...userId, "completed", "created_from", "created_to"],
    },
    get: { method: "GET", path: "/task/v2/tasks/:task", query: userId },
    create_list: {
      method: "POST", path: "/task/v2/tasklists", query: userId,
      body: ["name", "members", "archive_tasklist"],
    },
    update_list: {
      method: "PATCH", path: "/task/v2/tasklists/:list", query: userId,
      body: ["tasklist", "update_fields", "origin_owner_to_role"],
    },
    create: {
      method: "POST", path: "/task/v2/tasks", query: userId,
      body: ["summary", "description", "due", "origin", "extra", "completed_at", "members",
        "repeat_rule", "custom_complete", "tasklists", "client_token", "start", "reminders",
        "mode", "is_milestone", "custom_fields", "docx_source", "positive_reminders"],
      example: "{summary,description?,tasklists?:[{tasklist_guid,section_guid?}]} Use a nonblank summary (max 3000 characters). Creation is confirmed by task.guid.",
    },
    update: {
      method: "PATCH", path: "/task/v2/tasks/:task", query: userId,
      body: ["task", "update_fields"],
    },
  },
};
export const toolNames = [
  ...nativeNames,
  ...Object.keys(operations).map((k) => "nori_lark_" + k),
];

// A missing or failing live reader must never revive a registration snapshot.
function admittedAccount(readConfig, agent, channel, account, sender, sessionKey, feature) {
  try {
    const group = typeof sessionKey === "string" &&
      /^agent:main:feishu:group:(oc_[a-f0-9]{32})(?::|$)/i.exec(sessionKey)?.[1];
    const config = readConfig();
    if (feature &&
        config?.plugins?.entries?.["rein-lark-workspace"]?.config?.[feature] !== true) return null;
    const feishu = config?.channels?.feishu;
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
async function fetchJson(path, method, body, token, signal, byteLimit) {
  const response = await fetch(root + path, {
    method,
    redirect: "error",
    signal,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body,
  });
  const json = byteLimit ? await boundedJson(response, byteLimit) : await response.json();
  if (response.ok && json?.code === 0) return json;
  // Keep explicit API refusals distinct from ambiguous transport/server failures.
  if (Number.isSafeInteger(json?.code) && json.code !== 0 &&
      (response.ok || (response.status >= 400 && response.status < 500 && response.status !== 408)))
    return { code: json.code };
  return null;
}

// Keep abort reasons, network exceptions and Lark messages out of tool errors.
// Bound the wait even if a transport ignores the signal while reading the body.
async function apiRequest(path, method, body, token, signal, byteLimit) {
  if (signal.aborted) return null;
  const cancelled = Promise.withResolvers();
  const onAbort = () => cancelled.resolve(null);
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    return await Promise.race([
      fetchJson(path, method, body, token, signal, byteLimit),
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

function plainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function requestFields(kind, value, allowed) {
  if (value === undefined) return undefined;
  if (!allowed || !plainObject(value)) throw Error("Invalid Lark " + kind);
  const entries = Object.entries(value);
  for (const [key, field] of entries) {
    if (!allowed.includes(key) || (kind === "query" && typeof field !== "string"))
      throw Error("Invalid Lark " + kind);
  }
  return Object.fromEntries(entries);
}

function requestBody(value, allowed) {
  try {
    return JSON.stringify(requestFields("body", value, allowed));
  } catch {
    // A serialization failure can include arbitrary field names or values.
    throw Error("Invalid Lark body");
  }
}

// Identifiers are opaque. Accept synthetic and provider IDs without assuming a UUID version.
function validGuid(value) {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{1,250}$/.test(value);
}

function validateTaskCreate(body) {
  // Validate the exact serialized snapshot that will be sent after authentication.
  const { summary, tasklists } = body === undefined ? {} : JSON.parse(body);
  const errors = [];
  if (typeof summary !== "string" || !summary.trim() || [...summary].length > 3000)
    errors.push("body.summary: provide a nonblank title of at most 3000 characters");
  if (tasklists !== undefined && !Array.isArray(tasklists)) {
    errors.push("body.tasklists: use an array of list references or omit it");
  } else {
    for (const [index, entry] of (tasklists ?? []).entries()) {
      const path = "body.tasklists[" + index + "]";
      if (!plainObject(entry)) {
        errors.push(path + ": provide an object with tasklist_guid");
        continue;
      }
      if (!validGuid(entry.tasklist_guid))
        errors.push(path + ".tasklist_guid: provide the task list GUID");
      if (entry.section_guid !== undefined && !validGuid(entry.section_guid))
        errors.push(path + ".section_guid: provide the section GUID or omit it");
    }
  }
  if (errors.length) throw Error("Invalid Lark task. " + errors.join(". "));
}

function taskCreationResult(result) {
  if (!result) throw Error(uncertain);
  if (result.code !== 0)
    throw Error("Lark rejected task creation. Check the task fields and list permissions.");
  const guid = result.data?.task?.guid;
  if (!validGuid(guid)) throw Error(uncertain);
  return {
    content: [{ type: "text", text: JSON.stringify({ task: { guid } }) }],
    details: { code: 0, taskId: guid },
  };
}

function sheetResult(status, differences) {
  const details = { status, differences };
  return { content: [{ type: "text", text: JSON.stringify(details) }], details };
}

async function writeVerifiedSheet(edit, token, abort, stillAllowed) {
  const read = route(operations.sheets.read.path, edit) + "?valueRenderOption=Formula";
  const metadata = route("/sheets/v3/spreadsheets/:spreadsheet/sheets/:sheet", edit);
  const write = route(operations.sheets.write.path, edit);
  const payload = JSON.stringify({ valueRange: { range: edit.range, values: edit.values } });
  const invalid = "Lark sheet range cannot be verified";

  const before = await apiRequest(read, "GET", undefined, token, abort);
  if (!stillAllowed()) throw Error(inactive);
  const stale = differences(edit, before?.data, edit.expected);
  if (!stale) throw Error(invalid);
  if (stale.length) return sheetResult("stale", stale);

  const info = await apiRequest(metadata, "GET", undefined, token, abort);
  if (!stillAllowed()) throw Error(inactive);
  if (!writableSheet(edit, info?.data)) throw Error(invalid);

  const receipt = await apiRequest(write, "PUT", payload, token, abort);
  if (!stillAllowed() || !matchesReceipt(edit, receipt?.data)) throw Error(uncertain);

  const after = await apiRequest(read, "GET", undefined, token, abort);
  if (!stillAllowed()) throw Error(uncertain);
  const changed = differences(edit, after?.data, edit.values);
  if (!changed) throw Error(uncertain);
  return sheetResult(changed.length ? "mismatch" : "verified", changed);
}

function describeAction([action, { method, path, query, body, example }]) {
  return [
    action, method, path,
    query && "query keys " + query.join(","),
    body && "body keys " + body.join(","),
    example,
  ].filter(Boolean).join(" ");
}

const isLark = name => typeof name === "string" &&
  (name.startsWith("feishu_") || name.startsWith("nori_lark_"));

// Check every possible selector before trusting one. Tool Search also merges
// flattened and dotted arguments, so reject ambiguous envelopes for Lark only.
function larkCall({ toolName, params }) {
  if (toolName !== "tool_call" && toolName !== "dispatch_action")
    return isLark(toolName) ? { args: params } : null;
  if (!params) return null;
  const selectors = ["id", "toolId", "name"].filter(key => Object.hasOwn(params, key));
  if (!selectors.some(key => typeof params[key] === "string" &&
    isLark(params[key].trim().split(":").pop()))) return null;
  const slots = ["args", "input"].filter(key => Object.hasOwn(params, key));
  const args = slots.length ? params[slots[0]] : {};
  if (
    !plainObject(params) ||
    selectors.length !== 1 ||
    slots.length > 1 ||
    Object.keys(params).length !== 1 + slots.length ||
    !plainObject(args)
  ) return { invalid: true };
  return { args };
}

export default {
  id: "rein-lark-workspace",
  name: "Internal Lark workspace tools",
  register(api) {
    const beginPage = taskPages(validGuid);
    const current = () => api.runtime.config.current();
    api.on(
      "before_tool_call",
      (event, ctx) => {
        const call = larkCall(event);
        if (!call) return;
        const req = ctx.requester;
        if (
          call.invalid ||
          !admittedAccount(
            current,
            ctx.agentId,
            req?.channel,
            req?.accountId,
            req?.senderId,
            ctx.sessionKey,
          ) ||
          (call.args?.accountId !== undefined && call.args.accountId !== internal)
        )
          return {
            block: true,
            blockReason:
              "Internal Lark workspace tools require an admitted internal group and sender.",
          };
      },
      { priority: 900 },
    );
    for (const [family, standardActions] of Object.entries(operations)) {
      const name = "nori_lark_" + family;
      api.registerTool(
        (ctx) => {
          const readConfig = ctx.getRuntimeConfig === undefined
            ? current
            : () => ctx.getRuntimeConfig();
          const account = (feature) => admittedAccount(
            readConfig,
            ctx.agentId,
            ctx.messageChannel,
            ctx.agentAccountId,
            ctx.requesterSenderId,
            ctx.sessionKey,
            feature,
          );
          const { sessionKey, sessionId, runId, requesterSenderId } = ctx;
          const appId = account()?.appId;
          if (typeof appId !== "string" || !appId) return null;
          const summaries = family === "tasks" && !!account("taskSummaries");
          const actions = summaries
            ? { ...standardActions, list_task_summaries: summaryAction }
            : family === "sheets" && account("verifiedSheetWrites")
              ? { ...standardActions, write_verified: verifiedWrite }
              : standardActions;
          return {
            name,
            label: "Lark " + family,
            resultContentSource: "network",
            description:
              "Lark " +
              family +
              ". Path variables go in params. Query string values go in query. JSON request fields go in body. " +
              Object.entries(actions)
                .map(describeAction)
                .join("; "),
            parameters: {
              type: "object",
              required: ["action"],
              additionalProperties: false,
              properties: {
                action: { type: "string", enum: Object.keys(actions) },
                ...(summaries && { cursor: { type: "string" } }),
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
              if (typeof action !== "string" || !Object.hasOwn(actions, action))
                throw Error("Unauthorized action");
              const operation = actions[action];
              const { method, path: pattern } = operation;
              const verifying = operation === verifiedWrite;
              const summarizing = operation === summaryAction;
              const feature = verifying ? "verifiedSheetWrites" : summarizing ? "taskSummaries" : undefined;
              if (!summarizing && args.cursor !== undefined) throw Error("Invalid Lark cursor");
              const path = verifying ? undefined : route(pattern, args.params);
              const timeout = AbortSignal.timeout(25000);
              const abort = signal ? AbortSignal.any([timeout, signal]) : timeout;
              // Bind primitive identities, even if the host mutates the context
              // or account in place to a different, also admitted principal.
              function activeAccount() {
                const live = account(feature);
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
              // Snapshot both inputs before yielding to authentication.
              const query = new URLSearchParams(
                requestFields("query", args.query, operation.query ?? []),
              );
              if (localCursor(query.get("page_token")))
                throw Error("Use list_task_summaries with cursor or restart without cursor.");
              if (verifying && Object.keys(args).some(key =>
                !["accountId", "action", "params", "query", "body"].includes(key)))
                throw Error("Invalid Lark sheet arguments");
              const edit = verifying ? prepareSheetWrite(
                requestFields("params", args.params, ["spreadsheet", "range"]) ?? {},
                requestFields("body", args.body, operation.body),
              ) : null;
              const body = edit ? undefined : requestBody(args.body, operation.body);
              const creatingTask = operation === operations.tasks.create;
              if (creatingTask) validateTaskCreate(body);
              const secret = appSecret(initial);
              if (!secret) throw Error("Internal account secret unavailable");
              const stillAllowed = () => {
                const live = activeAccount();
                return live && appSecret(live) === secret;
              };
              const finishPage = summarizing ? beginPage(
                [internal, appId, requesterSenderId, sessionKey, sessionId, path], query, args.cursor, runId,
              ) : null;
              if ((edit || finishPage) && !stillAllowed()) throw Error(inactive);
              const auth = await apiRequest(
                "/auth/v3/tenant_access_token/internal",
                "POST",
                JSON.stringify({ app_id: appId, app_secret: secret }),
                undefined,
                abort,
                summarizing ? 64 * 1024 : undefined,
              );
              if (!stillAllowed()) throw Error(inactive);
              const token = auth?.tenant_access_token;
              if (typeof token !== "string" || !token)
                throw Error(summarizing ? "Lark authentication failed. Restart without cursor." : "Lark authentication failed");

              if (edit) return writeVerifiedSheet(edit, token, abort, stillAllowed);

              const result = await apiRequest(
                path + (query.size ? "?" + query : ""),
                method,
                body,
                token,
                abort,
                summarizing ? 1024 * 1024 : undefined,
              );
              // Recheck even when the request failed. Never inspect or
              // serialize result data after losing the original authority.
              const active = stillAllowed();
              if (active && finishPage) return finishPage(result?.code === 0 ? result.data : null);
              if (active && creatingTask) return taskCreationResult(result);
              if (!active || result?.code !== 0) {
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
