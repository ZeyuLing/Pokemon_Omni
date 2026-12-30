# 跨世代公平对战 AI

2026-12-30 UTC。共享策略位于 [battle_ai.h](../core/include/omni/battle_ai.h)，包含赛前选队、公开预览选出、首发、招式、目标、换人和特殊机制。策略用 C99 整数运算，不申请堆内存，不依赖模型服务。开发机和离线页用同一份 C 编译的 WebAssembly，测试卡直接执行 ARM7TDMI 代码。

## 直接挑战

[公开挑战页](https://omni-battle-lab.rosy-quail-2713.chatgpt.site) 和下述离线文件共用本机裁判与 C 策略。公开版支持分享赛制链接及[赛后自愿提交和撤回](battle-community.md)。第 2 版与当前离线文件在 4 个三局两胜赛制使用不同的专家候选名单。

构建后双击 `build/battle-ai/challenge.html`。选择世代、赛制和对手强度，可让系统分配己方阵容，也可粘贴 Showdown 文本或 JSON 数组。可逐步操作、托管一回合或托管整场。双打和三打每个位置都要选择指令。出场前可先选首发，再按原顺序补齐后排。记录从玩家视角导出。页面不联网，不上传对局，不训练模型。浏览器需支持 WebAssembly、Worker 和 gzip 解压流。

命令行提供相同对手。可直接运行第一条，也可用后两条先保存自己的队伍再挑战。

```sh
node tools/battle-lab/arena/challenge.cjs --format gen9ou
node tools/battle-lab/arena/run.cjs team --format gen9vgc2025regi --seed 27 > build/battle-ai/team.json
node tools/battle-lab/arena/challenge.cjs --format gen9vgc2025regi --team build/battle-ai/team.json
```

命令行逐次列出可提交的选项。`team 3412` 按顺序选 3、4、1、2 号成员。`move 1 2, switch 4` 指首位对敌方第二格使用第一招，另一位换入第四只。负目标指己方位置。`quit` 退出。可通过 `--level 0`、`1`、`2` 使用基础、困难、专家策略。

## 支持范围

- [赛制清单生成规则](../tools/battle-lab/arena/formats.cjs) 以 Pokémon Showdown 0.11.11 为裁判，补入 [17 个下架规则入口](battle-archived-rules.md)，覆盖第 1 至第 9 世代的 222 个自带队伍赛制。含早期 Nintendo Cup、OU、若干分级和小杯、单属性、双打、三打、Battle Spot、VGC、选秀对局、部分 National Dex 和 Champions 规则。覆盖回归验证了 1,772 个完整候选队和每赛制至少一场有结果的对局。详细强度评测用下列 19 个赛制。
- 主评测含九代 OU、第三至第九世代 Doubles OU、第六世代 Battle Spot 三打、2022 VGC 和 2025 VGC Regulation I。赛制加载器要求有明确名称、双方自带队伍，每方最多六只、每只最多四招、最多三个场上位置。超出输入契约的规则必须另做适配。没有泛化验证未来世代、随机队生成、多人阵营、所有社区特殊规则或自行修改的胜负条件。选秀赛制支持已组队的战斗，不含选秀大会。
- 11 个 BO3 赛制在挑战入口执行三局两胜，队伍配置固定，每局重新选出并独立抽取随机种子。平局按剩余有效局数重新计算胜局门槛。只有裁判向双方广播 `showteam` 时才使用公开队表。普通可选公开队表的赛制默认关闭。命令行 `play` 和固定阵容评测是单局工具。离线挑战不计联赛对局时钟。
- 完整多世代的招式执行、伤害随机、队伍合法性和胜负由锁定的参考裁判处理。C 策略根据公开局面估算结果。它对罕见组合、未建模招式、变形与伪装、举动随机性及远期结果可能判断错误。特殊机制只从裁判给出的选项中选择。
- [开场游戏接入](../core/src/adventure_ai.c) 已把原有简化战斗的 NPC 出招接到同一策略，按开场已有招式和等级处理，保留剧情队伍、剧情奖励、捕获流程与存档格式。完整跨世代裁判仍在开发端和离线挑战页。GBA 验证卡不含完整游戏，也没有把全套参考结算移植进剧情 ROM。
- [项目难度和权限](10-battle-policy-legality.md) 独立决定等级、机制额度、永久 Mega 与羁绊等许可。接口允许游戏输入已授权的状态和菜单。标准评测没有给 NPC 额外加成。当前参考赛制不实现 Omni 的所有原创例外。

## 选队、推断与决策

[赛前解析器](../tools/battle-lab/arena/menu.cjs) 先展开本场的规则继承关系，冻结世代、对战宽度、可带与选出数量、等级预算、重复限制、特殊机制、队表公开条件和系列赛长度。比如 2025 G 最多一只受限传说，2025 J 的两名额由受限传说与幻之宝可梦共享，2024 H 禁用悖谬宝可梦。公开预览的模糊形态只有在已广播的队表可以唯一确定时才会细化。不会把玩家昵称当成物种或形态。

1. [阵容库](../tools/battle-lab/arena/library.cjs) 将每只成员的配招、特性、道具、训练分配和太晶属性绑定。带入名额、道具重复、限制级名额和时代限制通过对应的队伍验证器检查。[补充生成器](../tools/battle-lab/arena/draft.cjs) 在候选不足时从该规则可用物种和招式池生成。无合法候选会报错。
2. [C 选队器](../core/src/ai_team.c) 在最多 16 套完整合法配置间比较属性覆盖、联防、物理与特殊攻击分布、速度控制、优先度、场地障碍、天气和搭档配合。入参没有玩家队伍。赛制公开预览后才允许针对公开物种选择首发和出战子集。
3. [观察适配](../tools/battle-lab/arena/encode.cjs) 接收己方实际能力、招式、剩余 PP、道具和可选机制。[公开事件记忆](../tools/battle-lab/arena/scout.cjs) 记录已见招式、血条、状态、场地、天气、强化、替身、换人和已公开特性等。未公开配置只用公开物种、世代学招池与角色先验估计。可比较的已结算同优先度攻击顺序用于修正速度估计，不据此断言对手持有某个道具。可选后排只作为假设。
4. [伤害估算](../core/src/ai_damage.c) 使用世代属性表、物理特殊分类、属性一致、能力等级、免疫、优先度、天气场地、墙、常见道具与特性，区分固定伤害、多段、先制、生存效果及形态变化。它是均值近似，实际结算由裁判负责。
5. [战术搜索](../core/src/battle_ai.c) 组合每个位置的合法行动，先处理换人、目标和机制冲突。专家档至多保留己方 14 个联合方案和对方 8 个假设，模拟先后手、保护、集火、误伤、重定向、先制、回复和部分状态，再评估下一次交锋与击倒后的换入风险。同速对局按两种出手方向评估，每次最多 224 个矩阵节点。经过最多 32 轮虚拟博弈，将响应风险与公开行动先验结合，在近似等价的选项间按整数权重采样。困难档收窄候选并缩短前瞻，基础档按即时收益选招。
6. 训练师预设可以通过 `chooseTeam(format, seed, candidates)` 提交。每个候选是完整队伍。项目内容系统还应根据剧情可用性过滤候选。用 `pack.cjs --format gen9ou --expert` 导出专家候选的 C 头文件与 JSON 清单。省略 `--expert` 导出全库，或传入 `--pool 阵容库.json` 自定义。每个 `OmniAiParty` 占 1,592 字节。设备端调用 `omni_ai_roster` 得到清单索引，通过该索引关联原始形态和完整培养配置。这个紧凑结构用于决策，游戏仍负责成员身份、存档和招式结算。

## 公平性边界

[裁判适配器](../tools/battle-lab/environment.cjs) 先分离双方消息，冻结每一侧自己的观察。菜单只根据自身公开的请求生成，不在后台试走换人来探测隐藏特性。双方对同一轮的观察都在提交前生成。挑战入口在向玩家索取输入之前锁定 NPC 指令。非法输入重试不会让对方重新选招。实际换人可能被未公开的困敌能力阻止，只有被拒方可按更新后的菜单重选。

WebAssembly 模块没有导入函数。决策入参只有 5,522 字节的只读局面和独立策略种子，结果结构为 120 字节。完整对局、未提交的操作、真实敌方配置、未来裁判随机状态均不传入。开场游戏只用 48 格血条和已展示信息构建玩家估计，换人前锁定的招式保持不变。测试覆盖隐藏招式、道具、特性、个体值、努力值、后排、裁判随机状态和实际已锁定的不同玩家指令。

开发回放含隐私信息，保留在忽略的 `build/` 中，严禁作为策略输入。只使用自编配置和合成对局做回归。[按赛制保存的资料库](battle-corpus.md)与玩家主动提交的记录单独存放，均未用于训练当前策略。数据准入继续遵循[审核规则](battle-data-review.md)。

## 强度与边界

### 独立比较自动选队

[赛前筛选](../tools/battle-lab/arena/league.cjs) 先用相同的专家策略做 4,516 场对抗。每个赛制的全库候选两两交手，每对交换座位并使用两组种子，另对阵八个重组对手。穷举三队组合，按全部对手的平均得分与表现最弱的四分之一对局组的平均得分加权，前者占三分之二。固定入选名单后，设备侧只在三队中评分和抽样。原有 19 个重点赛制保留该名单。另有 7 个 VGC 赛制通过两轮选队对照。其余赛制沿用完整合法库。玩家可自带队伍，不受 NPC 名单限制。

独立对照每赛制再用 16 套新组合，完整物种组合与初筛对手及选队库都互斥。三种方法分别对阵同一批对手，交换座位，保持双方专家策略、裁判和行动种子相同。共 1,824 场全部结算、重放并颠倒决策调用顺序复核。初筛 59 次、对照 19 次拒绝均为困敌效果触发的换人重选。见[分赛制结果与名单摘要](../research/battle-agent/2026-12-30/rosters.json)。

| 赛前方法 | 胜 | 负 | 平 | 得分率 |
| --- | ---: | ---: | ---: | ---: |
| 从合法库均匀抽取 | 316 | 291 | 1 | 52.06% |
| 全库直接评分 | 293 | 315 | 0 | 48.19% |
| 循环赛筛选后评分 | 356 | 252 | 0 | 58.55% |

按完整赛制配对重抽样 5,000 次，筛选后比全库直接评分高 10.36 个百分点，约 95% 区间为 5.26 至 15.63。19 项中 14 项提高、2 项持平、3 项下降。比均匀抽取高 6.50 个百分点，区间为 −1.23 至 13.90，仍包含零。全部对照均使用合成队伍，不能据此推断真人比赛结果。

### 扩展 VGC 选队和三局两胜

[额外 23 个 VGC 赛制](../research/battle-agent/2026-12-30/rosters-vgc.json) 先打 5,520 场循环赛与重组对照，再用 2,208 场独立比赛比较三种选择方法。每种方法各打 736 场，均匀抽取胜 408 场，完整库直接评分胜 463 场，候选三队评分胜 493 场。相对完整库有 13 项提高、5 项持平、5 项下降，整体差值 4.08 个百分点，按赛制重抽样的约 95% 区间为 −1.77 至 9.10。

首轮 32 场对照至少领先全库 2 分且没有落后均匀抽取的 10 项，再各用 64 套未见对手交换座位复验。每种方法各 1,280 场，候选名单得 848 分，全库得 759 分。只采用两轮都领先的 [7 份名单](../tools/battle-lab/arena/finalists-vgc.cjs)。两轮结果都参与名单选择，不能当作最终部署效果的独立估计。

专家在一组 BO3 里记住最近一次失利时自己的首发和后排位置，每名成员占两位。重新选出时，在失败位置重复首发扣 500 分，重复后排扣 250 分，仍可保留合适的原人选。报名配置稳定，平局和胜利不会写入新的失利记录。对手未公布的配置和指令不会跨局传给策略。

[系列赛对照](../research/battle-agent/2026-12-30/series.json) 固定双方阵容和随机种子。每个 BO3 赛制有 96 套重组对手，交换席位，分别对阵不变和同样会调整的专家。4,224 组对照共 19,690 小局。调整后系列赛得分从 2,223 提至 2,383，得分率从 52.63% 升至 56.42%。490 组改善，330 组下降，其他不变。按整套对手重抽样 5,000 次，差值的约 95% 区间为 2.04 至 5.54 个百分点。全部 11 项的点估计都为正，单项样本不足以保证正收益。

### 合并两项变化后的首次独立验证

[首次组合验证](../research/battle-agent/2026-12-30/holdout.json) 对上述 17 个有变化的赛制各加入 128 套新对手，交换位置。对手在 BO3 全程使用会调整的专家。4,352 组对照共 16,272 小局，旧版得 2,581 分，组合版得 2,876 分。得分率提高 6.78 个百分点，按对手分组重抽样的约 95% 区间为 4.69 至 8.85。16 个赛制的点估计提高，但 2024 G BO3 从 142/256 跌至 105/256。单局选队表现不足以说明整组 BO3 的效果。

### 按整组比赛筛选阵容

把 2024 G 的两个改动拆开，在同一批 256 场系列赛里只换候选名单得 121 分，只加局间调整得 147 分，同时启用得 105 分。旧名单没有保留原库的 3 号队，128 次报名中 99 次选到了 7 号队。评估一组候选时，需要考虑设备实际会选哪一队，以及对手在下一局的反应。

[三局两胜评测](../research/battle-agent/2026-12-30/rosters-bo3.json)在全部 11 个赛制逐项重新筛选。每个赛制先用 48 套新对手，八队各换边打完整系列赛，共 8,448 场系列赛。对每种三队组合，用 1,024 个种子实测 C 选队频率，按该频率计算总得分，同时计入表现最差四分之一对局和均匀抽队时的得分。双方均可在局间调整。

每项再用 128 套不同的对手换边，要求候选相对完整库提升至少 5 个百分点，且按整套对手配对重抽样的 95% 区间下界大于零。只有 2024 G、2024 H、2025 H、2025 J 四个 BO3 赛制达到条件，采用[系列赛名单](../tools/battle-lab/arena/finalists-bo3.cjs)。其余七项保留完整库。加上原有 19 项和额外六个单局 VGC 名单，共 29 项。

名单确定后，每项另取 160 套未参与筛选的对手，换边形成 3,520 组配对。每组使用相同的对手、裁判和策略种子。对手始终开启局间调整。相同选队与策略的结果只需计算一次，合计模拟 8,014 场系列赛、18,805 小局。

| 我方策略 | 系列赛得分 | 得分率 |
| --- | ---: | ---: |
| 完整库，不做局间调整 | 2,082 | 59.15% |
| 第 2 版，沿用单局名单并做局间调整 | 2,304 | 65.45% |
| 完整库，做局间调整 | 2,312 | 65.68% |
| 按系列赛筛选，做局间调整 | 2,516 | 71.48% |

与第 2 版相比提升 6.02 个百分点，按整套对手重抽样 5,000 次的约 95% 区间为 4.63 至 7.44。四项有改动的赛制都提高，其余七项不变。2024 G 独立对照从 164/320 提高到 235/320。对手由同一类专家控制，阵容由已有配置重组，没有用真人比赛训练或估计真人胜率。

[另一次回归](../research/battle-agent/2026-12-30/regression.json)沿用首次组合验证的 17 项赛程。4,352 组配对中，完整库基线得 2,581 分，第 2 版得 2,876 分，修正后得 3,051 分。原先失分的 2024 G 从 105/256 回升至 199/256。这批对手参与了问题诊断，不能重复算进上面的独立验证。

### 固定阵容比较战术

[结果与摘要](../research/battle-agent/2026-12-30/summary.json) 收录每个赛制的胜负、重放摘要、源码和依赖校验值。每组四场，交换双方座位和所持阵容，组内裁判种子固定。分数按胜 1、和 0.5、负 0 计算。区间按整组自助重抽样 2,000 次估计。基线 `basic` 和 `hard` 与专家共享部分估算代码，`power` 是仓库原有的 Gen 4 威力启发式。

| 评测 | 胜 | 负 | 平 | 得分率 | 约 95% 区间 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 新组合阵容对基础档 | 441 | 167 | 0 | 72.53% | 68.42% 至 76.81% |
| 新组合阵容对困难档 | 371 | 237 | 0 | 61.02% | 56.74% 至 65.30% |
| 原阵容库对困难档 | 177 | 124 | 3 | 58.72% | 51.48% 至 65.46% |
| Gen 4 OU 新组合对原有 power | 53 | 11 | 0 | 82.81% | 70.31% 至 93.75% |

新组合用已验证的单只配置重组，完整物种组合与选队库互斥。每个赛制八套，单只配置和物种可能重复。阵容和座位互换评测有意固定配队，用于隔离战术效果。它没有单独测量自动选队相对真人组队的优势。

1,584 场全部结算并从初始配置重放。把双方策略的调用顺序颠倒后重跑，74,751 次行动记录一致。逐步比对行动、搜索节点及有输出的候选分数和权重。6 次已提交的换人因隐藏困敌效果被拒，均由更新菜单重选。仅一场超过 300 回合，最长 319 回合。不同赛制有明显差异，例如原阵容库下第八世代双打对困难档只赢 3/16。少量分赛制对局不构成稳定排名。没有真人对照、天梯等级或对所有策略的胜率下界。有限搜索、隐藏信息、相克和随机结果均可能导致失利。

## 设备验证

[当前设备与页面核对记录](../research/battle-agent/2026-12-30/device.json)显示，ARM7TDMI Thumb 三个策略目标文件的 `text` 合计 28,980 字节，`data`、`bss` 都是 0。此数排除了阵容表、裁判、对接代码、链接运行库和游戏素材。WebAssembly 模块含调用接口，共 49,829 字节。29 个赛制的 231 套候选全量导出为 367,752 字节的决策表，保留 87 套专家候选需 138,504 字节。两张表分别用 87 组选队结果与原生 C 逐一比对。只编译一个赛制的三队需 4,776 字节。

在 mGBA WASM 0.1.1 运行[独立测试卡](../tests/core/ai_cartridge.c)。222 个赛制的 1,500 个输入均匹配 WebAssembly 行动。出招和换人还比对了搜索节点数和所有候选索引、分数与权重的校验值。计时器测量从调用到返回的模拟时钟周期，排除局面编码和校验。栈水位为 8,192 字节，另跑一轮实际开场战斗后为 13,968 字节。开场测试先锁定 NPC 招式，再改变玩家未公开的招式，并核对实际结算和已见招式。

| 任务 | 样本 | 中位数 ms | P95 ms | 最大 ms |
| --- | ---: | ---: | ---: | ---: |
| 按赛制选队 | 222 | 46.9 | 52.1 | 55.4 |
| 预览选出与首发 | 191 | 132.9 | 148.7 | 156.4 |
| 单打 | 596 | 120.4 | 198.2 | 247.8 |
| 双打 | 272 | 258.2 | 359.5 | 478.9 |
| 三打 | 8 | 415.6 | 501.9 | 501.9 |
| 强制替换 | 211 | 26.1 | 31.9 | 38.2 |

中位数取排序后下标 `floor(n / 2)` 的样本，P95 取第 `ceil(0.95 n)` 个样本。小样本数值只描述本次测试。未测实体机、完整游戏画面和声音同时运行的耗时，也没有证明最坏帧时间。

## 复现

从仓库根执行。本次使用 CPU AnyDev、Node.js 22.20.0、Clang 15.0.7、Zig 0.13.0 的 `wasm-ld` 和 `ld.lld`。另需 Python 3.9 以上和 `size`。如果 PATH 里有独立 LLD，构建器优先使用它。工具链差异可能改变二进制大小和摘要。

```sh
pnpm --dir tools/legality-reference install --frozen-lockfile --ignore-scripts --no-optional
python3 tools/battle-lab/arena/build.py --arm
node tools/battle-lab/arena/offline.cjs
node tests/battle-ai.test.cjs
node tests/battle-ai-formats.cjs
node tests/battle-ai-rosters.cjs
node tests/battle-ai-offline.cjs --all
node tools/battle-lab/arena/pack.cjs --format gen9ou --expert
clang -std=c99 -pedantic -Wall -Wextra -Werror -O1 -g -fsanitize=address,undefined -Icore/include core/src/ai_team.c core/src/ai_damage.c core/src/battle_ai.c tests/core/test_battle_ai.c -o build/battle-ai/test
build/battle-ai/test
```

单文件页面含参考裁判、数据、策略和界面，本次构建为 4,185,099 字节。直接提取 HTML 内的对战线程在隔离环境执行，完成 222 次配队和 222 场单局或系列赛，检查了 5,504 个玩家决策局面。

使用 Playwright 和 Chromium 执行 `node tests/battle-ai-browser.cjs` 可核对本地文件在断网下的键盘、触屏、导入、托管、暂停、记录导出、双打和三局两胜。允许用 `OMNI_PLAYWRIGHT_PATH` 指定已有的 Playwright 模块，`OMNI_CHROMIUM_PATH` 指定浏览器可执行文件。Chromium 130 在 1,300 和 390 像素宽度均已通过，包括 200% 字号检查。手机宽度使用浏览器触屏模拟，没有测试实体手机。

选队循环赛和留出对照用以下命令复跑，在 `build/battle-ai/league` 生成结果与候选索引，不覆盖源代码。使用空输出目录，已有赛制的逐项结果会阻止重复写入。可按需分片，在 `screen`、`retries`、`check` 各阶段使用 `--parts N --part i` 分别执行从 0 到 N−1 的所有部分，再启动下一阶段。汇总只执行一次。

```sh
node tools/battle-lab/arena/league.cjs screen
node tools/battle-lab/arena/league.cjs retries
node tools/battle-lab/arena/league.cjs check
node tools/battle-lab/arena/league.cjs report
cmp build/battle-ai/league/finalists.cjs tools/battle-lab/arena/finalists.cjs
cmp build/battle-ai/league/summary.json research/battle-agent/2026-12-30/rosters.json
```

扩展名单和系列赛调整用以下命令验证。各赛制可按上述方式分片运行。

```sh
ai=tools/battle-lab/arena
for phase in screen retries check confirm report
do
  node "$ai/league.cjs" "$phase" --suite vgc
done
cmp build/battle-ai/league-vgc/finalists.cjs "$ai/finalists-vgc.cjs"
cmp build/battle-ai/league-vgc/summary.json research/battle-agent/2026-12-30/rosters-vgc.json
node "$ai/series-eval.cjs" check
node "$ai/series-eval.cjs" report
cmp build/battle-ai/series-96/summary.json research/battle-agent/2026-12-30/series.json
```

首次组合验证对应提交 `46d4915` 的 `holdout.cjs`。在该版本运行 `check` 和 `report` 可复现历史结果。当前版本只需其中 2024 G 的[合成对局计分记录](../research/battle-agent/2026-12-30/prior-series.json)做诊断，读取前会与原报告的摘要比对。以下命令在未运行过实验的工作树复现新名单、独立验证和回归。若已有原版完整赛程，可在回归的 `check` 命令后加 `--reuse build/battle-ai/holdout`，复用已核实且选队、策略都相同的对局。

```sh
ai=tools/battle-lab/arena
evidence=research/battle-agent/2026-12-30
mkdir -p build/battle-ai/holdout
cp -n "$evidence/prior-series.json" build/battle-ai/holdout/gen9vgc2024reggbo3.json
for phase in diagnose screen check validate report
do
  node "$ai/series-rosters.cjs" "$phase"
done
cmp build/battle-ai/bo3-league/summary.json "$evidence/rosters-bo3.json"
cmp build/battle-ai/bo3-league/finalists-bo3.cjs "$ai/finalists-bo3.cjs"
node "$ai/holdout.cjs" check --out build/battle-ai/regression
node "$ai/holdout.cjs" report --out build/battle-ai/regression
cmp build/battle-ai/regression/summary.json "$evidence/regression.json"
```

以下命令重放正式评测。每次写入新目录以保护已有日志。复跑可另选输出目录，或先归档旧的验证目录。

```sh
ai=tools/battle-lab/arena
out=build/battle-ai/validation
node "$ai/run.cjs" bench --format all --bank remix --baseline basic --blocks 8 --seed 4057873497 --out "$out/remix-basic"
node "$ai/run.cjs" bench --format all --bank remix --baseline hard --blocks 8 --seed 4057873497 --out "$out/remix-hard"
node "$ai/run.cjs" bench --format all --bank library --baseline hard --blocks 4 --seed 4057873497 --out "$out/library-hard"
node "$ai/run.cjs" bench --format gen4ou --bank remix --baseline power --blocks 16 --seed 4057873497 --out "$out/remix-power"
for run in remix-basic remix-hard library-hard remix-power
do
  node "$ai/audit.cjs" "$out/$run"
done
node "$ai/run.cjs" verify --file "$out/remix-hard/gen9ou.json.gz"
```

验证卡链接需 ARM7TDMI 兼容的 `libgcc.a`。默认查询 `arm-none-eabi-gcc`，也可以设置 `ARM_LIBGCC` 为该库的完整路径。本次使用 GCC 12.2.1 的 ARM 库。测试结果写入 `build/battle-ai/timing.json`。最后一条命令同时核对上面四组实验的重放、策略文件和测试卡摘要。

```sh
python3 tools/fetch_gba_dependencies.py
node tools/battle-lab/arena/samples.cjs
python3 tools/battle-lab/arena/cartridge.py
node tests/battle-ai-rom.cjs
python3 tools/battle-lab/arena/report.py --out build/battle-ai/summary.json
```

已有的 `summary.json` 保留第 2 版固定阵容评测的源码与测试卡摘要。本轮只调整 BO3 报名候选，固定阵容评测的 19 个赛制都不在变更范围内。无需重跑该评测也能核对当前构建。完成上方选队表、测试卡及[公开页构建](battle-community.md#发布构建)后运行 `python3 tools/battle-lab/arena/release.py`，输出 `build/battle-ai/device.json` 和独立的网站源码包。
