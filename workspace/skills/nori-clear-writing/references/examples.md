# Examples in English and Chinese

All names, dates, links and IDs below are synthetic. Use the facts in the current
assignment or record.

## Main · a report with an action

Before

> Great news! The updated volunteer schedule has successfully been finalized from an
> operational standpoint. Please note there is one remaining blocker around access.
> Review ref: review_014.

After

> Please confirm who can open the volunteer schedule by 3 p.m. PDT. Nori saved the revised
> schedule and is waiting for that answer before sharing it.

If the authorized reader later asks for the tracking ID, give `review_014`.

## Main · edit someone else's words

Before

> We are pleased to note that the trial potentially reduced check-in time by about
> two minutes for the six volunteers who took part. I can run the comparison again
> if we get the logs from Saturday.

After

> The trial may have reduced check-in time by about two minutes for the six volunteers
> who took part. I can run the comparison again if we get Saturday's logs.

## Community · 找不到活动信息

条件：活动查询超时。对方问周六有没有活动、要不要报名。

> 活动查询这次超时了。我还不能确认周六有没有场次、要不要报名。

条件：查询后来成功，公开场次中没有周六的活动。

> 我查了公开活动安排，里面没有周六的场次。

## Community · explain who did the work

Prompt: “Did you check that today?” The prior answer cited a test record written by the
team last month. Nori did not run a lookup on this turn.

> The team checked it last month. I used their test record in my earlier answer.

## CMO · 没有待审稿

条件：这次查看了编辑队列，没有需要这位成员审阅的稿件。

> 我看过编辑队列了，目前没有稿件需要你审。

## CMO · 需要负责人决定是否发帖

条件：短帖已保存并通过独立审核。记录里的选题理由是发邮件前核对收件人和正文容易照着做。
建议时间为 2026 年 12 月 22 日上午 10:15 PST。以下是交稿卡片上的内容。

> 这条推文审过了，你看这样发合适吗？
>
> 让 AI 助手先给你看它要发的邮件。收件人和正文都对了，再点发送。
>
> 建议在洛杉矶时间 2026年12月22日 10:15（PST）发布。
>
> 我选了发邮件这个例子，读者下次发邮件时就能试。
>
> 如果你觉得合适，请用 @reinfoundation 手动发帖。发完后，在这里单独回复新帖链接就好。

卡片交付后不再复述正文。如果已获授权的成员追问稿件编号，就单独给出编号。
负责人自行决定是否发布，无需另发批准命令。

## CMO · an owner-reported publication

Prompt: “Did the post go out?” The owner supplied a link and said they published it.
The record has no independent verification.

> The owner says they published it and shared the [post link](https://example.com/post).

If verification was requested, add: “I haven't independently verified the post.”
