# v3 六幕主线衔接与换房实测

基线 `057edb3`，游戏代码 `f7a3fee`。同环境生产构建从 `Bv220kWB` 更新到 `qtOlCAnu`。本轮按玩家提出的剧情、NPC 和操作连贯性需求开发。原 PRD 的 M7 仍单独计量。

## 1. 实现与验收

| 范围 | 状态 | 实现与验证 |
|---|---|---|
| 六幕委托交接 | 完成 | `src/domain/Campaign.ts:161` 读取当前主线、驻地、委托人和已取得的结果。`src/game/Runtime.ts:115` 在当前委托人的对话内处理玩家选定的驿路。跨城抵达后须亲自交谈接取，同驻地的第四、五幕可向赤穗接着问。接取后六幕都能直接查看本次远征，在地图确认出发。 |
| 剧情承接与岔路 | 完成 | 救回小禾、交付时归档原页、乘灯舟凯旋分别改变相关台词。六座主线地下城各有一句清场后才出现的岔路提示。第三至六幕区分取回信物与交付后的后果。两种结局存档重开后，璃灯分别谈值夜簿和早船。见 `src/data/world-content.json`、`src/ui/HUD.tsx:23` 与 `tests/v3/chapter-handoffs.test.ts`。 |
| 连续移动 | 完成 | `src/game/combat/bindings.ts:271`、`src/game/Runtime.ts:91` 保留过门时仍按住的方向，清掉攻击与蓄力。释放按键、失焦和菜单仍清除对应输入。键盘默认与重绑、触屏和手柄的持有及释放有输入测试。浏览器对比见第 6 节。 |
| FR1.1、FR2.4、FR4.1 的已有专项 | 本轮六条失败已修复 | `tests/v3/m0-hit-feel-config.test.ts` 和 `tests/v3/m1-hit-feel.test.ts` 保留了真实命中、停顿、击退及输入过期的定量断言。项目 v3 键位下，J6 对赫尔实停 9 帧，对骨兵实测倒地并击退 70 px。首房教学改为再次点按轻击和使用实际绑定的跳跃键。 |
| v3 发布验收 | 未通过 | 全量旧套件有 744 条失败，M6 残缺动作与 M7 仍待处理。 |

## 2. 命令结果

| 检查 | 基线 | 本次 |
|---|---:|---:|
| 全量通过 | 432 | 442 |
| 全量失败 | 750 | 744 |
| 全量跳过 | 5 | 5 |
| v3 专项 | 43 / 49 | 53 / 53 |

对比全量 JSON 报告中的测试文件和用例名，分支留下的 744 项失败在基线全部存在。没有新增失败，也没有将用例改为跳过。全量命令使用 `npm test -- --maxWorkers=4 --reporter=json --outputFile=…`。

```text
npm run typecheck
> tsc --noEmit
退出码 0

npx --no-install vitest run tests/v3 --maxWorkers=3
Test Files  7 passed (7)
Tests  53 passed (53)

npm run assets:check
已校验 269 个实际资源，137 张图集，1113 个载入帧。

npm run build
build/app/game-qtOlCAnu.js             839.92 kB │ gzip: 261.20 kB
build/app/load-FRn-V-Qb.js           1,721.56 kB │ gzip: 455.28 kB
✓ built in 510ms
```

浏览器通过正式页面、新旅程、仓库既有的原始存档、键盘和按钮操作，未向游戏注入战斗或剧情命令。新建剑士接第一幕并进首房。随后分段从既有存档实走幕间交接，两种首章结果均到灰港，余下交接分别进入倒月潮井、白骨军径、日核冶场和无王谒见厅。两种结局各自预览、确认、刷新、继续，再和璃灯交谈，全程无页面脚本错误。另有两条从新档到结局的领域层用例通过真实任务、门、记录击杀、交付和读档入口推进。浏览器没有从零连续操作打完六名首领。

复测时先构建并启动本地游戏，再执行下列脚本。改前构建另加 `--before`。脚本使用独立浏览器上下文。

```sh
python tests/v3/chapter-handoffs-browser.py --url http://localhost:8080 --chromium /path/to/chromium --output work/chapter-handoffs
```

## 3. 测试变更

| 用例 | 改写内容 | 依据 |
|---|---|---|
| M0 配置表 | 精确列出 11 个基础层级及 M5 已加的觉醒收束层级，逐行字段检查保留 | FR1.1、FR3.3 |
| M0 赫尔六个真接触 | 使用同一首领检查点，直走后等新版起手，逐次按 J。六次接触与末击 9 帧都保留 | FR1.1、FR5.6 |
| M0 双目标多段、背后招架 | 六槽存档先迁移，将已学烬矛装到 P；左 Shift 招架。保留 4/2 帧、10 帧、50 px 及反击次数 | FR4.1、FR4.4 |
| M1 收尾、缓冲过期 | 每次接触后续按 J；用右键蓄力短释发出实重击。保留 70 px、9 帧、慢放和早 200 ms 输入失效 | FR2.4 |
| v2 `ashen-expedition-retry.test.ts` 的灰港原页提示 | 原句“靠近案台按 G 取回原页”改成“靠近案台取回原页”，已取回时同一句应消失。任务条件、奖励数量和读档断言沿用 | FR4.5 旧键位文案 |

## 4. 设计依据

采用 DNF 官方资料中“主线指向下一处剧情地下城”的做法，保留玩家亲自接取和确认出发的机会。参考开源 ARPG Flare 让对话及商人服务读取已经完成的剧情状态。本项目用现有任务、归档及救援记录决定 NPC 所知详情，沿用原有存档格式。参考资料均公开，新增对白由本项目编写。[DFO 升级与剧情地下城](https://www.dfoneople.com/gameinfo/guide/Start-Leveling%21/Basic-Leveling/Leveling) · [DFO 剧情完成后的 NPC 变化](https://www.dfoneople.com/news/updates/3840/Seon/Scenario-and-Quests) · [Flare 的 Loren 对话与交易条件](https://github.com/flareteam/flare-game/blob/master/mods/empyrean_campaign/npcs/loren.txt)

## 5. v3 余量

- M0–M5 已有候选实现与分项记录，本轮所有 v3 自动专项通过。人工手感验收仍须由玩家完成。
- M6 已接入 25/26 组动作。赫尔换相沿用旧姿势，连枷前两拍仍回退旧帧。[M6 实录](../M6/REPORT.md)
- M7 包括法师整体验收、赫尔以外的五名首领、后续章节房间密度。六幕主线已经可串联，后五名首领的 v3 重做仍待开发。[原 PRD 第 8 节](../../../../docs/v3/PRD-combat-overhaul.md)
- 744 条旧失败包含旧键位、逐帧回放、房间阵容和渲染夹具等多类现象，仍需按 PRD 第 10 节分类。尚未逐项排除真实回归，不能从红灯数推算缺陷数或完成百分比。

## 6. 实机证据

- 同一份游戏存档、相同机位、持续按 D 进入废弃炭窑。以各自进房后的首个观测点为起点，依次记录 0、134、268、402 ms。旧版四次横坐标均为 176，新版为 180.38、219.83、254.90、289.97。两排使用相同裁切范围。[换房连续画面](door-Bv220kWB-to-qtOlCAnu.webp)
- 两份首章存档都交回根誓印。走直路时璃灯提到缺的那声钟；救回小禾时，她请玩家把第七盏灯亮起的消息捎给弦生。[首章直路](keeper-direct-qtOlCAnu.webp) · [带小禾回家](keeper-rescued-qtOlCAnu.webp)
