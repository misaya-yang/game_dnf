# AGENTS.md

- 原创横版动作 RPG（Phaser 4 + TypeScript + Vite + React）。可借鉴 DNF、艾尔登法环等游戏的机制，但不得使用其角色、名称、画面、音频或 UI。
- 当前设计依据是 `docs/v3/PRD-combat-overhaul.md`。它高于 `HANDOFF.md`、`docs/v2/*` 与 README 中的旧说明（作废项见 PRD 附录 A）。所有设计决策已定，不要再提备选方案。
- 手感原则：夸张优于真实。"真实接触点"只用来定位特效与音效，不是压低停顿、震屏、击退或特效的理由。
- PRD 第 7 节"禁止的捷径"任何一条都不能出现：不为演武场或测试环境写分支、不跳过或弱化测试、不写自证测试、不留 TODO、不顺手重构、不引入新运行时依赖。
- 旧测试按 PRD 第 10 节处理：存档、任务、经济、资源清单、UI 焦点类测试不得改期望；记录 2.1 手感数值的测试可以改写或删除，但每一处都要登记。
- 每个里程碑结束时按 PRD 第 11 节写 `design/playtest/v3/<里程碑>/REPORT.md`，证据必须真实存在。
- 存档键 `ashen_oath_v2` 必须保持可读；默认地址 `http://localhost:8080/` 关联玩家存档，不要改端口或主机名。
- 不提交 `build/`、`node_modules/`、浏览器存档或缓存。新素材（图、音效）的来源与许可写入 `LICENSES/` 与 `design/ART_AND_AUDIO.md`。
- 提交前运行 `npm run typecheck`、`npm test`、`npm run assets:check`、`npm run build`。改了图集或新增任何素材文件，先运行 `node tools/check-assets.mjs --write`。
- 自动测试不能代替实玩：涉及手感的改动要附改前改后逐帧拼图（`tests/v2/combat-browser.py`）。
