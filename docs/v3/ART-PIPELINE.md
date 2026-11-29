# 美术管线：用 GPT Image 2.6 出动作与特效

配套 [PRD-combat-overhaul.md](PRD-combat-overhaul.md) 的 E2、E3、E5、E6 与里程碑 M6。出图由人在 ChatGPT（GPT Image 2.6）中完成，Codex 负责对齐、打包与接入。

## 1. 结论：GIF 有用吗？

GPT Image 2.6（2026-11-04 发布）新增动图输出。对本项目，**它适合做动作预演，不适合直接做游戏精灵**。

| 用途 | 是否推荐 | 原因 |
|---|---|---|
| 动作预演：先看一个招式的动态和节奏是否成立，再决定画哪些关键姿势 | 推荐 | 几分钟就能看到动起来的效果，比写文字描述更快对齐想法 |
| 循环特效参考（火焰、光环、符文） | 可以试 | 作为参考或占位；正式素材仍需透明 PNG |
| 直接作为角色或敌人的游戏动画 | 不推荐 | 见下方四点 |

不直接用 GIF 做精灵的原因：
1. **透明只有全透或不透两档**，边缘会出锯齿，在深色背景上尤其明显（TJ Robertson 实测）。
2. **每帧最多 256 色**，手绘质感的渐变会出现色带或抖点。
3. **所有帧时长相同**。动作手感依赖"起手停久一点、接触一闪而过、收势再停"，这需要逐帧设定时长，GIF 给不了。
4. **帧间会漂移**：实测较小的图里各帧位置偏差 3–11 px，必须再用工具对齐。

正式素材用 **Sunburst 变体出透明背景 PNG 序列帧图**：同一位作者实测其透明序列帧图明显好于 GIF，Flare 变体则有杂点和多余的运动线条。

> 资料可信度：发布日期与 Flare（偏速度）/ Sunburst（偏质量）两个变体有多方一致的报道。API 参数（`output_format: "gif"`、`frame_count`、`frame_duration_ms`）、帧数上限（16 还是 64）、编辑接口是否支持 GIF，各来源说法不一，**使用前以 OpenAI 官方 API 文档为准**。官方没有公布"序列帧图"这一输出类型，透明序列帧图是靠普通提示词得到的。来源见 PRD 附录 B。

## 2. 现有素材的问题

- 剑士每个攻击只有 4 张姿势，站姿几乎不变（PRD 1.2）。
- 敌人每个动作 3 张，赫尔 5 个招式共用 4 套动画（PRD 1.3）。
- 人物只占 512 px 帧格高度的约 25%，分辨率浪费，细节糊。
- 人物与高细节背景明度接近，没有描边或边缘光，轮廓不清。

## 3. 制作流程

1. **定参考图**：每个角色先出一张标准参考图（正侧面、中性站姿、透明背景），之后所有序列帧都把它作为参考图输入。不换参考图、不换画风描述。
2. **先用 GIF 预演**（可选）：对新招式先出 6–9 帧动图，确认动作和节奏成立。
3. **出关键姿势序列帧图**：用 Sunburst、透明背景，固定网格（如 4×2），每格一个姿势，提示词里写明"脚底位置不变、身体比例不变"。原图按第 5 节的文件名放进 `assets/sprites_v3/raw/<角色>/`，Codex 只认这些文件名。
4. **质检**：按第 7 节清单逐项检查，不合格的单格单独重出，不整张重来。
5. **对齐与打包**（M6 需要新写的工具，放在 `tools/`）：
   - 检测每帧脚底锚点（不透明像素最低处的水平中心），把所有帧对齐到同一锚点，偏差 ≤2 px。
   - 裁掉多余透明边，按引擎现有图集格式打包。
   - 每帧时长与"起手 / 接触 / 收势"阶段标签写入动作数据（与 `src/game/animation/motion-data.json` 同类文件），时长由动作数据决定，不依赖图片。
6. **入库**：运行 `node tools/check-assets.mjs --write` 更新清单，必要时重烘遮挡表（见 README）；许可与生成方式记入 `design/ART_AND_AUDIO.md`。
7. **实机审查**：在演武场以实际大小、实际背景检查，并与旧版逐帧对比。

## 4. 提示词模板

