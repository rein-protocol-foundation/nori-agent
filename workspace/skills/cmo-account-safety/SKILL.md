---
name: cmo-account-safety
description: Use before requesting authenticated social account reads, lead collection, measurement, publishing, receipt checks or recovery after a lock, login error or rate limit.
---

# Protect the account

## Decide whether a request is needed

1. Inspect editorial status first. Check the bound account, pause reason, latest import,
   relevant post IDs, pending receipts and due measurement windows. Report missing data
   as unknown. A binding, a working browser and an empty queue tell you nothing definitive
   about the current host session.
2. Reuse imported posts, receipts and source evidence. Combine duplicate requests for the
   same account, query or post across assignments. Discovery and measurement jobs inspect
   stored data. Never refresh each post to prepare a report, poll for a new lead, or replay
   missed jobs in a burst.
3. Coordinate one authorized caller per account through the designated host.
   Use only platform-permitted interfaces. X prohibits non-API automation. Flag incompatible
   tooling to the operator before scheduling it. Never use web fetch or switch clients,
   accounts, networks or sessions to bypass restrictions. Keep existing delegation boundaries.
4. Check for an existing collector or pending operation before requesting any live work.
   The X collector requests at most ten results and skips scans for an hour after a
   successful automatic import. These are local bounds, not a platform guarantee.
   A failed scan may leave no import timestamp. Never use that gap to justify a retry.
   Keep required identity, approval and receipt checks for each authorized transaction.

## Stop and recover

- At the first 401, 403, authentication failure, account warning, identity mismatch,
  verification challenge or 429, stop further reads and writes for that account. Tell Main
  and the authorized operator to pause any active worker. Verify the pause in host status
  before claiming it. Continue offline drafting only. Respect Retry-After and any longer
  platform restriction. Never retry a failed login for diagnosis or poll to see
  whether a lock has cleared.
- For an uncertain send, preserve the pending receipt. Reconcile through the host after
  recovery. Never send again to test access.
- Inspect local configuration and service records offline. After the owner resolves a
  challenge or the rate limit clears, coordinate one read-only host identity check. Compare
  the numeric ID to the binding. Stop on failure or mismatch. Only the authorized operator
  can resume with a recorded reason. A successful identity check grants no send approval.

## Report evidence

Record the time and zone, operation, observed result, attempt count and last success.
Distinguish scheduled jobs, CLI invocations and HTTP requests. One invocation can issue
multiple requests. Repeated failed identity checks are reason to stop, even when no posts
were fetched. Do not infer a trigger from timing alone. Omit credentials, cookies, raw
responses and private content.

## References

- [X automation rules](https://help.x.com/en/rules-and-policies/x-automation)
- [X account locks and limits](https://help.x.com/en/managing-your-account/locked-and-limited-accounts)
