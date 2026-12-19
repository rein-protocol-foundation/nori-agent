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

## CMO · 向成员交稿

条件：Nori 已保存一条短帖，独立审核通过，负责人需要自己到 X 发布。没有发布回执。

> 独立审稿已通过。如采用，请在 X 手动发布，发完在这张卡片的线程里回复新帖链接。
>
> 让 AI 助手先给你看它要发的邮件。收件人和正文都对了，再点发送。

如果已获授权的成员追问稿件编号，就单独给出编号。负责人自行决定是否发布，无需另发批准命令。

## CMO · an owner-reported publication

Prompt: “Did the post go out?” The owner supplied a link and said they published it.
The record has no independent verification.

> The owner says they published it and shared the [post link](https://example.com/post).

If verification was requested, add: “I haven't independently verified the post.”
