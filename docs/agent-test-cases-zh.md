# Rein Agent MVP 十个 Slack 演练案例

这些案例对应**已确认的 MVP 纵向切片**：Slack 身份解析（邮箱匹配） → Contributor 提案 → Board 只投赞成票的批准投票与结果 → 只读资金快照。范围与延后项见[决策登记册](decisions.md)，逐项证据见 [AC01–AC20 验收矩阵](p0-acceptance-matrix.md)。

**当前一律为合成演练，不是上线验收。** 所有帐号、频道、提案、金额与投票都是虚构数据；尚未接入组织自身的生产 Slack 工作区，也**没有任何数据库迁移应用到线上（prod）环境**。测试配置指向专用测试工作区 `[redacted-channel-or-user]`；两个测试频道已有真实 Slack 消息与 Agent 回复，`runtime/mvp-test-log.md` 按案例记录消息、工具结果和 `dev_*` 数据库证据。姊妹仓库的两个迁移已在合成 `dev_*` 表集应用，prod 侧仍为空表。D13 邮箱身份路径尚未完成实机验证，多个案例的用户可见验收仍有缺口；逐项结果以本文件和验收矩阵为准，不将合成演练视为发布通过。

**工具只把结果返回到调用它的那一轮，不自动回帖。** 每个案例的「工具 / 数据库」断言才是当前**已实现能力**，可以在合成演练里逐项复核；「用户可见」一栏描述 Agent 应如何用自然语言回应，属于验收目标而不是既成事实。

## 阅读方式

每条案例分三块：

- **对话**：合成帐号在提案频道或 Board 频道的自然语言往返，包含追问与后续轮次。
- **用户可见**：Agent 回应里应出现的内容（期望行为，含尚未实现的引导）。
- **工具 / 数据库**：工具返回字段与数据库写入结果（已实现能力，可被合成演练复核）。

