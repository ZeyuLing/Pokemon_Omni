# Pokémon Omni

当前游戏启动：**封面 → A／B／START → 存档菜单 → 继续游戏／新的游戏**。[启动与验证说明](docs/38-title-and-save-menu.md)。`/play` 展示封面，`/play?dex` 保留图鉴直达调试，`/play?opening` 回放开场。

封面现已使用本作专属的“小镇、联盟与财团高塔、神圣之羽”插画，并编译进真实 GBA ROM。[原画及生成记录](assets/title/README.md)。

开场战争现为 **40 单位的原生地图事件演出**，包含训练家、宝可梦、独立招式与后撤接应；旧战争插画已退出播放。[实现、连续 ROM 录像与验证](docs/39-map-war-opening.md)。


多地区、跨表现平台的宝可梦游戏项目。**GBA 是首个交付平台；剧情、人物、战斗与世界进度由可复用游戏核心定义，后续接入 3D 开放世界前端。**当前已有可玩的真新镇 GBA 开场、嵌入游戏的图鉴、网站图鉴及跨平台战斗政策／合法性核心；全地区与完整战斗系统尚未实现。

## 人物像素素材与比例：必须遵守

- **优先复用已核实版本的原生行走素材。** 小智必须是小智的设计，不能用赤红换名充当；记录来源游戏、版本、作者、提取位置与哈希。网上参考图不等于已接入游戏的完整帧表。
- **16×32 是帧画布，不是人物必须占满的高度；“可见高度不超过 22 像素”也不能证明比例正确。** 禁止以大幅插画缩小、强制拉长／压扁或单个高度阈值代替原版头身比例。原生像素素材不做任意缩放，保留头部、肩宽、躯干、腿长和帽子的相对尺寸。
- 每次更换素材，必须与本项目正在使用的火红／归档火箭队原生同龄人物并排比较：同一地面基线、同一场景尺度，检查头身比例、轮廓宽度、脚底位置。成年人作为辅助对照，不能强求不同年龄人物等高。
- 检查正面、背面、左右与全部行走帧；衣服、帽子、头发和调色板前后一致，脚底不随裁剪漂移。碰撞仍基于地图脚下格位，不用整张透明画布判断人物位置。
- 必须构建真实 GBA ROM，检查实际游戏中的人物、NPC、门与家具比例，保留原生 240×160 截图和整数倍最近邻放大对照。尺寸／透明度测试只是基础检查，不能代替视觉验收。
- 未通过比较的素材明确记为待修正，不得声称完成。`ash-kanto-walk-v1` 因比例不合格已退出地图运行时，不得作为其他人物的比例模板。当前改用用户提供的究极绿宝石 IV 小智版原生九帧（XY衣装），不缩放；来源见 [素材清单](assets/source/ash-iv-overworld.json)，训练家卡／画册也已替换为同ROM原生XY正面图，见 [接入验证](docs/44-ash-native-trainer-art.md)。

画册像素质量修正：11张旧生成缩图已撤下，8位改用专用来源像素，阿弘／圣代／小明采用直接编写的80×80原生像素稿，待逐张视觉确认。构建器已禁止插画图集缩图。见 [本轮记录](docs/45-cast-native-pixel-repair.md)。

地图多方向修正：大吾、希罗娜、梨花、阿戴克、卡露乃、丹帝、也慈接入原生四向行走帧；大吾只平移的问题已在实际 ROM 中修复并捕获迈步／转身。哈拉、真鸟和战场士兵仍不合格，画册修复不能代表地图动作完成。见 [四向与行走验证](docs/46-overworld-directional-repair.md)。

## 现在开始游戏

