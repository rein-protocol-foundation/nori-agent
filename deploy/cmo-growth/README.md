# Daily growth observation

The isolated service requests the public profile for @reinfoundation from
[API Direct](https://apidirect.io/docs/twitter-user). The endpoint includes
50 free requests per UTC month. Use a dedicated account with no payment
method, credit purchase or auto-recharge. One GET per Los Angeles date
fits the allowance, even across month boundaries. Do not share the key or
use the provider's playground on this account.

The timer fires at 11:20 America/Los_Angeles without backfill. The service
uses Python's standard library. It has no access to browser profiles and
never calls X, follows redirects, retries or falls back to twitter-cli.
Only store counts after both the numeric account ID and handle match.
The daily 11:30 review and Friday review read stored status section=metrics.
No agent, receipt, discovery or publication path can run collection.

## Operator deployment

1. Confirm authorization, the bound account and no editorial pause. Back up the
   queue and ledger with SQLite backup, plus the private instructions, job
   configuration and unit files. Stop the growth timer during installation.
   Keep the publisher disabled and its start block intact.
2. Install collect.py under /opt/nori-cmo-growth and the units under
   /etc/systemd/system, root-owned and read-only to the service. Keep the
   confirmed numeric NORI_GROWTH_ACCOUNT in /etc/nori-cmo-growth.env. Store
   the raw API Direct key alone in /etc/nori-cmo-growth.key. Both files must
   be root-owned mode 0600. Only the service receives the key via systemd
   LoadCredential. Never put it in arguments, logs or the agent workspace.
3. Run systemd-analyze verify on both units, reload systemd and enable only
   nori-cmo-growth.timer. Confirm its next firing and the publisher state.
   For an explicitly authorized installation check, a temporary copy of the
   service can set NORI_GROWTH_COMMISSION_DAY to today's Los Angeles date
   (YYYY-MM-DD) and allow one manual start. Remove the copy immediately.
   It uses the same ledger, so the regular run skips that date. Never set
   this variable on the recurring service. Check the service exit state,
   ledger, account_growth and CMO metrics. An empty sample means unknown.
4. Failures consume the date and block later attempts. Inspect the service
   journal for HTTP status, credential, transport, validation or local error
   codes. After owner review, mark only that failed row reviewed in the
   separate /var/lib/nori-cmo-growth/budget.sqlite ledger. Never delete
   rows, retry that day or reset this ledger when restoring the queue.
   To suspend or roll back, stop and disable the timer, preserve both
   databases and revoke the key. Never reactivate the legacy CLI.

## Independent Slack alerts

Install the matching deploy/nori-cron-monitor.py on the monitor host after
backing up its script and config. Set the optional growthFirstDay in the
private monitor config to the first scheduled Los Angeles date (YYYY-MM-DD).
Verify the existing nori-cron-monitor.timer and its Slack destination.
The monitor reads the local allowance and editorial databases read-only.
It never invokes the collector. At the first scan from 11:22 local time,
a blocked, missing or unconfirmed sample opens one incident. Zero followers
is valid. The first confirmed sample closes it. A monitor outage is replayed
one date per scan. Slack delivery retries use the separate growth.json
outbox in the monitor state directory. Preserve that file across upgrades.
When intentionally retiring collection, remove growthFirstDay as well.
