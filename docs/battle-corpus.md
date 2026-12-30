# 按赛制保存的对战资料

本地根目录是 `pokemon_data/`，已加入 Git 忽略清单。双击 `index.html` 可以按世代、来源和赛制编号查询。点击赛制编号打开本地目录，点击“挑战”打开同赛制的公开页面。链接只含赛制编号与难度。`README.md` 是分区表，`index.json` 是机器可读的汇总。赛制采用完整 Showdown ID，年份、规则集和 BO3 后缀均保留。[历史规则](battle-archived-rules.md)单独注明了参照日期。

## 直接复盘

在本地资料库选择“双高分候选”或“SPL XVII”，再点某个分区的“复盘”。按双方最低开局积分、最少回合或 ID 筛选。选中比赛可用时间轴、左右方向键或按钮查看，胜方在最后一回合显示。“此前的上场和形态变化”只列出时间轴之前的事件。支持现代浏览器直接从磁盘加载，需要 gzip 解压流，无需网络、账号和本地服务。

[本批校验记录](../research/battle-data/2026-12-30/summary.json)覆盖 91 个固定源文件和 650 场独立赛事记录。45 个赛制的原始回放、VGC 及 SPL XVII 按赛制与 ID 去重，共 3,707,361 场。其中 387 场同时见于大型回放集和赛表。大型回放集中 491 条未核实完整终局，保留原始日志但不纳入高分筛选。3,003,985 场可确定排位、终局和双方开局积分，27,818 场双方均达到 1800 分。

[复盘覆盖统计](../research/battle-data/2026-12-30/reader.json)含 33 个有合格记录的分区，302,155 场双方高分候选和 650 场 SPL XVII。此次两个精选集合之间没有重复 ID。419 个分页共列出 6,896,817 回合，包含 14,864 场不足 5 回合的短局。其余分区仍能打开原始数据。第 5 至第 8 世代 OU 只有赛事记录。这批数据没有人工训练批准。

复盘摘录旁观日志中的上场、招式、状态和部分效果，去掉聊天、昵称和玩家 ID。事件有时由技能或其他效果触发，不能当作指令标签。页面不会补出未展示的真实队伍、所选指令、胜负原因或模拟器内部随机状态。短局、高积分、公开队表都不能独立证明比赛质量。

## 来源与使用范围

