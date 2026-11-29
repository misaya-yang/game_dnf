# M3 · 敌人分层、房间波次和预警（候选，未发布）

## 已实施
- 五个范围内房间：拾炭小径 6/2/0、废弃炭窑 9/3/0、藏灯树洞 5/2/1、浅灰渡口 9/3/0、桥栏囚笼 5/2/0（怪/波/精英）。后续波不生成、不碰撞、不给奖励，当前波全死才入场。最后一波清完一次 room_clear；有救援目标仍须开笼或护送，首领房与余下房间配置 hash 对齐 138bf39。
- 经验烬魂用房间独立倍率分配、整数尾差归入固定位置，标准难度每房原始 70、108、115、76、34；其他地下城不变。不改共享奖励。旧在途远征保持原阵容和已结算 ID；新远征标记可回档，存档键不变。
- 杂兵新首章用单招、0.4–0.6 秒起手和 ≤20 架势。两类进攻名额分开统计，实际前摇或有效最多两杂兵、一精英。杂兵击杀飞出、碎屑与淡出；精英暗金描边；战斗后景降 22%、角色边缘加线。
- 常规敌近战默认不生成地面图和瞄准圈；开放辅助仅显示窄轮廓。远处大范围打击改地裂，武器 2 帧亮光跟真实攻击起手，危招用红色与独立音色。无专属音的起手按招式稳定派生，不改变机制触发音。
- 30 种：杂兵 ashbone、thornhound、moth、drownedglider、frostdead、icecharger、furnaceimp、ringshade；远程 cinderbow、censer、harpooner、frostseer、moltenarcher、starseer；精英 rootguard、bellpilgrim、bellsentinel、brineknight、tidepriest、bonewyrm、forgesmith、suncolossus、hollowblade、oathbreaker、toll_sawyer、mute_bailiff、salt_lamplighter、white_flag、chain_custodian、unwritten_shadow。6 个 boss 保持既有 boss 标志，不写 tier。
- 仍须精确补齐精英两拍动作选项与危招新声音的浏览器实证。其他地下城敌人数据不改配队、不改旧任务，不声称旧章节整套重做。

## 证据
- 专项 7 条通过；加 M2 共 19 条。覆盖实击波次、两处救援与奖励保护、12 人压力的模拟时钟满 30 秒、显示策略、旧档、显式分类；不重跑旧手感全量。
- Air 原生 Chrome 候选 `BjoyPkQu`（随后加声音，见最后记录）：真实从新旅程用 E 接任务，清完两波 6 敌，220 HP、70 XP、70 烬魂、1 炭屑，无网页或资源报错。实图 [第一波](path-wave1-BjoyPkQu.jpg)、[第二波](path-wave2-BjoyPkQu.jpg)、[清房](path-clear-BjoyPkQu.jpg)，逐步原始档 `work/v3/m3-native-1644/0`。
- 独立负载夹具只替换首房 12 个同波敌，在真实 Chrome/Apple M4 Metal 跑同一 Phaser 代码及全部特效；12 只仍在场，141 个真实 rAF，平均 16.78 ms（约 59.58 fps），P95 16.80 ms；第 95 百分位单步更新 2.00 ms。不是正式关卡或发布物。[原始读数](performance-ywOlE_tY.json)。
- M3 补完：精英回斩使用同一实碰撞拍（间隔 0.39 秒，动画重放），普通敌在标准难度仍不超出 0.6 秒实际前摇。8 条 M3 专项全过。原有特殊场地机制不改判定，首领专属司令信号开始由 M4 接管。