英文提示词对画面细节的控制通常更稳定，下面用英文，中文为说明。尖括号部分按角色替换。

### 4.1 角色参考图

```
Use the attached image as the character reference. Redraw the same character as a clean game sprite reference:
full body, strict side view facing right, neutral combat stance, feet flat on the ground,
character height fills 70% of the canvas, transparent background, no ground shadow, no text.
Keep the exact face, hair color, outfit, armor details, sword design and painterly lighting from the reference.
Light comes from the upper left. Add a thin dark outline around the silhouette for readability.
```

### 4.2 攻击关键姿势序列帧图

```
Sprite sheet, 4 columns x 2 rows, 8 equal cells, transparent background, no grid lines, no text, no motion lines.
Same character as the attached reference, strict side view facing right, identical scale in every cell,
character fills 65% of each cell's height, both feet anchored at the same point near the bottom center of each cell
unless the pose steps forward.
Action: <招式描述，见第 5 节>.
Cells in order:
1 anticipation: <起手姿势>
2 anticipation hold: <蓄势到极限>
3 contact: <接触瞬间>
4 follow-through: <刀挥过头>
5 overshoot: <身体被惯性带过>
6 recovery start
7 recovery
8 back to ready stance
Exaggerate the poses like a hand-drawn action game key animation: strong torso twist, clear weight shift,
long step forward on contact. Keep anatomy and costume consistent across all cells.
```

要点：
- 一定要写"夸张、躯干扭转、重心转移、接触时大步前踏"，否则模型会给出四张差不多的站姿，就是现在的问题。
- 接触帧可以单独出一张"拖影帧"（刀刃画成弧形残影），用作 1 帧过渡。

### 4.3 受击与倒地

```
Sprite sheet, 4 columns x 1 row, transparent background, same character reference, side view facing right.
1 hit reaction high: head and torso snap back, one foot lifts
2 hit reaction low: doubled over, knees bent
3 knocked airborne: body arched backward, limbs trailing
4 knocked down: lying on the ground on the back
```

敌人至少要有"受击高""受击低"两张，交替使用（PRD FR1.2）。

### 4.4 特效序列帧图

刀光（每种 `blade` 类型一张，对应 cut / back / thrust / rise / wheel / heavy / fall）：

```
VFX sprite sheet, 4 columns x 1 row, transparent background, no character.
A <crescent horizontal / rising diagonal / straight thrust / full circle> sword slash arc for a 2D action game,
bright white-gold core fading to <color> edges, sharp leading edge, soft trailing smear,
frames: 1 appearing thin, 2 full brightness widest, 3 thinning, 4 fading wisps.
Designed for additive blending on a dark background.
```

命中火花：

```
VFX sprite sheet, 4 columns x 1 row, transparent background.
Impact hit spark for a melee hit on <flesh / bone / wood / metal>: frame 1 bright star flash,
frame 2 burst of sharp shards and <blood mist / bone chips / splinters / metal sparks>,
frame 3 shards flying outward, frame 4 fading particles. Additive blending friendly.
```

地面尘土、落地冲击、架势崩解等同理，固定 4 帧，便于程序控制节奏。

### 4.5 GIF 动作预演

```
Animated GIF, 8 frames, loop. Same character as the attached reference, side view facing right.
Show <招式描述> as a fast, exaggerated action game attack: clear anticipation, a quick strike, and a follow-through.
Plain dark background.
```

只用来看动态，不入库。

## 5. 姿势清单

### 5.1 剑士（`assets/sprites_v3/raw/hero_sword/`，对应 PRD FR2.4 与决策 D6）

文件名即动作 id。普攻保持 6 段。

