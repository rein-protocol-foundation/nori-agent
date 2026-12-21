# Daily growth observation

Optional host-only service for the single Foundation account. The owner authorizes
only an account growth observation. The public CLI executable stays mode 000.
Do not install this as a model tool or grant the gateway access to the editor profile.
The daily 11:30 metrics review and Friday review use stored status section=metrics.
No account check runs on status, receipt, discovery or publication paths.

The isolated timer fires at 11:20 America/Los_Angeles, without backfill.
One attempt per Los Angeles calendar date, including failures. The pinned
twitter-cli 0.9.0 entry point starts its signed-in profile command. The pinned
curl-cffi 0.17.1 transport gate permits only its initial self-account GET, without
redirects or retries, then terminates the command before initialization or
fallback. Verify both the bound ID and handle before retaining public counts.
A missing follower count, warning, failed request, kill or ambiguous result
leaves collection blocked. This unofficial path still carries lock risk.
If the initial endpoint does not supply counts, leave it blocked. Do not
automatically expand scope. No post analytics, search or writes to X.

## Operator deployment

1. Confirm approval, the bound account and no editorial pause. Keep prior
   publisher units disabled and the service start block intact. Back up the
   queue, private instructions, job configuration and existing unit files.
2. Install collect.py under /opt/nori-cmo-growth and both unit files under
   /etc/systemd/system, root-owned and read-only to the service. In a root-only
   /etc/nori-cmo-growth.env pin NORI_GROWTH_ACCOUNT to the confirmed numeric
   ID. Never copy login data into configuration. Confirm the installed versions
   offline with a simulated transport. Run systemd-analyze verify on the units.
3. Reload systemd and enable only nori-cmo-growth.timer. Confirm its next
   firing and the state of the separate publisher. Do not smoke test live.
   Check the timer, service exit state and latest account_growth day and counts
   after the first scheduled run. An empty observation means unknown.
4. To suspend or roll back, stop and disable the growth timer. Preserve both
   the private /var/lib/nori-cmo-growth/budget.sqlite and editorial history.
   A blocked attempt requires owner review before an operator can mark that
   single ledger row reviewed. Preserve the day key, never delete rows or
   retry the same day. Restoring the editorial queue must never reset the
   independent allowance. Revalidate transport behavior before any upgrade.
