// Optional local integration checks. See Slack identity and AC08 in acceptance-evidence.md.
// Never accept a database URL or attach to a running cluster.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const backend = process.argv[2];
assert.ok(backend, 'Pass a local ReinProtocolFoundation checkout');
const identityOnly = process.argv[3] === '--identity-only';
assert.ok(process.argv.length === 3 || (identityOnly && process.argv.length === 4), 'Unexpected arguments');
const ref = '07615046aeef3bc49d04345df33ecf95477700f0';
const git = (...args) =>
  execFileSync('git', ['--no-replace-objects', '-C', backend, ...args], { encoding: 'utf8', timeout: 5000 });
const files = git('ls-tree', '-r', '--name-only', ref, 'supabase/migrations').trim().split('\n');
const migrations = [
  '20260924094436',
  '20260924095705',
  '20260927103000',
  '20260927110000',
  '20260929045543',
  '20260930120000',
  '20260930120500',
  '20260930140000',
  ...(identityOnly ? ['20261004013230'] : []),
  '20261005222536',
  ...(identityOnly ? ['20261105031221'] : []),
].map((prefix) => {
  const matches = files.filter((file) => file.includes('/' + prefix + '_'));
  assert.equal(matches.length, 1, prefix);
  return git('show', ref + ':' + matches[0]);
});

for (const key of Object.keys(process.env)) if (key.startsWith('PG')) delete process.env[key];
const { Client } = createRequire(import.meta.url)('pg');
const dir = mkdtempSync(resolve('.p'));
const clients = [];
async function connect() {
  const client = new Client({
    host: dir,
    port: 5577,
    user: 'fixture',
    database: 'postgres',
    connectionTimeoutMillis: 3000,
    statement_timeout: 5000,
  });
  clients.push(client);
  await client.connect();
  return client;
}

async function verifyIdentity(db) {
  const contact = crypto.randomUUID();
  const one = async (sql, args = []) => {
    const { rows } = await db.query(sql, args);
    assert.equal(rows.length, 1);
    return rows[0];
  };
  async function check(status, workspace = 'W') {
    const linked = status === 'resolved';
    assert.deepEqual(await one("select * from dev_rein_resolve_platform_contact('slack',$1,'U')", [workspace]), {
      status, contact_id: linked ? contact : null, is_active_contributor: linked, is_director: false,
    });
  }
  await check('identity_not_linked');
  await db.query(`
    insert into dev_community_contacts(id) values ('${contact}');
    insert into dev_contributors(contact_id,status) values ('${contact}','active');
    insert into dev_contact_identities values ('${contact}','email','demo@example.invalid');
    insert into dev_rein_link_sessions(platform,platform_workspace_id,platform_user_id,
      platform_channel_id,session_token_hash,expires_at)
      values ('slack','W','U','C','session',now()+interval '1 hour');
  `);
  // Run the code issuance RPC only. No mail provider, website or network.
  const issued = await one(`select * from dev_rein_issue_link_email_binding_code(
    'session','demo@example.invalid',encode(digest('demo@example.invalid','sha256'),'hex'),
    'd***','receipt','code',now()+interval '5 minutes','ip',5,5)`);
  assert.equal(issued.ok, true);
  const complete = workspace => one(`select * from dev_rein_complete_platform_link(
    'session','code',interval '1 day','slack',$1,'U','agent')`, [workspace]);
  assert.equal((await complete('OTHER')).reason, 'binding_tuple_mismatch');
  await check('identity_not_linked');
  assert.equal((await complete('W')).reason, 'linked');
  await check('resolved');
  await check('identity_not_linked', 'OTHER');
  await db.query(`update dev_rein_platform_links set verified_at=now()-interval '2 hours',
    validity_expires_at=now()-interval '1 hour' where contact_id=$1`, [contact]);
  await check('identity_expired');
  await db.query(`update dev_rein_platform_links set status='revoked',revoked_at=now(),
    revoked_by='fixture',validity_expires_at=now()+interval '1 hour' where contact_id=$1`, [contact]);
  await check('identity_revoked');
  console.log('Unlinked, workspace mismatch, completion, expiry and revocation verified locally.');
}

