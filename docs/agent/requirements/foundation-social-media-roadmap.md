# Rein Protocol Foundation social media roadmap

[简体中文](foundation-social-media-roadmap-zh.md)

**90-day objective.** Help people discover Rein’s work on AI agent safety and give them a reason to participate again. Nori runs the Foundation’s X account. Each post gives readers one useful next step. A developer can inspect a test on GitHub, a reader interested in AI can find an upcoming talk through a published event page, and a returning contributor can explore membership through the Foundation website. The [community roadmap](foundation-community-roadmap.md) covers the wider program. This plan covers social media operations under [product requirement R28](PRD-agent-community-operations.md).

## Milestones

| When | What Nori does | How we know it worked |
| --- | --- | --- |
| Week 1 | Connect the Foundation account with `twitter-cli`. Check its account ID with `twitter whoami`, publish one original post, then read back its author and text using the returned post ID. Update the bio and pin a clear invitation. Record starting follower and participant counts. | One verified Foundation post URL and a working path from the pinned post to the current case or event. [CLI documentation](https://github.com/public-clis/twitter-cli) |
| Weeks 2–4 | Cover one question each week in three original posts. Introduce the case, show a result or diagram, then invite a specific contribution. Follow up where readers raise substantive questions. | Three weeks of posts with source links. The first monthly review identifies which posts brought in outside questions, contributions or registrations. |
| Month 2 | Invite a researcher, founder or practitioner to talk about their work. Announce the talk once the guest and time are confirmed. Share relevant material with the guest’s permission. | A record of events held, material cleared for publication and how participants heard about each event. |
| Month 3 | Make the strongest topic a recurring series. Invite a returning participant to demonstrate their work. If registrations and partner feedback point to LinkedIn, run a four-week pilot there. Otherwise keep the series on X and GitHub. | At day 90, report repeat participation, external references to Rein and contributions initiated by members. Record the channel decision and its evidence. |

## First month's editorial calendar

1. **When does Nori actually submit a proposal?** Show the three steps from the published rehearsal with test identities. Preparing the proposal wrote nothing, confirmation created one record, and the team verified it through channel history. Invite readers to identify where their organization would want a person involved. [Governance rehearsal, case 4](../../archive/agent/governance-acceptance-2026-09-28.md#case-verdicts)
2. **What should we test next?** Choose one documented behavior. Open a focused GitHub issue and invite developers to suggest one missing test case.
3. **Where has AI helped you in your work?** Invite readers to share a specific example, such as using Codex to understand unfamiliar code. Invite those who want to go into more detail to give a talk.
4. **What changed after people responded?** Credit contributions with permission, link the resulting work, and invite one participant to help present the next case.

## Scheduled work

Suggested times are in Los Angeles local time. Nori owns each job. The Foundation sets the scope for routine publication once, including public project updates, tutorials and confirmed events. The founder makes introductions and decides on partnerships, spending and organizational positions.

| Job and local schedule | Goal and selection rule | Task and output | Expected effect and how to check it |
| --- | --- | --- | --- |
| Watchlist scan · every hour at :10 | Join timely AI safety conversations where Rein has first-hand evidence. | Read new posts since the last successful scan, including quoted context. Match one specific claim to one public Rein case. Queue the strongest match with a draft, source and original URL for the account editor. | Shorter time from a relevant post to a useful reply. Track that interval and how many published replies start a substantive exchange. |
| Conversation follow-up · daily 09:00 | Turn interest into participation. Prioritize unanswered questions about a published case. | Read new replies on Rein posts and threads the account joined. Answer from the source or route an open technical question to GitHub. Link the result back to the thread. | More questions get resolved and readers can contribute. Count answered questions and contributions traceable to those conversations. |
| Editorial planning · Monday 09:30 | Make one piece of Rein’s work understandable and inspectable each week. | Pick a public result that answers a reader question. Prepare three originals around it: the problem, a demonstration and an invitation. Give each a source, a destination and one reader action. | Learn which angle draws people into the case. Compare case visits and contributions by post. |
| Original publication · Monday, Wednesday and Friday 12:00 | Put the weekly sequence in front of readers while its evidence and invitation are current. | Check the source and destination, publish the due item, then read back its author and text. Store the post URL against the queue item. If delivery is uncertain, reconcile against the account timeline before retrying. | Readers get a working next step. Count verified posts against due items and record duplicate or outdated posts. |
| Event reminders · daily 10:00 during an active campaign | Help interested readers attend a confirmed event. | Check the event page for changes. Queue one reminder 48 hours before the event with the time, how to attend and a registration link when applicable. Replace the next invitation slot if it overlaps. Cancel reminders for closed or cancelled events. | Measure registrations from that link and attendance where the organizer can attribute it. |
| Post measurement · daily 15:00 | Compare original posts and contextual replies at similar ages. | Take one snapshot after 24 hours and another after seven days for each publication. Record available impressions, clicks and substantive responses with the post URL. | See which topics sustain attention after the first day. Compare like formats and record missing figures as unknown. |
| Weekly review · Friday 16:00 | Spend the next week on the topic or partner most likely to bring readers back. | Combine post snapshots, GitHub contributions and event referrals. Select one change to the topic, invitation or distribution partner. Write down what result would justify keeping it. | Track external and returning participants week over week. Check the previous change before choosing the next one. |

**Rollout.** In week 1, connect the account, verify one real publication, exercise the watchlist and measure the baseline. Enable the weekly sequence in week 2. Activate event reminders when the first event has a published date and attendance details. At day 30, use the first four reports to choose the month 2 partner topic. Treat growth as an outcome to measure. A successful job run establishes only that its task executed.

## Joining AI safety conversations on X

Start with Elon Musk (`@elonmusk`) and Sam Altman (`@sama`). Add “The Real” once the Foundation supplies the exact profile URL. When a researcher or practitioner repeatedly contributes relevant work, add that account to the watchlist too.

Read the original post and anything it quotes before attributing a view to the author. Pick out one point about agent permissions, human oversight, evaluation or accountability. Find one public Rein result that speaks to that point. Queue the original URL, a short reply in the thread’s language and the supporting source. Skip the reply when Rein has nothing specific to add.

Answer the point in the first sentence. Use plain language, a concrete detail and, when useful, one link. Speak in the Foundation’s voice. For posts from watchlist accounts, Nori prepares the reply promptly and the account editor posts it under the original. Nori records the reply URL and checks the conversation on its next pass. [X reply rules](https://help.x.com/en/rules-and-policies/x-automation)

**Example.** If a post asks where a human should step in before an agent acts, a reply could read:

> We tried putting the confirmation right before the first write. In our test, Nori could draft a proposal, but it only saved it when the person confirmed. Where would you put that step?

The example draws on a development rehearsal. It does not attribute a statement to anyone on the watchlist. [Published test result](../../archive/agent/governance-acceptance-2026-09-28.md#case-verdicts)

## Weekly measures and decisions

| Measure | What to record |
| --- | --- |
| Reach | Record impressions for original posts and replies where available. Impressions count views and can include repeat viewers. |
| Case visits | Record link clicks or referred visits to the case or event page, naming the metric and source consistently. |
| Outside participants | Count distinct external people who asked a substantive question, contributed a case or attended an event. Track subscriptions and confirmed memberships separately. |
| Returning participants | Count people who participated again on a later day. Include a short example of what brought someone back when known. |

Mark unavailable figures as unknown. When reach grows but visits lag, change the opening or the topic. When visits grow but participation lags, offer something a newcomer can do in ten minutes. When a partner repeatedly brings people back, invite that partner to co-host the next case.
