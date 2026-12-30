# 历史赛制的赛前规则

[历史赛制表](../tools/battle-lab/arena/archive.cjs) 补充固定裁判 `pokemon-showdown@0.11.11` 已下架的 17 个报名入口。历史版本只用来核对条款。运行时在载入规则前把本地定义加入裁判配置，网页与命令行使用同一组定义。没有从回放文本执行代码，也不用相近的现行赛制静默替换旧 ID。

## 核对依据

下列链接均指向上游对应提交。VGC 采用双打，统一等级 50，选 4 只，物种及道具限制沿用 Flat Rules。BO3 采用强制公开队表和三局两胜。单局以裁判实际广播的信息为准，允许双方选用公开队表的赛制在本页默认关闭。这里复用固定版本的招式和伤害结算，不复现历史服务器错误、天梯匹配或赛事计时。

| 原赛制 | 查验的上游定义 | 执行差异 |
|---|---|---|
| 2024 / 2026 F | [2024 年 3 月](https://github.com/smogon/pokemon-showdown/blob/b585a966687b43ec5264f22705d21daeec8a41d1/config/formats.ts) · [2026 年 2 月](https://github.com/smogon/pokemon-showdown/blob/a6c45ecb45d859df35e72fee30d61204f49bdd45/config/formats.ts) | 不开放受限传说名额。|
| 2024 / 2025 G | [2024 年 7 月](https://github.com/smogon/pokemon-showdown/blob/29f3fa6b3c2b14dbf38c85ee17382be0e53126c8/config/formats.ts) · [2025 年 2 月](https://github.com/smogon/pokemon-showdown/blob/4cdd0d535cee86ee67af2b7992f3ee1fbd2831b5/config/formats.ts) | 最多 1 只受限传说。2024 单局已由固定裁判提供。|
| 2024 / 2025 H | [2024 年 10 月](https://github.com/smogon/pokemon-showdown/blob/07a496376195f222b7c6b2699e264b68c37d3bc4/config/formats.ts) · [2025 年 10 月](https://github.com/smogon/pokemon-showdown/blob/42861c0c9bc368ebd23e925a72d5eb55cae20392/config/formats.ts) | 额外执行 Sub-Legendary、Paradox 和四只单列成员的禁用条款。|
| 2025 / 2026 I | [2025 年 6 月](https://github.com/smogon/pokemon-showdown/blob/6007bdc0b906a68c45454a61eb52165df038c56b/config/formats.ts) · [2026 年 4 月](https://github.com/smogon/pokemon-showdown/blob/cbe2e8bc8c48d6c858113de44a7761c7017531fa/config/formats.ts) | 最多 2 只受限传说，禁用幻之宝可梦。2025 单局已由固定裁判提供。|
| 2025 J | [2025 年 10 月](https://github.com/smogon/pokemon-showdown/blob/42861c0c9bc368ebd23e925a72d5eb55cae20392/config/formats.ts) | 受限传说与幻之宝可梦共用 2 个名额。单局闭队表。|
| 第三世代 OU 禁用班基拉斯 | [2018 年 3 月赛制](https://github.com/smogon/pokemon-showdown/blob/1e4285cbafd3be2b2bd6fbbfa91851aa4718ce3e/config/formats.js) · [Standard 条款](https://github.com/smogon/pokemon-showdown/blob/1e4285cbafd3be2b2bd6fbbfa91851aa4718ce3e/mods/gen3/rulesets.js) · [Uber 名单](https://github.com/smogon/pokemon-showdown/blob/1e4285cbafd3be2b2bd6fbbfa91851aa4718ce3e/mods/gen3/formats-data.js) | 在当时 OU 的禁用名单上加班基拉斯，沿用当时的换人顺序等条款。使用现代 Obtainable 检查可获得性。第三世代没有心情不定特性，已核对 15 个 Uber 形态。|

同一 ID 的赛季内也会有规则修订。上表指明具体参照日期。`live_rules` 只表示当前入口能运行该规则集，不能推断历史回放在新裁判中逐帧一致。赛前解析器和组队验证器会分别检查主规则和完整禁用列表。交叉测试用完全相同的队伍验证不同规则下的准入变化，见[规则及公平性测试](../tests/battle-ai.test.cjs)。