|来源|本地内容|使用边界|
|---|---|---|
|[Metamon 原始回放](https://huggingface.co/datasets/jakegrigsby/metamon-raw-replays)|每个赛制的 `metamon/raw/*.parquet`，旁观日志与原字段|数据卡没有给出明确再利用许可。仅用于本地查验，不默认进入训练或分发。|
|[Metamon 解析轨迹](https://huggingface.co/datasets/jakegrigsby/metamon-parsed-replays)|`metamon/赛制.tar.gz` 和 `views.parquet`，按比赛 ID 关联归档中的视角序号|CC BY-NC 4.0。队伍和动作可能是重建结果。只用于非商业研究，沿用[逐条审核](battle-data-review.md)。|
|[朱紫 VGC](https://huggingface.co/datasets/cameronangliss/vgc-battle-logs-sv) 和 [Champions VGC](https://huggingface.co/datasets/cameronangliss/vgc-battle-logs)|各目录下 `vgc/logs_*.json`，保留数据集原始结构|对应仓库的数据卡标注 MIT。原始记录可能包含玩家名、聊天和公开队表，按受限本地资料处理。|
|[SPL XVII 赛事索引](https://www.smogon.com/forums/threads/spl-xvii-replays-and-usage-stats.3776148/) 的 [ReplayInfo 表](https://docs.google.com/spreadsheets/d/1IxGtPXFACsmhlr7_NyOFnbW61TY6mlKKNnK1vQL5EaQ/edit?gid=1390524772)|`spl-xvii/replays.jsonl`，第 1 至 9 世代 OU。以公开赛表中的 650 个独立比赛 ID 为界|通过 [Showdown JSON API](https://github.com/smogon/pokemon-showdown-client/blob/master/WEB-API.md) 核验公开状态并去掉聊天。赛事出处是筛选高水平比赛的依据，不能推定私有队伍、训练授权或逐步最优。|

公开挑战页没有携带这些资料。研究拒绝、撤回和批准均按来源和具体内容生效，收录只表示可供检查。多个视角以及来自不同来源的同局不能跨训练集、验证集、测试集重复计入。同一 BO3 也应整组划分。

## 查找比赛

在项目根目录用 Python 3.11 或更高版本运行。查询只读取本地文件。

```sh
python3 tools/battle-lab/corpus/query.py --format gen9ou
python3 tools/battle-lab/corpus/query.py --format gen9ou --min-rating 1800 --limit 20
python3 tools/battle-lab/corpus/query.py --format gen4ou --spl
python3 tools/battle-lab/corpus/query.py --format gen9ou --spl --id smogtours-gen9ou-900666
```

当前 CPU 开发树已在忽略的 `build/open-arena/deps` 安装查询依赖，可在上述命令前加 `PYTHONPATH=build/open-arena/deps`。在其他设备上按下方依赖清单安装。

`metamon/matches.parquet` 和 `vgc/matches.parquet` 存比赛索引。`p1_rating`、`p2_rating` 取双方各自的开局积分。`min_rating` 仅在有排位标记、对战有回合和终局、双方积分均可读时取较低分。单个 replay.rating 不可充当双方积分。`high_pair` 是同一分区有效样本中较低分达到第 90 百分位的候选，包含并列，样本不足 100 局时不打标。此筛法用于安排人工复核优先级，不能认证真人身份。`spl_xvii` 表示比赛 ID 同时出现在联赛公开表中。

重建包 `views.parquet` 的 `id` 是原始归档键。`view-links.parquet` 用 `member_id` 保留该键，`id` 列提供同赛制内唯一的原始比赛编号。先匹配完整键，找不到时仅允许去除一次十进制前缀，仍需赛制和独立比赛编号都相符。5,330,997 份视角中有 1,747,900 份借此补上关联，最终对应 2,614,323 个原始比赛 ID。44,373 场有多个归档键，需要整组去重。13,632 份未匹配视角的编号列为空，单独保留。不能把归档键数或视角数当成独立比赛数。

使用赛事来源做强手评测时，先检查胜负、提前退出、判负、失误和有限信息。只向策略暴露当时该侧可以获得的资料。未来回合、对面未展示配置、双方已提交指令与真实随机数均须隔离。

## 复现

四个公开仓库的快照、字节数和上游摘要锁定在 [sources.lock.json](../tools/battle-lab/corpus/sources.lock.json)。[联赛编号列表](../tools/battle-lab/corpus/spl-xvii.txt) 只保存公开编号。下面流程会读取约 42 GB 源数据，预留分区、索引和中间空间。建议在独立环境安装依赖，需 GNU tar 及已构建的[挑战页版本清单](battle-community.md)。

```sh
python3 -m pip install -r tools/battle-lab/corpus/requirements.txt
python3 tools/battle-lab/corpus/test_corpus.py
python3 tools/battle-lab/corpus/fetch.py --include-unlicensed-for-inspection
python3 tools/battle-lab/corpus/tournament.py
python3 tools/battle-lab/corpus/partition.py
python3 tools/battle-lab/corpus/views.py
python3 tools/battle-lab/corpus/catalog.py
python3 tools/battle-lab/corpus/book.py
python3 tools/battle-lab/corpus/reader.py
node tests/battle-corpus-browser.cjs
node tests/battle-corpus-reader.cjs
```

最后两条测试使用 Playwright 和 Chromium，在断网上下文中检查目录、筛选、分页、普通对局和一回合对局。可用 `OMNI_PLAYWRIGHT_PATH` 与 `OMNI_CHROMIUM_PATH` 指向已有安装。更新源数据后在新的资料目录重建。先生成汇总，再生成复盘页，最后逐页验证摘要、选局门槛、页码、回合与集合完整性并在首页加入复盘链接。

获取脚本默认跳过未明确许可的原始回放镜像。上述命令显式纳入这部分本地检查资料。中断后重跑会续传并核对文件，`--check` 可单独复验。`_sources/` 保留数据卡、跨赛制辅助包和校验收据。`_staging/` 保存原分片，归属于单一赛制的文件优先用硬链接，勿就地修改。混合分片按实际赛制拆出，对字段、日志摘要和重复行数双向比对。当源 `formatid` 为 `MISSING`，仅在日志编号与独立的 `format` 字段一致时恢复分区名，原始内容不变。