| 文件名 | 名称 | 动作描述（写进提示词） |
|---|---|---|
| `ground_1.png` | 探锋 | quick forward horizontal slash from the hip, short step forward, torso rotates toward the target |
| `ground_2.png` | 回刃 | backhand return slash, blade travels right to left at chest height, rear foot pivots |
| `ground_3.png` | 贯步 | lunging thrust, long step forward, body almost horizontal, sword arm fully extended |
| `ground_4.png` | 挑烬 | rising upward slash from low to high, knees bend then extend, launches the enemy |
| `ground_5.png` | 回环 | spinning wheel slash, full body rotation, cape swirling around |
| `ground_6.png` | 断誓 | two-handed overhead downward cleave, jump slightly forward and slam the blade into the ground |
| `sword_charge.png` | 蓄力 | crouched charging pose with sword held low behind the body, glowing blade, 4 cells with subtle breathing |
| `sword_heavy.png` | 压锋断石 | heavy horizontal cleave released from the crouched charge |
| `air_1.png` / `air_2.png` / `air_3.png` | 飞切 / 折翼 / 坠星 | airborne horizontal slash; airborne backhand; diving downward plunge with sword pointing down |
| `sword_lunge.png` | 踏云穿（冲刺斩） | running dash thrust, body leaning far forward, cape and hair streaming behind |
| `hurt_high.png` / `hurt_low.png` / `knockdown.png` | 受击 | 见 4.3 |

### 5.2 赫尔（`assets/sprites_v3/raw/rootwarden/`，对应 PRD FR5.6）

文件名即招式 id，与 PRD FR5.6 表中的 id 一致。

| 文件名 | 招式 | 需要的关键姿势 |
|---|---|---|
| `chop_triple.png` | 断木三连 | 锯刃拖到身后（起手）、横扫接触、回扫接触、上挑、举锯过头停住（延迟下劈起手）、下劈砸地 |
| `root_lunge.png` | 深根突刺 | 下蹲蓄力、贴地突进、突进收势 |
| `spike_eruption.png` | 根刺破土 | 双手插入地面、拔出（根刺在别处出现，由特效表现） |
| `armor_charge.png` | 朽甲冲锋 | 低头冲锋起手、冲锋中、撞边跪地（破绽） |
| `root_flail.png` | 根须连枷 | 5 段甩击中的 3 个不同接触姿势与 1 个停顿姿势 |
| `thorn_crown.png` | 万棘加冕 | 仰头张臂、荆棘环爆、收势喘息 |
| `hungry_roots.png` | 饥根群生 | 双臂下压召唤 |
| `grab.png` | 擒抱（危招） | 伸臂前扑、抓住玩家、甩出 |
| `hurt.png` / `break.png` | 受击 / 崩解 | 受击高、受击低、跪地崩解、被处决 |
| `phase_roar.png` | 二阶段转换 | 咆哮（根系从身体涌出） |

## 6. Spine 骨骼动画（暂不采用）

按 PRD 决策 D3，本轮不引入 Spine：骨骼绑定需要人工在 Spine 编辑器中完成并购买授权，执行方无法独立完成。以下内容留作将来有人工动画师时参考。

`@esotericsoftware/spine-phaser-v4` 4.3.13 已支持 Phaser 4.2.1，WebGL 下支持全部 Spine 功能。骨骼动画能自然做出挤压拉伸、惯性和更多中间帧，特别适合体型大、部件多的首领。

制作方式：让 GPT Image 2.6 出"拆件图"，再在 Spine 编辑器中绑骨骼。

```
Character parts sheet for 2D skeletal animation, transparent background, same character as the attached reference,
side view facing right, every body part drawn separately and fully (including parts normally hidden by overlap),
laid out without overlapping: head, torso, pelvis, upper arm x2, forearm x2, hand holding weapon, free hand,
thigh x2, shin x2, foot x2, cape, hair back piece. Same scale and lighting for all parts.
```

将来如果要评估，需要回答：动作质量是否明显更好、每个角色的制作工时、包体与性能、Spine 编辑器授权成本是否可接受。

## 7. 质检清单

- [ ] 所有帧是同一个角色：脸、发色、服装、武器一致。
- [ ] 各帧比例一致；对齐后脚底锚点偏差 ≤2 px。
- [ ] 角色在帧格内高度 ≥60%。
- [ ] 透明边缘干净，放在最暗和最亮的地图背景上都没有白边或锯齿。
- [ ] 姿势幅度足够：起手、接触、收势三者轮廓明显不同，不是"只动手臂"。
- [ ] 武器形状逐帧一致，没有凭空变长变短（GPT 出图的常见问题）。
- [ ] 光源方向统一（左上）。
- [ ] 特效图适合叠加混合：黑色或透明底，无多余边框。
- [ ] 生成方式与许可已记入 `design/ART_AND_AUDIO.md`。
