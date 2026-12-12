// Only the native llm_output hook writes these observations. Draft tool input
// supplies neither the model identity nor the member who originated the task.
export function recordOutput(db, runId, event, usage) {
  const route = event.resolvedRef || (event.provider && event.model && event.provider + '/' + event.model);
  if (!route) return;
  const last = event.lastAssistant;
  const model = last?.model && last.model !== event.model ? last.model :
    event.provider === 'rein-magpie' ? null : route;
  db.exec(`CREATE TABLE IF NOT EXISTS cmo_model_outputs (
    runId TEXT NOT NULL REFERENCES runs(runId), responseId TEXT, route TEXT NOT NULL,
    model TEXT, input INTEGER, cached INTEGER, output INTEGER, UNIQUE(runId,responseId)
  ) STRICT`);
  const inserted = db.prepare(`INSERT INTO cmo_model_outputs VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(runId,responseId) DO NOTHING`).run(runId, last?.responseId || null, route, model,
      usage?.input ?? null, usage?.cached ?? null, usage?.output ?? null);
  return inserted.changes === 1;
}

// llm_output carries one attempt's aggregate usage; a tool loop may make many
// provider calls within that attempt. Only the native call IDs count those calls.
export function recordModelCall(db, event) {
  db.exec(`CREATE TABLE IF NOT EXISTS cmo_model_calls (
    runId TEXT NOT NULL REFERENCES runs(runId), callId TEXT NOT NULL, route TEXT NOT NULL,
    PRIMARY KEY(runId,callId)
  ) STRICT`);
  db.prepare('INSERT INTO cmo_model_calls(runId,callId,route) VALUES (?,?,?) ON CONFLICT(runId,callId) DO NOTHING')
    .run(event.runId, event.callId, event.provider + '/' + event.model);
}

const hasTable = (db, name) => db?.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(name);

export function routeUsage(db) {
  const hasCalls = hasTable(db, 'cmo_model_calls');
  const routes = new Map();
  if (hasCalls) {
    for (const row of db.prepare('SELECT route, COUNT(*) AS calls FROM cmo_model_calls GROUP BY route').all()) {
      routes.set(row.route, { ...row, input: null, cached: null, output: null });
    }
  }
  if (hasTable(db, 'cmo_model_outputs')) {
    const missingCalls = hasCalls
      ? 'NOT EXISTS (SELECT 1 FROM cmo_model_calls c WHERE c.runId=o.runId AND c.route=o.route)' : '1';
    const rows = db.prepare(`SELECT route, COUNT(DISTINCT CASE WHEN ${missingCalls} THEN runId END) AS unmeteredRuns,
      CASE WHEN COUNT(input)=COUNT(*) THEN SUM(input) END AS input,
      CASE WHEN COUNT(cached)=COUNT(*) THEN SUM(cached) END AS cached,
      CASE WHEN COUNT(output)=COUNT(*) THEN SUM(output) END AS output
      FROM cmo_model_outputs o GROUP BY route`).all();
    for (const { route, unmeteredRuns, ...tokens } of rows) {
      routes.set(route, { route, calls: routes.get(route)?.calls ?? null, ...tokens,
        ...(unmeteredRuns ? { unmeteredRuns } : {}) });
    }
  }
  return [...routes.values()].sort((a, b) => a.route.localeCompare(b.route));
}

export function draftCredits(db, draftId) {
  const first = db.prepare('SELECT actor,edition FROM draft_versions WHERE draftId=? AND version=1').get(draftId);
  const origin = JSON.parse(first.edition).origin;
  const runId = origin?.runId ?? (first.actor.startsWith('cmo-run:') ? first.actor.slice(8) : null);
  const run = runId && db.prepare('SELECT actor FROM runs WHERE runId=?').get(runId);
  const models = hasTable(db, 'cmo_model_outputs') ? db.prepare(`SELECT DISTINCT o.model FROM draft_versions v
    JOIN cmo_model_outputs o ON o.runId = COALESCE(json_extract(v.edition, '$.origin.runId'),
      CASE WHEN v.actor LIKE 'cmo-run:%' THEN substr(v.actor,9) END)
    WHERE v.draftId=? AND o.model IS NOT NULL ORDER BY o.model`).all(draftId).map(row => row.model) : [];
  return { initiator: origin?.initiator ?? (run?.actor?.startsWith('slack:') ? run.actor : null),
    coAuthor: origin?.coAuthor ?? (run || first.actor === 'cmo-nori' ? 'CMO Nori' : null), models };
}

export function creditText(credit, slack = false, language = 'zh') {
  if (!credit) return language === 'en' ? 'Credits not recorded' : '署名未记录';
  const unknown = language === 'en' ? 'not recorded' : '未记录';
  let member = credit.initiator ?? unknown;
  const user = /^slack:[^:]+:([UW][A-Z0-9]+)$/.exec(member)?.[1];
  if (user) member = slack ? '<@' + user + '>' : user;
  if (language === 'en') return 'Requested by ' + member + ' · Co-author: ' + (credit.coAuthor ?? unknown) +
    ' · Model: ' + (credit.models.join(', ') || unknown);
  return '发起人：' + member + '；共同作者：' + (credit.coAuthor ?? '未记录') +
    '；使用模型：' + (credit.models.join('、') || '未记录');
}