[观看完整开场流程：新游戏至常青市购物、送回博士包裹](http://127.0.0.1:4173/story)。约 14 分 40 秒，连续实际 ROM 录像（先送回博士包裹，之后北行强制触发老人事件），保留对白与游戏音乐；支持章节定位，独立于玩家存档。重新生成：`node tools/record_story_playthrough.cjs`，随后运行 `python tools/encode_story_playthrough.py`（使用本地已有的 `.cache/war-video-runtime` 编码依赖）。录像留在 `build/pallet/story-playthrough/`，不入 Git。

核心玩法已接入**伙伴跟随与骑乘**：两者可以由不同个体同时启用。[试用入口](http://127.0.0.1:4173/play?travel) 包含 179 个可骑乘基础物种，支持加速、完整原生小智坐姿、逐物种四向座位／遮挡和上下骑过渡，不写入正式存档。拉普拉斯等水系可以陆地骑乘，飞行坐骑遵守地面碰撞；冲浪另判权限。当前 179 只已检查四向两帧实际 ROM 画面，全物种跟随、完整水面通行和全部形态尚未完成，详见 [玩法规则与实际范围](docs/47-companion-and-riding.md)。

2026-10-05：跟随与骑乘已拆为两个独立个体，可同时存在；START 与队伍首页改用 Rocket 原生布局／图块，背包伤药先选对象。已开始从两份归档 ROM 批量准备全物种战斗图和队伍图标；**全物种场地动画与全部形态仍未完成**。见 [界面与资产覆盖记录](docs/48-interface-and-species-assets.md)。

运行本地服务后打开 **`http://127.0.0.1:4173/play`**。默认展示独立封面，按 A／B／START 进入存档菜单。`/play?dex` 可直接打开图鉴，无需领取，列表按 B 返回封面。新冒险为少年小智领取皮卡丘，已可探索真新镇、一号道路、常青市，捕捉伙伴、阻止中心的火箭队、购物并送回博士包裹。原生 ROM 为 `build/pallet/omni-pallet.gba`（32 MiB），九个场景；**完整关都一周目尚未完成**。具体操作、验收及战斗简化边界见 [关都一周目开发记录](docs/22-kanto-first-journey.md)。

```powershell
./tools/build_pallet.ps1
node tests/pallet-smoke.cjs
node tools/serve_pokedex.cjs
```

对战与背包现已使用用户归档的西班牙火箭队 ROM 中的真实界面素材，包含战斗场地、状态框、指令／招式框、背包及道具图标。现有存档可直接继续，详情见 [来源游戏界面接入](docs/24-source-game-interface.md)。

战争序章《未竟的和平》已改为五场连续人物演绎（走位、对白、关屏、镜头），音乐换为归档火箭队 ROM 中经曲目核对的经典配乐；保留 22 人立绘画册：[观看序章](http://127.0.0.1:4173/play?opening)、[查看画册](http://127.0.0.1:4173/play?cast)。ROM 标题 L 回放、R 画册；探索 SELECT 切换 1／2／4 倍行走，BGM 由独立硬件计时驱动。任意外部模拟器快进不在原速音乐保证内。角色完整行走／战斗动作仍有未完成项，见 [实际实现与验收边界](docs/36-playable-opening-and-cast.md)。

用户已确认：首个版本必须生成真实 `.gba`，但整个项目不能绑定 GBA 引擎。以西班牙火箭队 Dragonsden 2.1 的羁绊概念、究极绿宝石系列的对战与难度体验为参考。究极绿宝石 5.6–5.8 的后续创作者分支独立记录，不与原团队版本混同。

游戏内图鉴当前有 15 个资料页面，仍有中文化、培养覆盖与羁绊规则等未完成项；逐项状态见 [游戏内图鉴验收](docs/15-in-game-pokedex-status.md)。

用户提供的究极绿宝石 5.8 神战永久超进化版已本地归档。35 个来源形态及 140 张原始像素图已接入网站与实际 GBA 图鉴，包含 10 个神兽形态记录；数据提取依据、原版进化条件和未完成的战斗规则见 [5.8 形态接入](docs/18-ultra-emerald-source-forms.md)。

小智在获得真正肉身前“不会长大，其余如常人”，后续由神兽赋予肉身后可成长，主线跨少年、青年和中年；认知与战斗的现实依据及提案见 [AI 训练家设计](docs/33-ash-ai-design.md)。未写的红莲后历史保留日期和经过的空白。

剧情当前基线见 [战争末期与冠军政治](docs/32-first-journey-world-premise.md)：一周目处于第一次世界大战末期，距红莲事件几十年，年份未定；世界赛与联邦行政权挂钩，小智与赤红的 AI 身份为编剧秘密。下述为早期旅程与技术实现历史，战争与各方动向已接入序章；完整政治剧情尚未实装。

此前 v0.2 设计：少年小智从真新镇出发，保留经典旅途与组织事件，在后续周目跨多年成长为青年。政府、联盟与地区组织的政治冲突逐步深入。参见 [剧情方向](docs/19-narrative-direction.md)、[经典开场与人物成长](docs/20-cast-and-opening.md)、[年代与政治结构](docs/21-era-and-political-arc.md)、[经典起点及历史参照研究](research/narrative/2026-09-20-classic-era-review.md)。上一稿的青年研究站助手与救援车开场已撤下。少年小智与皮卡丘的开场已部分落地，后续跨年成长、政治主线与完整动画演出仍未实现，也没有声称已通关全部参考改版或看完全部动画。小智三个年龄阶段的 [美术规格](docs/23-ash-age-design.md) 已起草；本轮新增少年立绘初版；完整行走图与年龄阶段动画仍未完成，地图上仍用占位像素。

## 挑战对战 AI

[进入公开挑战页](https://omni-battle-lab.rosy-quail-2713.chatgpt.site) · [VGC 三局两胜](https://omni-battle-lab.rosy-quail-2713.chatgpt.site/#format=gen9championsvgc2026regmabo3&level=2) · [自愿提交与撤回](docs/battle-community.md) · [本地分赛制资料库](docs/battle-corpus.md)

赛前会列出出战人数、等级、队表可见范围和主要条款。对战在浏览器运行，公开页仅在打完后经玩家明确同意才接收研究记录。以下命令可生成完全离线的版本。

可从第 1 至第 9 世代的 222 个赛制中选择，使用自动分配的阵容或导入自己的队伍。AI 在赛前解析条款，自动选队、携带道具、安排首发和每回合指令。NPC 会在玩家输入前锁定行动。单打、双打和三打都可手动对战或全程托管。11 个三局两胜赛制会依据本方上一场失利调整选出。

公开页第 2 版在 26 个赛制使用筛选过的专家阵容。当前源码和离线版在 29 个赛制使用专家候选名单，其中 4 个赛制按[完整三局两胜赛果](docs/battle-agent.md#按整组比赛筛选阵容)筛选。其余赛制由 AI 从各自的完整合法阵容库评分选队。

本地 `pokemon_data/index.html` 按 45 个赛制组织公开资料。赛事和双方高分候选可在本地逐回合查看。Git 中只保存[来源清单](tools/battle-lab/corpus/sources.lock.json)、程序和[汇总数据](research/battle-data/2026-12-30/summary.json)。

```sh
pnpm --dir tools/legality-reference install --frozen-lockfile --ignore-scripts --no-optional
python3 tools/battle-lab/arena/build.py
node tools/battle-lab/arena/offline.cjs
```

打开 `build/battle-ai/challenge.html`，或执行 `node tools/battle-lab/arena/challenge.cjs --format gen9ou`。浏览器使用本地裁判。开场游戏的简化战斗已复用这套 C 策略，完整跨世代结算仍在离线挑战页和开发机。参见[构建依赖、实测强度和设备预算](docs/battle-agent.md)。

## 阅读入口

持续维护的 [世界与人物设定集](docs/story/README.md) 已建立：包含九个现代地区及洗翠的来源地图图册、80 份人物／伙伴档案、23 个正文／已定背景／原型事件，另有 1 项已确认、场景未写的未来成长方向。可直接在本地打开 [世界地图](http://127.0.0.1:4180/)、[人物档案](http://127.0.0.1:4180/characters.html)、[世界线](http://127.0.0.1:4180/timeline.html)、[劲敌选角](http://127.0.0.1:4180/rivals.html)。世界赛消息后的多劲敌培养方向已采用，具体新选角与阵营关系见 [研究提案](docs/35-kanto-rivals-and-succession.md)。未运行时，按设定集文档构建并启动独立本地服务。地图按地区分幅，全球大陆布局尚未定稿；人物未创作的生平保持空白。

故事编写入口：[一周目当前背景](docs/32-first-journey-world-premise.md)、[人物年龄与主时间线](docs/26-master-timeline.md)、[前史《虹羽之约》](docs/25-rainbow-covenant-prologue.md)、[《红莲事件》修订正文](docs/30-cinnabar-incident.md)。2026-09-25 已按用户同意的方向落实人物选角及事件因果；这些是故事文档，尚未编入可玩剧情。公历、师承、政治职务及新经历属于本作设定。原 [工作提纲](docs/27-kanto-purge-outline.md) 留作研究记录。

地图制作依据：[世界地图审计与来源核对](docs/28-world-atlas.md)。**旧世界概念图已撤回，禁止用作游戏地图底图。** 当前新增《火红》固定版本的关都格位图、南部八张地图连接记录和来源哈希；这不是完成的全球地图。人物参考见 [已采用的前史选角与原作差异](docs/29-prehistory-cast.md)。

1. [调研结论与证据边界](docs/01-research.md)：引擎选型、硬件限制、版本核实。
2. [素材与工具目录](docs/02-resources.md)：来源、用途、适配成本和署名要求。
3. [工程架构](docs/03-architecture.md)：引擎、世界、数据、存档、中文和容量设计。
4. [公平对战、AI 与难度](docs/04-battle-ai.md)：信息隔离、AI 研究和验收方案。
5. [羁绊进化设计](docs/05-bond.md)：火箭队名单核对状态和后续设计边界。
6. [地区与剧情覆盖](docs/06-world.md)：独立世界线改编、经典素材覆盖与开放世界降维。
7. [里程碑与验收](docs/07-roadmap.md)：先做可验证的双地区垂直切片，再扩大内容。
8. [开发环境与当前状态](docs/08-development.md)：可复现步骤、未完成事项。
9. [来源索引](research/sources.md)、[待核实问题](research/open-questions.md)。
10. [跨平台核心契约](docs/09-portable-core.md)：状态所有权、剧情/人物/战斗复用、GBA 迁移与 3D 接入。

## 已落地的目录

```text
config/                 项目约束、规则、难度、羁绊的 JSON 设计样例
core/                   平台无关 C99 政策与合法性运行时
adapters/               GBA、无画面宿主和未来 3D 平台接入约定
content/regions/        地区注册表；没有伪装成完成地图的空数据
content/                地区、剧情、训练师和物种数据的组织约定
assets/                 素材导入规约及已下载的研究样本
engine/                 GBA 平台候选引擎接入；不是共享游戏核心
research/               来源清单、证据快照、下载哈希和未决问题
docs/                   中文调研与实现规格
tools/                  资源抓取与骨架校验 PowerShell 脚本
tests/                  核心运行测试与后续真实 ROM 验收约定
```

`config/*.json` 是设计数据，当前没有 ROM 运行时代码读取这些文件。`content/regions/index.json` 的优先级是交付顺序，不是裁剪最终地区目标。

## 当前可执行的检查

```powershell
./tools/fetch_research.ps1
./tools/validate_scaffold.ps1
./tools/test_core.ps1
node tools/legality-reference/test.cjs
```

下载器只取固定上游提交的少量文档、配置源码和第九世代御三家美术样本，记录 SHA-256；不会安装工具、下载游戏 ROM 或执行上游代码。校验只验证骨架与样本完整性，不代表游戏已构建或公平 AI 已实现。

GBA 适配候选底座：`rh-hideout/pokeemerald-expansion`，`expansion/1.17.0`，提交 `e8bd1cd7b03fc032ea37e3ecd38b379b5d01a1e7`。依据发布页对应提交链接和该提交的源码核实。它不是现成的跨平台游戏核心；需逐域抽离和一致性验证，正式接入保留 Git 历史并锁定工具链。

## 项目原则

- 共享核心拥有剧情、人物关系、对战和世界进度；平台负责输入、画面、音频、物理与存储设备。禁止核心依赖 GBA 全局变量、地图坐标或未来 3D 引擎对象。
- 全地区、全图鉴是最终内容目标；32 MiB 是 GBA 平台预算，不是整个内容库或 3D 平台上限。尚未证明 GBA 全内容可同时装下。
- 困难以上禁战斗背包与免费提示换人，各机制独立次数；疯子允许公开的永久 Mega 首领特权，AI 信息权限不随难度扩大。
- 官方赛制严格禁用原创羁绊形态；自定义 Omni 赛制允许羁绊，但不宣称是官方 VGC。
- 第一至第九世代内容作为基线，另行清点 Z-A 等已发布内容。2027 年新作只预留，不编造未公布地图、数值或剧情。
- 每项素材记录来源与署名；借鉴其他改版的设计，不把其成品 ROM 当成可直接合并的源码库。

最新规则和已实现边界见 [对战政策与合法性](docs/10-battle-policy-legality.md)。本地验证使用 Zig 0.13.0，运行脚本支持 `-Zig` 指定路径。

## 可运行的图鉴

图鉴核心、中文内容编译和交互预览已实现。特殊形态独立展示与登记；预览调用与 GBA 同源的 C 核心。当前参考目录覆盖 2,419 个物种／形态／状态条目，正常列表显示 1,598 条，隐藏 821 条普通极巨化状态参考。含 1,025 个全国编号物种、97 条 Mega、34 条超极巨化、63 个霜奶仙组合、23 条作者资料支持的羁绊参考和 35 条究极绿宝石改版形态。官方参考部分已与 1,579 条 PokeAPI 形态记录、1,302 条日本官方图鉴记录全部对账。23 条羁绊已核对用户与作者 ROM 的物种记录并提取正背面图，精确版本、招式及项目规则缺口仍保留；详见 [实现与验收](docs/12-pokedex-implementation.md)。

```powershell
./tools/build_pokedex.ps1
node tests/pokedex-wasm.cjs
node tools/serve_pokedex.cjs
```

在浏览器打开 `http://127.0.0.1:4173`。网站支持收藏、最多四形态对比、排序、招式筛选，以及 987 套有来源并通过个体组合检查的培养方案，覆盖 324 个精确形态。图鉴与培养方案仍保留来源、剧情获取和正式规则的缺口提示。

独立 GBA 图鉴已经链接为真实的 24 MiB ROM，包含中文界面、1,598 条可见目录、离线图片、招式与培养页、形态筛选和双槽 SRAM 保存，已在 mGBA 验证。生成后可从网站 `/gba` 直接运行或下载，完整冒险游戏和真机验证仍待完成。

```powershell
python tools/fetch_gba_dependencies.py
./tools/build_gba.ps1 -Python python
node tests/gba-smoke.cjs
```

构建依赖、操作、主游戏事件接口、保存契约及已知边界见 [GBA 图鉴与培养方案](docs/13-gba-dex-training.md)。内容与旧版验证记录见 [图鉴实现](docs/12-pokedex-implementation.md)。

用户实际游玩版的羁绊原图与数值核对见 [ROM 提取记录](research/rocket-rom-extraction.md)。ROM 与 92 个变体 PNG 均只保存在本地；Git 中保留可复现提取脚本、哈希清单与差异记录。
