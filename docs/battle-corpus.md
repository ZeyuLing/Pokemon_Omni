# 按赛制保存的对战资料

本地根目录是 `pokemon_data/`，已加入 Git 忽略清单。`README.md` 是分区表，`index.json` 是机器可读的汇总。赛制采用完整 Showdown ID，年份、规则集和 BO3 后缀均保留。挑战页只提供当前裁判已实现并通过回归的规则。资料库能收录更多历史条目。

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

`metamon/matches.parquet` 和 `vgc/matches.parquet` 存比赛索引。`p1_rating`、`p2_rating` 取双方各自的开局积分。`min_rating` 仅在有排位标记、对战有回合和终局、双方积分均可读时取较低分。单个 replay.rating 不可充当双方积分。`high_pair` 是同一分区有效样本中较低分达到第 90 百分位的候选，包含并列，样本不足 100 局时不打标。此筛法用于安排人工复核优先级，不能认证真人身份。`spl_xvii` 表示比赛 ID 同时出现在联赛公开表中。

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
```

获取脚本默认跳过未明确许可的原始回放镜像。上述命令显式纳入这部分本地检查资料。中断后重跑会续传并核对文件，`--check` 可单独复验。`_sources/` 保留数据卡、跨赛制辅助包和校验收据。`_staging/` 保存原分片，归属于单一赛制的文件优先用硬链接，勿就地修改。混合分片按实际赛制拆出，对字段、日志摘要和重复行数双向比对。当源 `formatid` 为 `MISSING`，仅在日志编号与独立的 `format` 字段一致时恢复分区名，原始内容不变。
