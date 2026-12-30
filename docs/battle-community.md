# 公开挑战与对局复盘

[打开挑战页](https://omni-battle-lab.rosy-quail-2713.chatgpt.site) · [第九世代 OU](https://omni-battle-lab.rosy-quail-2713.chatgpt.site/#format=gen9ou&level=2) · [VGC 三局两胜](https://omni-battle-lab.rosy-quail-2713.chatgpt.site/#format=gen9championsvgc2026regmabo3&level=2)

## 开赛前

选好赛制和强度后可复制链接，链接只带赛制编号和难度。可自动分配阵容，也可导入 Showdown 文本或 JSON 队伍。玩家能检查赛制概要和自己的完整队伍。导入不符合报名要求时，裁判会给出错误。

[规则解析](../tools/battle-lab/arena/menu.cjs) 从锁定版本的裁判展开继承的条款，得到本场的只读规则。规则在生成阵容之前确定。选队器过滤禁用配置，按名额、道具、等级和受限成员数构造候选，整队再次验合法性。带入 6 只选 4 只时会分别选择首发与后排。总等级有限制时保留后续位置的最低等级预算。特殊机制依照当回合裁判给该玩家的合法菜单开放。普通可选公开队表局默认关闭分享，强制公开队表局只读已公布的信息。三局两胜整组沿用双方完整队伍，各局重新选出。专家档只保留上一次失利时本方的首发与后排位置，下一组对局重新开始。没有联赛计时。

[对战流程](../tools/battle-lab/arena/challenge.cjs) 在索取本轮玩家选择前锁定 NPC 指令。对战线程持有结算所需的完整状态，传给策略的只有本方视角。随机种子、对方指令和未展示配置不会作为当局策略输入。浏览器由挑战者控制，不能据此认证对战者身份、水平或排除改动客户端。这里不提供可信天梯。

公开页第 2 版包含 222 个可选赛制，覆盖本地资料库的 45 个分区。部分下架规则的出处和复现范围见[历史赛制](battle-archived-rules.md)。页面上的赛制概要列出主要条款，完整报名限制仍由裁判检查。仓库中的下一版只调整了 4 个三局两胜赛制的专家阵容范围，见[选队对照](battle-agent.md#按整组比赛筛选阵容)。

## 提交与撤回

对局和推理运行在浏览器。离线文件没有收集功能。公开版默认也不提交，提前退出、未完系列赛、全托管或无法编码的导入配置没有提交入口。完成对战后，可先展开检查数据，勾选同意，再按“提交本场记录”。

- 研究记录包括赛制、难度、版本、双方队伍的全部配置、每局种子、选择、辅助标记与胜负。未上场成员也包括在内。内置队用阵容索引与生成种子表示，自带队用结构化编号表示。没有粘贴原文、昵称或聊天。敏感战术请留在本机。
- 研究库仅供项目方读取。应用表不记录 IP，托管平台可独立处理网络请求。站点没有公开读取对局的 API。浏览器生成 48 位十六进制撤回码，服务端只存摘要。请立即保存，离开本局后不会在浏览器保留副本。响应未确认时可原码重试。
- 提交后可直接撤回，或到主页下方“对战数据与撤回”输入撤回码。持码即可请求删除。后续处理前须同步最新同意状态。已有的汇总与模型结果可能无法逐一撤销。

## 发布构建

使用锁定的依赖和 [AI 构建环境](battle-agent.md)。含 SQLite 的本地测试使用 Node 22.13 或更高版本，浏览器测试使用 Playwright 与 Chromium。

```sh
pnpm --dir tools/legality-reference install --frozen-lockfile --ignore-scripts --no-optional
python3 tools/battle-lab/arena/build.py --arm
node tools/battle-lab/arena/offline.cjs --community
node build/battle-ai/community/build.mjs
OMNI_FULL_REPLAY=1 node tests/battle-community.test.cjs
node tests/battle-study.test.cjs
node tests/battle-community-browser.cjs
node tests/battle-community-browser.cjs --series
```

`build/battle-ai/challenge.html` 可直接离线打开。`build/battle-ai/community/` 包含公开页、版本清单、Worker 和 [D1 迁移](../adapters/battle-lab/site/drizzle/0000_matches.sql)。线上以独立 Sites 工程发布，绑定 `DB`，只复制这部分构建输入。不要上传工作树、研究库、开发日志、私有凭证或 ROM。发布前核对 `revision.json` 中的 Worker 代码摘要和赛制表，升级后旧页面提交会收到版本冲突。保留旧构建对应源码以便复盘。

完成[设备验证](battle-agent.md#复现)后，执行 `python3 tools/battle-lab/arena/release.py`。它比对两份页面的对战线程、内嵌策略、设备选队数据与评测摘要，打包 7 个公开构建文件，再在空目录重建并比对服务端代码。`build/battle-ai/community-source.tar.gz` 是源码包，原站的托管设置与数据库保持独立。可在[构建核对记录](../research/battle-agent/2026-12-30/device.json)中查询摘要和字节数。

## 研究准入

收集器只接收同源、结构完整且明确同意的 JSON，限制 96,000 字节和全站每分钟 120 次新写入，按版本与对局摘要去重。提交凭据不能证明真人操作。全自动、托管回合、无效选择、终局后信息和程序生成的测试记录都不能作为真人选择标签。

使用 Sites 所有者的数据库工具先核对 `DB.matches`。按 `model_projection.next_offset` 连续读取，直到最后一页为 `null`。将完整的结构化页对象组成 JSON 数组，暂存于受限本地目录。任何截断、缺页、重复编号、来源变化或导出期间表格变动都应重新拉取。工具有页数和长度限制，截断时降低每页行数。仍不完整时停止导入。含撤回码摘要的中间文件用完立即清理。

```sh
node tools/battle-lab/arena/community.cjs --pages pokemon_data/_staging/owner-pages.json
node tools/battle-lab/arena/community.cjs --row "$row" --examples
```

第一条命令校验同意版本与内容摘要，再从头运行每一局，核对每个 NPC 指令、可见菜单、终局及系列赛结果。通过的记录放入 `pokemon_data/<赛制>/community/pending/`，审核索引位于 `pokemon_data/_sources/community.json`。完整快照中已消失的先前记录随同步清理，当前版本无法复验的记录不留在待审区。应用新构建前先用对应版本复盘旧记录。第二条命令的 `row` 指向上一步生成的单条待审 JSON，仅在复验后输出手动且被裁判接受的选择，以及该步行动前的单侧可见输入。

复盘工具同时认识公开第 2 版的对战线程摘要 `b6100a77…` 与当前构建。旧版记录须匹配完整摘要、裁判版本和 Wasm 校验值，再按旧名单重建对手。没有自动猜测版本的逻辑。12 份第 2 版合成记录覆盖全部 11 个三局两胜赛制及第九世代 OU，复验后逐步可见输入和选择与第 2 版一致。

这些记录不会自动训练。按[审核原则](battle-data-review.md)逐场检查异常、辅助和对局质量。后续实验按整场系列赛分组，隔离同局和重复队伍，保留独立评测集。与原策略使用相同阵容、换边和多随机种子对照，通过公平性、设备预算及跨赛制回归后才考虑更新。已有[公开回放](battle-corpus.md)的来源和许可单独管理。

## 找出可用于研究的手动回合

在本地完成上面的同步后，用第一条命令列出对局。把要看的完整记录编号赋给 `id`，第二条命令会重新运行裁判，按小局和回合展示玩家的在场成员、当时已看到的对手、场地与操作。

```sh
node tools/battle-lab/arena/study.cjs list --format gen9ou
node tools/battle-lab/arena/study.cjs inspect --id "$id"
```

例如，玩家可能手动选了首发，然后请 AI 代走一回合，再全程托管。这时 `manual` 是 1，`preview` 是 1，`manualTurns` 是 0。这样的比赛可以复盘，无法提供自主出招样本。换人研究还排除含任何提示或托管操作的整场记录，以及预览、强制替换、指令被拒或重选、双方没有同时决策的步骤。

符合结构条件时，输出末尾的 `review` 是一份默认未批准的模板。研究人员核对全过程和来源后，可把选中的模板放进仅本机可读的 `pokemon_data/_sources/challenge-reviews.json` 数组。只有明确设为 `approved: true` 且填写 `reason` 的项目才会进入实验。按整场审核，不能用积分、比赛结果或自动检查代替人工判断。研究模板和内容摘要都不要提交到 Git。相同记录撤回后重新提交也需要新的审核。

## 试验对手换人预测

实验前从原站重新导出完整快照，同步后立即用同一份快照运行。执行完清理包含服务端撤回凭据摘要的导出文件。旧快照无法反映之后的撤回。

```sh
pages=pokemon_data/_staging/owner-pages.json
node tools/battle-lab/arena/community.cjs --pages "$pages"
node tools/battle-lab/arena/study.cjs study --format gen9ou \
  --reviews pokemon_data/_sources/challenge-reviews.json --pages "$pages"
```

[研究程序](../tools/battle-lab/arena/study.cjs)交叉检查项目、当前待审索引、最新快照、每场审批和提交实例。缺页、重复审批或内容损坏会报错。已撤回或被替换的记录无法沿用先前审批。分赛制估计玩家在下一次普通回合是否向至少一个位置下达直接换人指令。技能造成的换人不计作该指令。

输入来自 NPC 下决策时已经固定的 5,522 字节局面。依次取六个条件作为下标的低位到高位，分别表示对方在场成员有半血及以下、己方在场成员有半血及以下、对方在场成员有异常状态或主要能力下降、对方场地有入场障碍、对方近期有换人、对方公开剩余数量超过场上位置数。玩家当回合指令只在赛后作为标签，不能用玩家的私有菜单筛出能换人的回合。

同一系列赛保持完整。双方阵容按基础物种排序后分组，调换顺序、配招、形态或座位不会把同组分开。按阵容组合摘要排序，留出前五分之一的组，向上取整。训练时排除与留出集任意一侧共用整队物种的其他比赛。缺少独立对手时返回 `insufficient-disjoint-teams`，不生成候选表。

训练集总体换人比例使用半次正、负样本平滑。每个格子按八次先验观测向总体比例收缩，量化为 0 至 255 的整数。输出 64 字节候选表，以及留出回合上与固定概率基线比较的 Brier 分数，越低越好。它只衡量概率预测，不能推出实战胜率。命令仅输出本地实验结果，不会写入线上策略、自动更新游戏或生成审批。当前只用合成测试检查流程，未用真人记录拟合。