async function verify() {
  const db = await connect();
  await db.query(
    'create role anon; create role authenticated; create role service_role; create extension pgcrypto',
  );
  // Minimal dependencies of the migration set. Only dev_* receives synthetic rows.
  for (const p of ['dev_', 'prod_'])
    await db.query(`
      create table ${p}community_contacts(id uuid primary key,deleted_at timestamptz);
      create table ${p}contributors(id uuid primary key default gen_random_uuid(),contact_id uuid,status text);
      create table ${p}people(id uuid primary key default gen_random_uuid(),contact_id uuid,contributor_id uuid,person_type text);
      `);
  if (identityOnly) {
    for (const p of ['dev_', 'prod_']) {
      await db.query(`
        create table ${p}contact_identities(contact_id uuid,identity_kind text,normalized_value text);
        create table ${p}admin_audit_log(actor_type text,actor_id text,action text,entity_type text,entity_id uuid,details jsonb);
      `);
    }
  }
  for (const sql of migrations) await db.query(sql);
  if (identityOnly) return verifyIdentity(db);
  const proposer = crypto.randomUUID();
  await db.query(`
      insert into dev_community_contacts(id) values ('${proposer}');
      insert into dev_contributors(contact_id,status) values ('${proposer}','active');
      insert into dev_rein_fund_snapshots(currency, available_minor, recorded_by) values ('USD',1000,'fixture');
      insert into dev_rein_vote_types(vote_type,max_candidates,max_approvals_per_voter) values ('fixture',1,1);
      insert into dev_rein_service_callers(caller_id,label,credential_hash,scopes,platform_allowlist,channel_allowlist,created_by,status)
      values ('fixture','fixture','synthetic',array['governance.poll.finalize'],'[{"platform":"slack","workspace_id":"W"}]','["C"]','fixture','enabled');
      `);
  const funds = async () => (await db.query('select * from dev_rein_fund_snapshots')).rows;
  const initial = await funds();
  assert.equal(initial[0].available_minor, 1000);
  const rounds = [];
  for (const n of [1, 2]) {
    const [actor, proposal, poll] = Array.from({ length: 3 }, () => crypto.randomUUID());
    await db.query(`
      insert into dev_community_contacts(id) values ('${actor}');
      insert into dev_people(contact_id,person_type) values ('${actor}','director');
      insert into dev_rein_platform_links(platform,platform_workspace_id,platform_user_id,platform_channel_id,contact_id,status,validity_expires_at,verified_at,verified_by)
      values ('slack','W','U${n}','C','${actor}','verified',now()+interval '1 day',now(),'fixture');
      insert into dev_rein_ingress_assertions(assertion_token_hash,caller_id,platform,platform_workspace_id,platform_user_id,platform_channel_id,event_id,source,payload_digest,expires_at)
      values ('proof${n}','fixture','slack','W','U${n}','C','E${n}','relay','fixture${n}',now()+interval '1 hour');
      insert into dev_rein_proposals(id,proposer_contact_id,title,vote_type,requested_minor,currency)
      values ('${proposal}','${proposer}','Activity ${n}','fixture',600,'USD');
      insert into dev_rein_polls(id,creator_contact_id,title,vote_type,candidate_proposal_ids,opens_at,closes_at)
      values ('${poll}','${actor}','Round ${n}','fixture',array['${proposal}']::uuid[],now()-interval '1 minute',now()+interval '1 second');
      insert into dev_rein_ballots(poll_id,voter_contact_id,approved_proposal_ids) values ('${poll}','${actor}',array['${proposal}']::uuid[]);
      `);
    const client = await connect();
    const finalize = async () => {
      const {
        rows: [{ result }],
      } = await client.query("select dev_rein_guarded_write('finalize_poll',$1,'fixture',$2,$3) as result", [
        'proof' + n,
        actor,
        { poll_id: poll, actor_contact_id: actor },
      ]);
      assert.equal(result.ok, true, JSON.stringify(result));
      assert.equal(result.rows[0].winning_proposal_id, proposal);
      return result.rows[0].repeated;
    };
    rounds.push({ client, finalize });
  }
  const polls = async () =>
    (
      await db.query(
        'select id,candidate_proposal_ids,candidate_limit,max_approvals_per_voter,opens_at,closes_at from dev_rein_polls order by id',
      )
    ).rows;
  const opened = await polls();
  await db.query('update dev_rein_vote_types set max_candidates=2,max_approvals_per_voter=2');
  for (const field of [
    "opens_at=opens_at-interval '1 day'",
    "closes_at=closes_at+interval '1 day'",
    'candidate_limit=2',
    'max_approvals_per_voter=2',
    'candidate_proposal_ids=array[gen_random_uuid()]',
  ]) {
    await assert.rejects(db.query('update dev_rein_polls set ' + field), { code: '23001' });
  }
  await db.query(
    'select pg_sleep(greatest(0,extract(epoch from max(closes_at)-clock_timestamp()))) from dev_rein_polls',
  );
  // Both RPCs must finish before either transaction can commit.
  // A third connection still sees both polls open at that point.
  const both = (fn) => Promise.all(rounds.map(fn));
  await both(({ client }) => client.query('begin; set local role service_role'));
  assert.deepEqual(await both(({ finalize }) => finalize()), [false, false]);
  assert.equal((await db.query("select * from dev_rein_polls where status='open'")).rowCount, 2);
  await both(({ client }) => client.query('commit'));
  await both(({ client }) => client.query('set role service_role'));
  assert.deepEqual(await both(({ finalize }) => finalize()), [true, true]);
  const result = (await db.query('select status,requested_minor,currency from dev_rein_proposals')).rows;
  assert.deepEqual(result, Array(2).fill({ status: 'selected', requested_minor: 600, currency: 'USD' }));
  assert.deepEqual(await polls(), opened);
  assert.deepEqual(await funds(), initial);
  console.log(
    'Two concurrent selections (600 + 600), snapshot unchanged (1000), retries stable. No reservation tested.',
  );
}

const ctl = (...args) => execFileSync('pg_ctl', ['-D', dir, '-t', '10', ...args], { timeout: 15000 });
let attempted = false;
try {
  assert.ok(
    Buffer.byteLength(dir + '/.s.PGSQL.5577') < 104,
    'Run from a shorter path for the private socket',
  );
  execFileSync('initdb', ['-D', dir, '-U', 'fixture', '-A', 'trust', '--no-locale', '-E', 'UTF8'], {
    timeout: 30000,
  });
  attempted = true;
  ctl('-l', dir + '/server.log', '-o', '-c listen_addresses= -c unix_socket_directories=. -p 5577', 'start');
  await verify();
} finally {
  await Promise.allSettled(clients.map((client) => client.end()));
  // Leave the directory for inspection if shutdown cannot be confirmed.
  if (attempted) ctl('-m', 'fast', 'stop');
  rmSync(dir, { recursive: true });
}