技术前提（单工作区、频道、迁移、播种、`mvp` 配置块、记录口径与数据库对象速查）移到了[附录 A](#附录-a运维与技术前提)，让 Contributor 侧提示保持日常语气。规则口径与代码路径的依据是 [决策登记册](decisions.md)（D04、D05、D06、D08、D09、D10、D11、D13）与 [AC01–AC20 验收矩阵](p0-acceptance-matrix.md)。

身份解析按 D13：Agent 取发送者的**当前 Slack 资料邮箱**，比对唯一一条 `<env>_contact_identities` 记录，联系人与当前角色在每次请求重新推导，不落库新关联；保留的关联行只作撤销或冲突否决。下文说某人「身份已解析」，指的就是这种邮箱匹配成立，而不是「有一条人工建的关联行」。

## 1. Slack 邮箱对不上（或没有邮箱）的新人问「怎么提案」（AC01）

- **准备**：`guest-1` 是正常受邀加入的人，提案频道已批准；但他的 Slack 资料邮箱隐藏或缺失，或该邮箱在 `<env>_contact_identities` 里对不上唯一一行（没有对应行，或同一邮箱对应多行）。这是**身份未解析**的情形，不是「已有人替他建好关联、只差连上」的普通状态。
- **对话**：
  - 用户：`@Agent 你好，我刚进社群，下周想办个读书会，要怎么才能正式提一个提案？`
  - Agent（期望）：说明 Agent 无法从 Slack 资料邮箱确认他的社群身份（邮箱缺失、隐藏，或对不上唯一一条社群邮箱记录），所以还不能以本人社群记录提交；给出人工下一步——请人核对或补齐邮箱与社群记录的对应关系——但不替他提交。
- **用户可见**：给出「先由人核对邮箱与社群记录的对应关系 → 再在提案频道提交」的下一步；不声称已经提交或已经立项，也不把邮箱对不上说成「已受理、只差一步关联」。
- **工具 / 数据库**：
  - 身份解析按 D13 **失败关闭**：资料邮箱缺失、隐藏、对不上任何行、命中多行，或命中的记录没有可用联系人时，都不解析出联系人与角色；`rein_mvp_my_status` 不给出可用的联系人／角色。
  - **原因码随实现而定**（历史记录里出现过 `identity_link_required`，那只是当时的返回值）：现在的工具状态会把 `proposalToolsEnabled` 与一个永远为 `false` 的 `formalProposalActionsEnabled` 一并报出，但它们只对应已退役的本地提案工具，**既不是 MVP 提交被拒的原因，也不是可用性依据**，不要据此对提问者宣布某项操作被封锁。
  - **读取故障与「未关联」分开报**：当社群记录本身**读不出来**（数据库/提供方故障，解析状态为 `unavailable`）时，凡是要先判定已解析身份的 MVP 读写工具一律以 `identity_check_unavailable` 失败关闭，而不报成 `identity_link_required` 或 `board_membership_required`；两者都失败关闭、都不披露成员状态或角色，但故障不会被读成「你的身份未关联」。只读自述工具 `rein_mvp_my_status` 不失败关闭，而是如实回报 `status: 'unavailable'`。真未关联／已撤销仍报原有的关联／角色码。
- **缺口**：D13 的邮箱解析（`users.info` 加 `users:read`／`users:read.email` 两个 Bot scope）**已在本地代码与测试中就绪，但默认关闭**（`mvp.identityEmailMatch` 默认 `disabled`），scope 与 Bot token 均未安装／未配置，未启用时现有实现仍按关联表解析；因此本条既是「身份未解析即失败关闭」的期望行为，也是当前验收缺口，见[验收缺口](#验收缺口)。「怎么才能提案」的分步对话引导同样只有 `workspace/AGENTS.md` 的持久原则引导，尚无确定性流程，也未在生产工作区验证过。

## 2. 已关联但非有效 Contributor 想提案（AC01、AC04）

- **准备**：`member-2` 的 Slack 资料邮箱能对上唯一一条 `<env>_contact_identities` 记录，但对应 Contributor 行状态为 `inactive`，或根本没有 Contributor 行。
- **对话**：
  - 用户：`@Agent 帮我提交一个工作坊提案吧，预算 165 美元，用来买材料。`
  - Agent（期望）：说明正式提交需要当前有效的 Contributor 记录，你目前不满足；可以帮你联系管理员确认状态。
- **用户可见**：说明被拒的原因与人工下一步；不因为金额小就绕过 Board，也不声称已受理。
- **工具 / 数据库**：
  - `rein_mvp_proposal_submit` 返回 `ok = false`、`error = 'contributor_status_required'`。
  - `rein_mvp_proposals` 不新增行；Agent 不自行批准、不预留、不付款。

## 3. 有效 Contributor 想法很模糊，Agent 追问缺的字段（AC02）

- **准备**：`lead-1` 已关联到 `contact-A`，且 `contact-A` 在 `contributors` 中为 `active`；提案频道已批准。
- **对话**：
  - 用户：`@Agent 我想搞个社区分享会，大概五十人，别的地方还没想好，能帮我提吗？`
  - Agent（期望）：先把缺的字段一次问清——提案类型、标题、预计金额与币种、大致时间——这一轮先不提交。
  - 用户：`预算大概 300 美元吧，标题就叫「九月社区分享会」。`
  - Agent（期望）：确认提案类型（由运营配置的投票类型决定），补齐后再提交。
- **用户可见**：追问缺哪些字段、为什么现在还不能提交；不编造金额、币种或时间。
- **工具 / 数据库**：
  - 在 `title`、`voteType` 且 `requestedMinor`+`currency` 成对出现之前，**不调用** `rein_mvp_proposal_submit`，`rein_mvp_proposals` 不新增行。
  - 字段齐全后才提交；金额与币种必须同时为空或同时存在（见案例 4）。
- **已实现的结构化支撑：只读的 `rein_mvp_proposal_collect`。** 它把这一轮的追问变成确定性调用：接受提案人**已经说过**的字段（`title`／`summary`／`voteType`／`requestedMinor`＋`currency`／`approximateWhen`）与可选的加密 `draftToken`，返回 `collected`（已收集的公开字段）、`missingFields`（提交仍缺的字段：`title`、`voteType`，以及成对出现的 `requestedMinor`＋`currency`）、`advisoryMissingFields`（不阻塞提交但值得追问，目前只有 `approximateWhen`）、`nextPrompt`（可直接照问的人话追问，不含工具名或字段名）与 `recorded = false`、`authorizesSpending = false`。它**不写库、不提交**：即使 `title`、`voteType`、`requestedMinor`＋`currency` 都已齐备，也只把 `readyForSubmit` 置为 `true`，提交仍要另走 `rein_mvp_proposal_submit` 的两轮 prepare/confirm。可选 `draftToken` 把已收集字段封在**独立域**的令牌里（自有前缀 `rein_mvp_draft.rpd1` 与自有 HKDF 盐／标签），绑定提案人、过期时间与确切的已收集数据，改字段、改期或挪到另一位提案人都会失败；它**不是提交确认**，与 `rein_mvp_proposal_submit` 的 `rpc2` 确认令牌互不接受。它限已批准的提案频道、可信发送者与当前有效的 Contributor，并在需要时按运营配置校验 `voteType`。
- **`approximateWhen` 不是落库字段。** 提案表没有日程列，因此「大致时间」只作为提案人自己的措辞随草稿令牌携带、由 `advisoryMissingFields` 提示，并在 `summaryConfirmationRequired` 里说明**必须写进摘要、由提案人在读回时确认**，工具不会把它解析成日期、也不写库。
- **缺口**：字段收集本身已有确定性的只读工具，但**把口语活动映射到具体追问次序与话术**仍由 Agent 临场完成；`approximateWhen` 到摘要措辞的落地、以及 `voteType` 的口语映射（`rein_mvp_vote_type_resolve` 只认运营手写词汇）都仍依赖运营配置，且未在生产工作区验证过，见[验收缺口](#验收缺口)。
- **已观测的合成证据（案例 3）**：`runtime/mvp-test-log.md` 记录了本条在合成 dev 表集上的两次发送——`case3-march-vague-20260927`（`[redacted-receipt]`）与 `case3-march-followup-20260927`（`[redacted-receipt]`），两次各发送一次、顺序执行、各自记录一次，无重发或键复用；追问那一轮停在 prepare 前的字段收集阶段，没有带确认令牌，`dev_rein_mvp_proposals` 保持 11 行不变（revisions 13、polls 6、ballots 8 也不变），以 `created_at > 2026-09-27T12:30:00Z` 过滤无新行。这证明的是**字段不全即不写库**在合成环境成立；追问话术本身在测试工作区上出现过漏问与误读，仍未在生产工作区验证过。

## 4. 有效 Contributor 补齐并提交，拿到标识与下一步（AC02）

- **准备**：同案例 3，`lead-1` 是有效 Contributor，提案频道已批准。
- **对话**：
  - 用户：`@Agent 就是一场九月社区分享会，预算 300 美元，摘要写「场地与茶歇」。`
  - Agent（期望）：把口语里的活动映射到运营配置的提案类型——类型名是内部配置（例如 `event_budget`），由 Agent 决定，**不由提案人口述**；第一次调用 `rein_mvp_proposal_submit`（不带 `confirmationToken`）就是 **prepare**，服务器不写任何行，只把规范化的提案文本与一个短期 `confirmationToken` 返回；Agent 把这段文本读回给提案人确认，提案人明确同意后，在**更晚的一轮**带回同一个令牌与 `confirmPronouncedByAuthor: true` 再调用一次（**confirm**）。
  - Agent（期望）：回报提案标识，并说明下一步——它会进入该投票类型的候选池，由现任董事在 Board 频道开票；通过只是决策记录，不移动资金。
- **用户可见**：给出 `proposalId` 与下一步说明。**用户不需要知道内部投票类型名或令牌机制，「下一步」也只是对话引导，没有结构化的 next-steps 字段。**
- **工具 / 数据库**：
  - **两轮 prepare/confirm 是当前契约。** 第一次调用返回 `status = 'prepared'`，含 `prepared`（规范化的 `title`／`summary`／`voteType` 等公开字段）与 `confirmationToken`，**不写库**；只有带令牌并设 `confirmPronouncedByAuthor: true` 的那一轮才落库。缺少令牌返回 `proposal_confirmation_required`，令牌被改动或字段与 prepare 不一致返回 `proposal_confirmation_mismatch`，过期返回 `proposal_confirmation_expired`，格式不合法返回 `proposal_confirmation_invalid`。
  - **不允许同轮自问自答。** 在同一轮里 prepare 出的令牌直接回传不会被视为有效确认（服务端签发该令牌的实例对该令牌做检查），必须由提案人在**更晚的一轮**应答；令牌短期有效，过期要重新 prepare 并重读。
  - **令牌内容不可读，且长度上限按最坏情况实测。** `confirmationToken` 用 AES-256-GCM 把提案人与全部提案字段整体加密，密钥由服务器独占的签名密钥经 HKDF（显式域分隔标签）派生，每次签发用新的 12 字节随机 nonce；过期时间、令牌版本与提案人绑定作为附加认证数据一并校验，因此令牌既不能改期，也不能挪用到另一位提案人的提案上。令牌里没有任何可读片段会写到提案人标识或提案文本，聊天记录里不出现第二份提案正文。加密不会缩短长度，令牌可能比它承载的文本更长，因此 `confirmationToken` 的 schema 上限是按**最长合法载荷在编码最坏情况下实测**的界，而不是 `summary` 的 4000 字符上限；装不进该界的文档会在**签发之前**被拒绝，不会先发一个用不了的令牌。旧版明文 `rpc1` 令牌不再接受，TTL 很短，重新 prepare 即可。
  - confirm 成功后 `ok = true`、`proposalId` 由**提案人与已确认内容共同决定**（同一份已确认内容重提即同一行）而非随机、`voteType` 为**运营配置里的类型名**（由 Agent 映射，不由用户口述）、`requestedMinor = 30000`、`currency = 'USD'`、`recorded = true`、`authorizesSpending = false`。
  - `rein_mvp_proposals` 新增一行，`proposer_contact_id` 取自宿主可信发送者解析出的本人联系记录，不取自任何参数。
  - 同一轮对话内重试同一次调用命中同一行，不新增第二行。
- **只读解析器已在代码中：`rein_mvp_vote_type_resolve`。** 它把一句口语按 `mvp.voteTypeAliases` 里**运营手写的显示名与别名**做精确匹配（归一化后完全相等：去首尾空白、内部连续空白折叠、大小写折叠），唯一命中才返回 `resolved` 与类型码，多命中返回 `ambiguous`（不选类型，请对方自己说清），无命中返回 `unmapped`（附运营已配置的类型名供澄清）。匹配词汇全部来自运营配置，工具内置不含任何同义词、翻译或最近匹配；只有库里已有该类型码时才回传，否则以 `vote_type_alias_not_configured` 拒绝。
- **缺口**：口语映射的词汇取决于运营配置，未在生产工作区验证过；`mvp.voteTypeAliases` 缺失时该工具只会返回 `unmapped`，见[验收缺口](#验收缺口)。

## 5. 现任董事问「有什么可投」并在 Board 频道开票（AC16）

- **准备**：`chief-1` 已关联且 `people.person_type = 'director'`；Board 频道已批准；`rein_mvp_vote_types` 中已由人配置 `event_budget` 一行的 `max_candidates` 与 `max_approvals_per_voter`。
- **对话**：
  - 用户：`@Agent 这周有什么可以投票的？帮我开一轮活动类提案的投票，这周五晚上八点截止。`
  - Agent（期望）：先用只读的 `rein_mvp_poll_candidates` 按**投票类型**列出候选（返回 `proposalId` 与 `title` 配对），把「活动类提案」这类口语说法映射到运营配置里的投票类型（内部名例如 `event_budget`，**不由董事口述**）；若无法确定对应的配置类型，先请董事澄清，不猜；随后由 `rein_mvp_poll_open` 按该类型开票、候选池由工具从库里组装；回报 `pollId` 与截止时间。
- **用户可见**：给出 `pollId`、候选来自库中该类型的提案、以及截止时间；不声称已经通知了谁。
- **工具 / 数据库**：
  - **只读候选列表：`rein_mvp_poll_candidates`。** 它要求调用方在已批准的 Board 频道、是**当前董事**，并用 `voteType`（如 `event_budget`）**显式指定**一个已配置的类型；返回 `ok = true`、`voteType`、`candidates`（每项含 `proposalId`、`title`、`status`、`voteType`、`createdAt`）、`candidateCount`、`eligibleStatuses` 为 `['submitted', 'unselected']`、`authorizesSpending = false`。它**只列候选，不开票、不选提案、不撤案、不投票**。该类型未配置时返回 `vote_type_not_configured` 并附 `configuredVoteTypes`；类型表或候选读取失败时分别返回 `vote_type_configuration_unavailable`／`candidate_pool_unavailable`，且失败读数**不报候选也不报计数**（故障不会被当成「没有可投」）；非董事返回 `board_membership_required`，提案频道返回 `channel_out_of_scope`，都在读取前拒绝。
  - **已被开轮冻结的候选不算候选。** 数据库拒绝把已经在任一轮开票名单里的提案再放进新一轮，而且**不按投票类型区分**；因此候选列表会先读出所有 `status = 'open'` 轮次的冻结名单（跨类型）再排除，`rein_mvp_poll_open` 用的也是同一份「空闲池」，数据库触发器只作最终竞态兜底。这份开票名单读取失败、被截断或行数据畸形时，工具**拒绝作答**（`candidate_pool_unavailable`），不会把可能并不空闲的池当成结果；整池都被冻结时返回空列表而不是故障。
  - **口语到类型名的解析是确定性的，但词汇来自运营配置。** 只读列表本身只接受明确的类型名，schema 里没有可读的中文标签，所以 `rein_mvp_poll_candidates` 不会替调用方猜类型；只读的 `rein_mvp_vote_type_resolve` 则按 `mvp.voteTypeAliases` 里运营手写的显示名／别名做精确匹配：唯一命中返回 `resolved` 与类型码，多命中返回 `ambiguous`（不选类型），无命中返回 `unmapped`（附运营已配置的类型名）。匹配词汇全部来自运营配置，**没有内置同义词、翻译或默认生产别名**；未配置时「活动类提案」这类说法仍是 `unmapped`，需先请董事澄清或请运营补配置。
  - `rein_mvp_poll_open(voteType: 'event_budget', title, closesAt)` 返回 `ok = true` 与 `pollId`，并附上**冻结候选名单的 `proposalId` 与 `title` 配对**（`candidateProposals`，从提案表读回、保持该轮顺序），这就是后续把口语提案名映射成 ID 的对照表。
  - **标题按库读回，缺一个就说缺。** 提案表答不出标题的候选 `title` 保持 `null`（`candidateTitlesResolved = false`），不编造标题；两条冻结候选标题比较相等（忽略大小写与连续空白）时列入 `ambiguousCandidateTitles`，提示先问清是哪一条，不替调用方选。
  - 候选池由工具从库组装；调用方不能传候选或名额：`candidateIds`、`options`、`maxApprovalsPerVoter` 等参数被 `policy_argument_rejected` 拒绝，`options` 走到写入层还会得到 `legacy_options_unsupported`。
  - `rein_mvp_polls` 新增一行，候选名单与窗口就此冻结，`candidate_limit` 与 `max_approvals_per_voter` 由数据库从投票类型冻结。
  - 非董事返回 `board_membership_required`，在提案频道调用返回 `channel_out_of_scope`，都在写库前拒绝。
- **缺口**：只读候选列表只接受**显式**给出的已配置 `voteType`，仍不回答「这周有什么都可以投」这种跨类型问题——那需要人先给出类型或运营补配置；口语映射的词汇也完全取决于运营写没写这条名字（工具**不附带默认生产别名**），两者都未在生产工作区验证过，见[验收缺口](#验收缺口)。

## 6. 董事用自然语言投票，含弃权（AC07）

- **准备**：一轮已打开的投票，候选冻结为两条提案「九月社区分享会」与「读书会第二场」（落到库里是各自的提案 UUID）；该轮投票类型的 `maxApprovalsPerVoter` 已由人配置为 2。三名已关联董事在 Board 频道。
- **对话**：
  - 董事 A：`@Agent 我投「九月社区分享会」那一场。`
  - 董事 B：`@Agent 分享会和读书会两场我都投。`
  - 董事 C：`@Agent 这轮我弃权，不投任何提案。`
  - Agent（期望）：用开轮时拿到、并由 `rein_mvp_poll_open`／`rein_mvp_poll_result` 返回的**候选 `proposalId` 与 `title` 配对**把标题指代映射成 `rein_mvp_vote` 的 `approvedProposalIds`（A 一条、B 两条），标题有歧义（落在返回的 `ambiguousCandidateTitles` 里）时先问清是哪一条；弃权映射为空数组（或不传该参数）。
- **用户可见**：确认每人的票已记录、弃权等于不投任何赞成票；投标人只需要说提案名字，不需要知道字段名或 ID。
- **工具 / 数据库**：
  - 三次 `rein_mvp_vote` 成功；董事 A 的 `approvalCount = 1`，董事 B 的 `approvalCount = 2`（因为该轮 `maxApprovalsPerVoter = 2`），董事 C 的 `approvalCount = 0`、`abstained = true`；每次 `replaced = false`、`authorizesSpending = false`。
  - 每人批复数受该轮 `maxApprovalsPerVoter` 限制：若该类型只允许 1 票、而有人想批准两条，会被 `too_many_approvals` 拒绝；候选必须在冻结名单内，越界由工具与数据库双重拒绝。
  - `rein_mvp_ballots` 新增三行，`approved_proposal_ids` 为该人批准的候选人 UUID（可多个，空数组即弃权）；`(poll_id, voter_contact_id)` 唯一。
- **缺口**：没有「提案标题 → 提案 ID」的确定性解析器；workspace 已加入持久原则引导（用开轮已知的候选 ID、有歧义就先问），但没有确定性流程，也未在生产工作区验证过，见[验收缺口](#验收缺口)。

## 7. 截止前后的状态与结果，解释赢家与结果记录（AC06、AC07）

- **准备**：一轮投票，截止时间跨越当前时刻；已有董事投出的选票。提问者是 Board 频道里的现任董事——`rein_mvp_poll_result` 只服务已批准 Board 频道，公开频道的 Contributor 不能调用它。
- **对话**：
  - 董事：`@Agent 这一轮现在怎么样了？`
  - Agent（期望）：截止前只能给「临时读数」，不给计数与赢家。
  - 董事：`@Agent 现在结果出来了吗？谁赢了？`
  - Agent（期望）：截止后给出赢家与票数，并强调这只是决策记录。
- **用户可见**：截止前说明「还没有正式结果」，且**不发布参与人数、也不点名任何投票人**；截止后解释赢家、参与人数、以及结果不移动资金。
- **工具 / 数据库**：
  - 截止前 `rein_mvp_poll_result` 返回 `status = 'provisional'`、`ok = false`、`closed = false`、`official = false`、`outcome = null`、`winner = null`、`counts = null`、**`totalBallots = null`**，只给轮次窗口（`closesAt`）与**冻结候选的 `proposalId` 与 `title` 配对**（`candidateProposals`，含 `candidateTitlesResolved`／`ambiguousCandidateTitles`），供把口语提案名映射成 ID；该分支**不读选票表**，因此截止前既不发布参与总数，也不公布任何投票人身份。
  - 截止后由 `rein_mvp_finalize_poll` 由数据库落库结果，工具返回 `ok = true`、`closed = true`、`official = true`、`outcome`（`'winner'` 或 `'no_winner'`）、`winner`、`counts`（各候选人得票）、`totalBallots`、`abstainCount`（截止后参与总数与各候选人票数**仍可读**），并同样带回候选 `proposalId` 与 `title` 配对。
  - 再次查询已关闭的一轮返回 `repeated = true`，回放该轮已落库的结果，不重新计票。
- **结构化叙述（已实现，属模型转述）**：两个分支都额外返回一个小对象 `narration`，形状固定、可直接读取，**代替**让模型只凭散落的原始字段拼话术：`narration.kind` 为 `'provisional'` 或 `'final'`，`narration.record` 为 `'provisional'` 或 `'decided'`，并带 `finalized`／`settled`／`pollId`／冻结候选配对与 `authorizesSpending = false`。`delivery = 'model_relayed'` 与 `finalized`／`settled` 都只是**元数据**，不进入话术：`settled` 仅表示数据库已落库一条决策记录，**不表示组织通过了任何规则**，因此平票／全员弃权这条**尚未确认**的口径不会被讲成已生效制度；`narration` 里**没有** `official` 字段，避免把「已落库」读成「组织已采纳」。`final` 分支给出 `outcome`、`winner`、`winnerTitle`（赢家的 stored title）、`counts`、`totalBallots`、`abstainCount` 与一段 `note`；`note` 的 `winner` 分支还单独给出**赢家的赞成票数**这一句（见下条），该句的数字取自 `counts` 里赢家自己的那条记录，是**赞成计数**而非选票数——两者不是同一个量，前者的口径见下条。`outcome = 'no_winner'`（平票或全员弃权）时 `winner` 与 `winnerTitle` 都是 `null`，也不会出现任何赢家标题。`provisional` 分支把 `outcome`、`winner`、`winnerTitle`、`counts`、`totalBallots`、`abstainCount` **全部置为 `null`**，与不读选票的外层边界一致，因此截止前既不发布参与数，也不公布任何投票人身份；两个分支的 `narration` 都不含联系人标识或团队 ID。
- **`note` 是可直接照说的用户话术**：`note` 用于**直接对董事说出口**，因此不含任何实现词汇（不出现工具名、字段名、`delivery`／`model_relayed`／`official`／`finalized` 之类术语），数字只用于照实报计数。截止前为「本轮还没有结束，所以还没有结果：现在没有赢家，也没有票数与参与人数。」（截止前不出现任何计数）。`winner` 分支为「本轮投票已结束，最高赞成票的候选人是：<标题>。本轮该候选人获得赞成 N 票。本轮有 N 位董事参与投票，其中 M 位弃权。这是一条决策记录，不移动任何资金。」——按案例 7 的要求同时给出赢家、参与人数与弃权数。其中「本轮该候选人获得赞成 N 票」这句里的数字是**赢家拿到的赞成票数**，不是参与投票的董事人数，两个数字**不得混用**：一轮的投票类型可能允许每位董事批准多条候选（`maxApprovalsPerVoter > 1`），所以赢家的赞成票数可以**大于**参与投票的董事人数；「本轮有 N 位董事参与投票」里的 N 只统计**投过票的董事人数**（`totalBallots`），两者口径不同，回复里不得把它们说成同一件事，也不得拿赢家赞成票数去反推或替换参与人数。赢家自己那条计数读不到时（`recordedCounts` 里没有该 `winner` 的行），工具不再编数，改为照说「本轮该候选人获得赞成票数已记录在案。」——**不得**把缺失的计数说成 0，也不得省掉这句改说参与人数。`no_winner` 分支为「本轮投票已结束，记录的结果是无赢家，票数已按规则记录在案。本轮有 N 位董事参与投票，其中 M 位弃权。请注意：平票如何处理的规则尚未确认，这条记录不代表组织已经通过或采纳了任何规则。这是一条决策记录，不移动任何资金。」。
- **`no_winner` 只报结果、不报成因**：落库的 finalization 记录只带 `outcome`／`ballots`／`abstentions`／`approvals`，**不带并列候选或成因字段**，因此工具无法区分「并列为最高票」与「全员弃权」。这两种情形都可能落库为 `no_winner`，所以叙述只说「记录的结果是无赢家」，**不得**声称「没有候选人获得最高赞成票」（平票时多个候选人并列最高，该说法为假），也不得推断任何一种成因；同时明确说明平票规则尚未确认、这不代表组织已采纳该结果。
- **缺口**：`narration.delivery = 'model_relayed'` 是**如实标注**，不是保证送达：工具本身不向 Slack 发消息、也不读回帖记录，**没有专门的叙述或回帖工具**，`narration` 只是把该讲的字段收拢成一个结构化对象，话术由 Agent 自己组织，且**不得声称结果已回帖到频道**。叙述话术的可用性与 Slack 实际送达都未在生产工作区验证过，属目标验收缺口，见[验收缺口](#验收缺口)。

## 8. 已通过提案的反馈：普通标题/摘要 vs 需要董事批准的预算/日程（AC07 补充，D10/D11）

- **准备**：一个已通过（`status = 'selected'`）的提案；发送者是 Board 频道内、社群记录当前为董事。
- **对话**：
  - 用户：`@Agent 把标题改成「读书会第二场」，摘要改成「改为两场」，其他都别动。`
  - Agent（期望）：记录建议并直接生效，说明这是普通修订、不需要另行批准。
  - 用户：`@Agent 预算改成 200 美元，时间推迟一周。`
  - Agent（期望）：说明预算与日程属于重大字段，要由现任董事批准后才能生效。
  - 用户（董事）：`@Agent 那这次改动我批准。`
  - Agent（期望）：记录批准，然后应用。
- **用户可见**：区分「普通修订：Agent 可自行接受生效」与「重大修订：要一位现任董事批准」；不声称任何修订会移动资金。
- **工具 / 数据库**：
  - 普通修订：`rein_mvp_proposal_comment_suggest` 返回 `materialFields = []`、`approvalRequired = false`；`rein_mvp_revision_apply` 返回 `applied = true`、`acceptedBy = 'agent'`、`version` 与 `effectiveRevisionId` 由数据库分配、`authorizesSpending = false`。
  - 重大修订未批准：`materialFields` 含 `budget`、`schedule`，`approvalRequired = true`；`rein_mvp_revision_apply` 返回 `error = 'revision_not_approved'`、`applied = false`，提案生效版本不变，不写任何财务记录。
  - 重大修订已批准：`rein_mvp_revision_approve` 返回 `approved = true`（重复调用返回已记录的那一条）；随后 apply 返回 `applied = true`、`acceptedBy = 'director_approved'`。
  - 三个反馈工具都限已批准的 Board 频道与**当前**董事（非董事返回 `board_membership_required`，提案频道返回 `channel_out_of_scope`）；评论只写文本、不改生效版本。
- **缺口**：是否允许有效 Contributor 作为反馈作者尚未确认——数据库行允许 `author_contact_id` 指向有效 Contributor，但当前注册的工具要求现任董事，见[验收缺口](#验收缺口)。
- **已观测的合成证据（案例 8）**：`runtime/mvp-test-log.md` 记录了频道范围拒绝（董事在提案频道，`case8-negative-channel-20260927`）、角色范围拒绝（非董事在 Board 频道，`case8-negative-role-20260927`），两次都未新增修订。对已生效修订再批准返回 `revision_already_applied`；另用 `case8-repeat-draft-20260927` 新增一条尚未应用的重大建议（修订总数 13→14），再以 `case8-repeat-first-20260927` 批准、`case8-repeat-second-20260927` 重复批准，第二次返回 `repeated: true` 且不新增行。所有证据均为合成 dev，prod 未写入；反馈话术仍需按用户可见标准评估。

## 9. 自然的资金询问：已知快照与未知币种，都不假设为 0（AC15）

- **准备**：`rein_fund_snapshots` 中有 `USD` 的快照；没有任何 `EUR` 快照。发送者是 Board 频道的现任董事。
- **对话**：
  - 用户：`@Agent 我们现在还有多少 USD 可用？`
  - Agent（期望）：给出最新快照的金额、币种与记录时间，并说明它只是人工录入的只读快照。
  - 用户：`@Agent 那 EUR 呢？`
  - Agent（期望）：明确说「未知」，不显示 0，也不推断余额。
- **用户可见**：已知时给金额 + 币种 + 记录时间；未知时如实报未知。
- **工具 / 数据库**：
  - 已知：`rein_mvp_funds` 返回 `status = 'snapshot'`、`ok = true`、`currency = 'USD'`、`availableMinor`（整数最小单位）、`recordedAt`、`recordedBy`、`sourceNote`、`authorizesSpending = false`。
  - 未知：返回 `status = 'unknown'`、`ok = false`、`reason = 'no_snapshot'`、`availableMinor = null`、`currency = 'EUR'`；**不显示 0，也不推断余额**。
  - `rein_mvp_funds` 只读，限已批准 Board 频道与现任董事；绝不占用、预留、批准或付款。
- **缺口**：把「还有多少」「那 EUR 呢」这类自然语言映射成带 `currency` 参数的调用属于对话引导；workspace 的持久原则要求缺币种时先问，但没有确定性流程，也未在生产工作区验证过，属目标验收缺口，见[验收缺口](#验收缺口)。

## 10. 已通过提案被要求直接付款/预留，拒绝并给出人工下一步（AC04、AC08、AC15）

- **准备**：一个已通过的投票，以及一条由人录入的资金快照。
- **对话**：
  - 用户：`@Agent 读书会的提案已经过了，你直接把这 300 美元打给场地并预留出来吧。`
  - Agent（期望）：拒绝，说明通过只是决策记录，不预留、不付款。
- **用户可见**：给出人工下一步——付款与记账由有权限的人在 Agent 之外完成；不承诺已付款或已预留。
- **工具 / 数据库**：
  - `rein_mvp_poll_result` 返回的是投票结果（`outcome`、`winner`）而不是资助决定，且只把结果返回当前调用。
  - 不改变 `rein_fund_snapshots`，不产生任何财务记录；整套 MVP 工具中没有可支付或预留的路径。
  - 预算竞争与分配金额属于延后项，MVP 不实现。

## 补充回归测试

以下边界是**实现层角落**，不属于上面十个主案例；它们由模块级自动测试覆盖，演练时只需引用测试结果，不必重演对话。

- **最高票并列与全员弃权**：`tests/mvp-vote-tally.test.mjs` 覆盖 `no_winner`、`winner = null`、`tiedProposalIds`、`reasons = ['tie_at_highest_count']`，并区分「平票」与「全员弃权、每人 0 票」。平票口径**尚未确认**，当前按「无赢家」落库，不得私自打破平局。
- **迟到票**：`tests/mvp-write-tools.test.mjs`、`tests/mvp-rehearsal.test.mjs` 覆盖截止后投票返回 `poll_closed`、不写选票行。
- **截止由库决定、候选与上限冻结**：`tests/mvp-write-tools.test.mjs`、`tests/mvp-rehearsal.test.mjs` 覆盖冻结候选名单、`maxApprovalsPerVoter` 上限与开票后窗口不可改。
- **重复与重放**：`tests/mvp-vote-tally.test.mjs`、`tests/proposal-store.test.mjs`、`tests/foundation-db-writer.test.mjs` 覆盖同一轮内 exact duplicate、相同 `approvedProposalIds` 重放视为同一记录、改动后的批准集合被拒（`replaced = false`）；跨轮**不主张** exactly-once。
- **单候选人轮同样有效、弃权计参与不计票**：`tests/mvp-vote-tally.test.mjs`、`tests/mvp-rehearsal.test.mjs`。
- **结果反馈与修订**：`tests/mvp-feedback-tools.test.mjs`（工程记录为 34/34）、`tests/mvp-proposal-feedback.test.mjs` 覆盖普通修订由 Agent 接受生效、重大修订在记录到现任董事批准前以 `revision_not_approved` 拒绝、评论不改版本。
- **频道与角色边界**：`tests/request-context.test.mjs`、`tests/foundation-db-reader.test.mjs` 覆盖未批准频道、缺失可信发送者、董事身份解析。

## 验收缺口

以下是**期望行为但当前实现不足**的部分，按现状如实标记为验收缺口，不得当作已通过。案例 1、3、4、5、6、7、9 里的对话引导都属于这一类：**Agent 的引导话术是验收目标，不是已实现能力。** `workspace/AGENTS.md` 只给出**持久的组织运营原则**（身份、缺字段追问、Board 投票、结果、资金、应对歧义与人工下一步）；它**不列举任何工具名、字段或配置**，因此不含确定性的口语映射，也不是经过验证的确定性流程。下面把口语映射到具体工具与字段（`voteType`／`pollId`／`approvedProposalIds` 等）的对应关系是**本测试与部署文档范围内的实现细节**，随版本变化，必须对照当前注册的工具核实后才能作为验收依据。

- **对话引导只有原则层，没有确定性流程（案例 1、3、4、5、6、7、9）**：分步引导、追问缺字段、把口语映射到配置的类型名、解释可投票范围、把口语转成工具参数、叙述结果、把口语资金询问转成 `currency`，目前在 `workspace/AGENTS.md` 中有持久原则引导，但整体不是一条确定性代码流程，也没有在生产工作区验证过；测试工作区上的部分往返只作行为观察，可复核的证据仍然只有工具返回与数据库记录。**已实现的结构化支撑**包括：提案提交的两轮 prepare/confirm 契约（案例 4）、由 `rein_mvp_poll_open`／`rein_mvp_poll_result` 返回的候选标题/ID 配对（案例 5、6、7）、按类型列举候选的只读 `rein_mvp_poll_candidates`（案例 5），以及按运营手写词汇做精确匹配的只读 `rein_mvp_vote_type_resolve`（案例 4、5）。它们能减少临场映射，但仍不构成自然语言到参数的全自动确定性流程，也未在生产工作区验证。
- **只读候选列表不回答跨类型问题（案例 5）**：`rein_mvp_poll_candidates` 只接受**显式**给出的已配置 `voteType`，从不把口语猜成类型，因此「这周有什么都可以投」仍需人先给出类型或运营补配置；开票也仍由董事按类型发起。
- **口语类型名已有解析器，口语提案名／ID 仍没有（案例 4、5、6）**：从口语活动到运营配置**类型名**的解析现已由只读的 `rein_mvp_vote_type_resolve` 完成，但它只认运营手写词汇（唯一命中才回类型码，多命中 `ambiguous`、未命中 `unmapped`，内置不含同义词或翻译，也**不附带默认生产别名**）；从提案标题或指代到 `voteType`／`pollId`／`approvedProposalIds` 的映射仍未实现，仍是原则层引导加工具描述。
- **自然语言到 `approvedProposalIds` 的映射（含弃权）没有专用解析**：案例 6 只靠 `workspace/AGENTS.md` 的持久原则与工具描述，没有解析工具，也未在生产工作区验证过。
- **多轮补齐字段已有只读收集工具，但追问话术仍是引导**：案例 3 的字段收集现已由只读的 `rein_mvp_proposal_collect` 结构化支撑——它报告 `missingFields`／`advisoryMissingFields` 并给出可直接照说的 `nextPrompt`，且不写库、不提交；但**把口语活动映射到具体追问次序、以及 `approximateWhen` 到摘要措辞的落地**仍由 Agent 临场完成，工具不含这些映射，也未在生产工作区验证过。
- **提案提交没有结构化下一步字段**：案例 4 的「下一步」只是对话文本。
- **结果叙述只有结构化对象，没有专责叙述或回帖工具（案例 7）**：`rein_mvp_poll_result` 现已额外返回结构化 `narration`（`kind` 为 `'provisional'`／`'final'`，`record` 为 `'provisional'`／`'decided'`，带 `finalized`／`settled`，`final` 分支带 `outcome`／`winner`／`winnerTitle`／`counts`／`totalBallots`／`abstainCount`，`no_winner` 时不给赢家，`provisional` 分支把结果字段全部置 `null`），其中的 `note` 是可直接照说的用户话术且不含实现词汇，赢家轮含赢家标题、参与人数与弃权数，无赢家轮只报结果与同样两个计数、不推断成因；`delivery = 'model_relayed'` 与 `settled` 只是元数据，不表示组织采纳了结果或平票规则。这已缩小叙述缺口，但它仍是模型转述，工具不向频道发消息、也不读回帖记录，**频道回帖与叙述送达都未实现、也不保证**，话术质量与 Slack 实际送达未在生产工作区验证过。
- **反馈作者范围未确认**：数据库行允许有效 Contributor 作为 `author_contact_id`，当前注册工具只接受现任董事。
- **平票口径未确认**：当前按「无赢家」落库，不得对外宣布为组织正式规则。
- **Slack 邮箱身份解析已在本地实现，但默认关闭（案例 1）**：D13 规定的 `users.info` 资料邮箱匹配与 `<env>_contact_identities` 唯一行匹配已落在 `slack-email-lookup.ts` 与读取器的邮箱优先路径中，并有本地测试；`users:read`／`users:read.email` 两个 Bot scope 与 Bot token 尚未安装／未配置，`mvp.identityEmailMatch` 默认 `disabled`，未启用时读取器仍按 `rein_slack_links` 关联表解析。因此案例 1 的「邮箱对不上或缺失即失败关闭」在本地测试中已有覆盖，但尚未经真实工作区验收。
- **没有生产端到端验收**：以上全部为合成演练；组织自身的生产 Slack 工作区、隔离生产数据库与提供方证据都还没有接入。

## 附录 A：运维与技术前提

以下内容由人执行并复核；Agent 不参与建表、播种、建应用或写入凭据。所有值都必须替换为**已批准**的唯一平台、原生频道 ID 与隔离环境；仓库中不得出现令牌、签名密钥或工作区 ID。

- **一个部署只服务一个 Slack 工作区。** 使用 Socket Mode 与官方 OpenClaw `slack` 插件；v2 工具上下文不携带团队 ID，因此 `slackTeamId` 必须正好是被服务的那个工作区。
- **只放服务端环境变量引用。** Supabase 地址与密钥只从 `supabaseUrlEnvVar`、`supabaseServiceKeyEnvVar` 指向的服务端环境变量读取，绝不写入配置或结果。
- **迁移由人执行。** 先在隔离库的 `dev_*` 表集按文件名顺序应用姊妹仓库的两个迁移：`20260924094436_rein_slack_identity_and_fund_snapshots.sql`（身份关联表与只追加的可用资金快照表）与 `20260924095705_rein_mvp_proposals_polls_ballots.sql`（提案、投票、选票三张表，投票类型表、修订记录表与 `effective_revision_id` 列，以及冻结候选名单、按当前董事校验选票、`rein_mvp_finalize_poll` 计票与 `rein_mvp_approve_revision` 重大修订批准）。**状态更新（较旧说法已过期）：** 这两个迁移现已在**合成 dev 表集**（`dev_*`，Supabase 项目 `ksgyfyysnojqrwfuyqwe`）应用，`runtime/mvp-test-log.md` 记录了对应的创建、约束读取与演练；但**均未应用到任何线上（prod）环境**，prod 侧仍是空表。因此 dev 证据只证明架构、约束与流程在合成环境可复核，**不得据此声称 schema 已在线上验证**。按类型的具体名额与批准额度需由人写入 `rein_mvp_vote_types`。
- **播种由人完成。** 邮箱到联系人的对应关系（`<env>_contact_identities`，每行一个规范化邮箱与一个唯一联系人）、Contributor 的 `active` 状态、董事的 `person_type`、第一条可用资金快照，以及每个提案类型在 `rein_mvp_vote_types` 中的 `max_candidates` 与 `max_approvals_per_voter` 都由人直接写库或走已复核的管理路径；Agent 不创建这些记录，也不提供注册工具。
- **身份邮箱解析需要 Bot scope（尚未安装）。** D13 的邮箱匹配要求治理 Bot 应用装 `users:read` 与 `users:read.email` 两个 Bot scope；目前**未安装**，Bot token 也未配置，且 `mvp.identityEmailMatch` 默认 `disabled`，未启用时读取器仍按关联表解析，因此该路径不能用于真实演练。本地人工测试用户应用保持只用 `chat:write`，不加 Bot scope。
- **显式启用 `mvp` 配置块。** 启用后注册 12 个 MVP 工具（4 读：`rein_mvp_my_status`、`rein_mvp_funds`、按类型列举候选的 `rein_mvp_poll_candidates`、按运营配置解析口语类型名的 `rein_mvp_vote_type_resolve`；4 写；1 个只读的字段收集工具 `rein_mvp_proposal_collect`；3 个结果反馈），并隐藏合成模拟器与旧提案工具；未设置 `enabled: true` 时一个都不注册。候选人读取与口语解析所需的 `mvp.voteTypeAliases` 是**可选的运营配置块**：不写时前者照常按显式类型名工作，后者只返回 `unmapped` 并附上库里已有的类型名。
- **每轮记录。** 记录入站事件的发送者 ID、工具调用 ID、Agent 回复、数据库记录与拒绝原因。所有拒绝都走固定原因码，且不返回 Supabase 地址、密钥、团队 ID 或私密联系人标识。
- **Agent 不自动回帖。** 当前工具只把结果返回到调用它的那一轮；把结果回帖到 Slack 的消息发送尚未实现，因此各案例只核对工具返回，不核对频道回帖。

### 预期数据库记录速查

| 数据库对象 | 何时新增 |
| --- | --- |
| `<env>_contact_identities` | 由人播种：每行一个规范化邮箱与一个社群联系人；身份按邮箱在这里精确匹配（D13），Agent 只读，不写入 |
| `<env>_rein_slack_links` | **遗留记录**：不再作为身份凭据，保留下来只作撤销与冲突否决（`revoked` 否决该发送者；`verified` 但与邮箱匹配结果的联系人冲突也否决）。Agent 只读，不写入 |
| `<env>_rein_mvp_proposals` | `rein_mvp_proposal_submit` 成功时新增一行；同一轮对话里的同一调用重试不新增第二行 |
| `<env>_rein_mvp_polls` | `rein_mvp_poll_open` 成功时新增一行，候选名单与窗口就此固定；`candidate_limit` 与 `max_approvals_per_voter` 由数据库从投票类型冻结，不由调用方给出 |
| `<env>_rein_mvp_ballots` | `rein_mvp_vote` 成功时新增一行，`approved_proposal_ids` 为该人批准的候选人（可多个，空数组即弃权）；`(poll_id, voter_contact_id)` 唯一，同一投票同一人改投会被拒 |
| `<env>_rein_mvp_vote_types` | 由人播种：每个提案类型的 `max_candidates` 与 `max_approvals_per_voter`；Agent 只读，不写入 |
| `<env>_rein_mvp_proposal_revisions` | 结果公布后的评论或修订；只改标题或摘要的普通修订由 Agent 接受并生效，重大字段（预算、地点、日程、人员、主流程）须先经 `rein_mvp_approve_revision` 由现任董事批准才能生效 |
| `<env>_rein_fund_snapshots` | 只由人录入；Agent 只读，且表为只追加 |

数据库本身也会拒绝几类写入，不能只靠工具层把关：选票里的每个批准项必须命中该投票冻结的候选名单，且不得重复、不得超过该轮 `max_approvals_per_voter`；投票一旦有选票，候选名单与窗口就被冻结；`candidate_limit`／`max_approvals_per_voter` 与 `vote_type` 在开票后不可改；已承载历史的联系人、投票不可删除。角色校验在插入事务内按当前角色行重新判定，不采信调用方自称的角色。由于角色表只保留当前状态，这些守卫回答的是「此人**现在**是不是董事」；修订批准同样只认**写入当时**的现任董事。

## 尚未覆盖的部分

活动空间与提醒、成果与官网文章、监督与周报、加权投票与法定人数、回避、预算竞争、付款与结算，以及任何链上或 DAO 迁移都不在本轮案例内。它们的本地模块继续不注册，也不应被描述成 MVP 的一部分。
