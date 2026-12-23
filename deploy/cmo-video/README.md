# Video research for CMO Nori

This optional host timer is independent of X growth. Use the existing no-card
[API Direct free account](https://apidirect.io/docs/pricing), with no paid
add-ons. Do not share these endpoint budgets with other clients. No X endpoint,
account login, arbitrary URL fetch, model credential or publishing path exists
in the video service.

Every hour at minute 10 Los Angeles time, check the local ledger. At or after
07:10 collect one page each of news, Reddit and YouTube. Mondays and Fridays
add one YouTube search and two each on LinkedIn and Substack. Four recent
results per source at most enter the video brief. All content is untrusted.
No outreach or reply-target research. The human creator owns every script.

Only the verified owner in the configured Slack marketing channel can send
`@Nori 视频已发布 https://youtu.be/abcdefghijk` (replace the example ID).
Include only one YouTube video. Repeated links retain the original clock.
Record public views at 24, 72, 168 and 336 hours from registration, comments
at 72 and 168 hours and daily public subscriber snapshots from the most
recently observed channel for up to 30 days. Record sample time separately
from platform publication time. Skip missed two-hour windows. Treat missing
data as unknown and public subscriber figures as rounded. Request Studio,
Bilibili and X metrics from the creator. No automatic upload or verification.

Reserve each single page before I/O. Caps per UTC month are 32 per news,
Reddit and channel endpoint, 42 YouTube search, 20 each for LinkedIn, Substack
and comments, 40 video details. Preserve budget.sqlite across deployments.
A failed attempt consumes its slot. Journal codes omit response data. On
credentials or rate errors check the provider dashboard and stop the timer
if unresolved. Raw responses and commenter identities are never persisted.

## Installation

Back up the queue, cron definitions, bindings and private workspace. Use
the existing nori-cmo-editor service user, operations group and root-only
credential from the growth deployment. Install collect.py under
/opt/nori-cmo-video and both units under /etc/systemd/system (root, 0644).
Verify with systemd-analyze, reload, then enable and start nori-cmo-video.timer.
To collect today's research early set NORI_VIDEO_COMMISSION_DAY to today's
Los Angeles ISO date in a temporary service drop-in, start the service once,
remove the drop-in and reload. This consumes today's scheduled slots.
Inspect journal status and video_digest without printing source text.
Use native cron.update with expectedConfigRevision to refresh the existing
cmo-nori-video message and schedule from videoSchedule and add the registration
instruction to cmo-video-reminder-publish. Preserve delivery routes, existing
job IDs, production reminders and weekly review. Do not add a second job.
No installation test should send an extra Slack message.

Rollback by disabling the video timer and restoring only the changed native
job fields and private guidance. Preserve registration and allowance history.
The video brief ignores digests older than 26 hours.
