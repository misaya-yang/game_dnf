# 2.0 资源与生产说明

当前画面由 Phaser WebGL 原生精灵、图集、Graphics、粒子与局部 Shader 渲染，音频由接入 Phaser 主输出的 WebAudio 合成。已从最新项目继承可用原创原画；本轮分层关节和关键姿势烘焙两职业及敌人动作，另通过内置图像生成器制作了四个互动道具。没有导入商业参考游戏的角色、背景、音频或影片帧。

详见 ../docs/v2/04-animation-vfx-audio.md。资源内容与帧映射以 ../assets/manifest-v2.json、../src/game/animation/hero-data.json、motion-data.json 为准；生成工具保存在 ../tools/。逐帧烘焙是分层原画与人工关键姿势，不宣称全套手绘逐帧原动画。前景遮挡掩码在构建时由原图 alpha 生成，运行时不回读画布。

完整正式路线原片不含系统音频。声音证据为浏览器 WebAudio 母线单独采集的 material-sounds.webm，不能把它称为外置扬声器听感评测。

Phaser、React 与 ReactDOM 许可证保存在 ../LICENSES/。离线字体保留原有 OFL 许可。下文为之前的素材来源与制作记录，涉及旧 Canvas 的描述仅属于旧引擎。

---

# 《烬誓：无王之环》美术与声音

## 资产来源与实现

本项目的标题、七地远景、结局、英雄动作、六位执誓者、人物肖像、技能图标与六类敌人均为本次使用内置图像生成工具生成的图像。没有使用《地下城与勇士》或《艾尔登法环》的现成图片、角色、音乐、字体或界面素材。

使用统一的深蓝黑阴影、旧金高光、绯红披风、冷色魂光与厚涂材质。所有运行时资源都已放入 `assets/`，无远程地址、模型请求或 CDN 依赖。

- `title-hd.webp`：完整高清标题画，左侧低对比暗区留给中文标题，右侧为巡烬者、断环与废都。
- `bg-*-hd.webp`：七个区域的 768×512 远景。引擎叠加近景、地面、环境粒子与独立视差。
- `ending-hd.webp`：黎明与断冠的结局画。
- `hero-{idle,run1,run2,windup,attack,jump}.png`：六个状态的透明人物图，统一 512×512 单元。
- `boss-*.png`：六种完全不同的执誓者透明立绘。
- `npc-*.webp`：守火人、铁匠、剑师、行商、寻名者与旅人肖像。
- `icon-*.webp`：旧版十六张绘画技能与圣瓶图标（1.2 技能书使用下述六十枚独立图标）。
- `enemy-{melee,ranged,shield,charger,caster,flier}.png`：剑卒、弓手、盾骑、四足兽、司祭与翼蛾。
- `gameplay-concept.webp`：开发时采用的画面构图参考，属于概念稿，非运行截图。

`js/art.js` 提供唯一资源映射。`GameArt.allPaths()` 返回去重后的引用路径，可用于检查漏图。

## 生成提示词设计

### 标题

Production TITLE SCREEN KEY ART for a hand-painted 2D dark fantasy action RPG. Cinematic wide composition. Right side: a lone hooded knight in scorched charcoal armor with a long dark crimson scarf and a slim ember-gold sword stands on a broken stone bridge. Behind the knight, an enormous fractured golden halo partially eclipses a cold moon above a ruined Gothic kingdom. The left 40 percent is quiet dark navy fog reserved for Chinese typography. Rich oil-paint illustration, intricate stone and metal, melancholy, sweeping scale, gold rimlight. No text, no UI, no logos.

### 环境

Production environment atlas in a precise equal grid. Premium painterly dark fantasy, intricate weathered architecture, layered atmospheric depth, low-contrast traversable foreground. Separate panels: sacred golden sanctuary; charred forest in crimson fog; moonlit Gothic bell graveyard; drowned turquoise city; snow-covered giant skeleton under aurora; volcanic sun forge; cosmic throne beneath broken gold rings; healing dawn with a broken crown. No characters, text, labels or UI.

### 英雄与执誓者

Transparent full-body side-view game sprite atlas with equal cells and generous empty margins. The hero wears charcoal armor, a hood and a crimson scarf, holding a narrow golden sword. The bosses are an antlered root guardian, a bell-headed saint, a drowned moon queen, a frost-bone king, a volcanic lion, and an uncrowned cosmic monarch. Strong differing silhouettes, aged materials, cold ghostlight, full weapons and feet visible, no background, no text.

### 英雄动作

Six separate poses of the same right-facing hooded knight, in a precise 3×2 grid: idle, first running stride, alternate running stride, attack wind-up, horizontal slash, airborne overhead strike. Identical equipment and body proportions, genuine alpha background, clear silhouettes, no labels.

### 肖像

Six waist-up painted portraits with consistent deep navy backgrounds and warm gold rimlight: silver-haired blindfolded firekeeper with flame; elderly bearded smith; scarred sword mentor; bird-mask merchant; lantern-carrying scholar; wounded young knight. Premium painterly dark fantasy, serious faces, no lettering.

### 技能

Sixteen separate square painted icons in a precise 4×4 atlas, aged-gold frames and dark navy backgrounds: crescent slash, rising sword, crimson dash, meteor blade, parry shield, fire rune, lunar spear, healing hands, shadow blades, frost storm, broken chains, fractured gold halo, steel swords, stamina leaf, armored heart, sacred flask. Every emblem readable at small size. No text.

### 普通敌人

Six isolated left-facing enemies, full body, genuine transparent background: thin undead sword soldier; crouching archer pulling a bow; broad knight behind huge kite shield; armored four-legged charging boar-wolf; tall levitating priest with lantern staff; wide-winged spectral moth. Dramatically different anatomy, equipment, stance and silhouette; equal cells, clean margins, no ground or text.

## 裁切与透明度检查

图集使用 Pillow 按等分单元裁切。人物保留真实 alpha；检查了暗色底图复合效果以排除白边与背景贴片。英雄动作保持统一单元尺寸，避免不同帧自动紧裁造成尺度变化。肖像和图标缩至运行尺寸；背景转换为高质量 WebP。

## 程序音乐与音效

`js/fx.js` 提供 `GameAudio` 与 `GameFX`。

七个区域分别使用不同的基音、音阶片段、节奏和合成音色；持续低音与延迟构成空间感。首领战会加快节奏并引入低鼓。挥剑、受击、弹反、破势、翻滚、跳跃、圣瓶、学习、咆哮、死亡、拾取与觉醒均为 Web Audio 实时合成，不需要音频文件或网络。

音频只在用户开始游戏的操作后启动，避免浏览器自动播放限制。音量经主增益与动态压缩器控制；暂停菜单可以关闭声音。

Canvas 粒子覆盖剑弧、火星、冲击环、弹反星芒、治疗微光、烟雾与浮动伤害。粒子有寿命并设总量上限，绘制恢复 Canvas 状态，防止混合模式污染后续界面。

## 环境绘制增强

`js/render-art.js` 在核心引擎之后加载，仅扩展资源和画面，不改动战斗或碰撞。背景使用原绘画资产的慢速视差；中景废墟道具使用独立速度；近景道具与粒子使用更快速度。地面使用本次生成的四种石地、焦土、湿石和冰雪纹理，并在远端渐隐衔接。六组透明环境道具包含墓碑、枯根、石柱、水边草木、赐火盆和铁栅，关卡按题材组合。

守火庭里的五位人物也使用本次生成的完整透明站姿，角色脚底锚定既有交互坐标。游戏内出现的六位人物肖像与全身图采用同一服装与身份设计。

新增文件：`ground-*.webp`、`prop-*.png`、`npcbody-*.png`。这些图像都已经登记到 `GameArt.allPaths()`。

## 1.2 双职业扩充

新增星契法师：银发、象牙色衣裙、青蓝飘带与旧金星环，使用独立透明立绘、肖像、职业选择图与七个动作状态。技能图标为两张统一风格生成图集拆分而来的六十张独立 WebP；法术图集提供冰棱、火纹、剑体、雷纹、星环与空间门等绘画材料。

- `assets/characters/`：双职业选择画、肖像、法师立绘与六个补充动作；法师总计七种姿态。
- `assets/skills/`：60 枚独立技能图标，按技能 ID 命名。
- `assets/spells/materials.webp`：16 单元法术材质图集。
- `js/spell-renderer.js`：以实际技能事件、弹道、目标点与伤害节拍构建的魔法、御剑和机关绘制。
- `js/combat-visuals.js`：剑士步伐、重心、双臂、剑尖轨迹与命中演出。

剑气离开角色并沿真实判定飞行，雷链按实际受击目标连线，延时冰棱与陨星在逻辑目标点爆发。定点法阵与可移动的角色分开更新。长夜雪庭的钟盘表示持续霜域与减速，不会暂停全局时间。根结使用绘画根须、金色核心、真实生命条与连接首领的脉动根线。

六个首领地标按同一纵深距离度量绘制：圆形在地面投影为纵向压缩的椭圆，环、线与通道的边界对应逻辑伤害范围。安全用青色虚线，危险用红色边缘，机关用金色。危险边缘在玩家大招之后再次绘制。

新增音色按剑波、冰裂、雷击、法阵与落星区分。OfflineAudioContext 验证六个代表性事件具有非零且不同的输出；此为信号验证，不代表主观听感评分。


## v3 M1 战斗采样

下列原始 Ogg 来自 Kenney（CC0 1.0），不改采样数据。骨响以瓷片的干裂声模拟，灵体用钟体共鸣，挥刀层取切削/抽刀作 Foley；均不声称为真实武器或人体录音。原包授权另见 `LICENSES/Kenney-Impact-Sounds-CC0.txt` 与 `LICENSES/Kenney-RPG-Audio-CC0.txt`。

| 文件（`assets/audio/sfx/`） | 用途 | 作者、来源、许可证 |
|---|---|---|
| `knifeSlice.ogg` | swing | Kenney，[原包](https://kenney.nl/assets/rpg-audio)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `knifeSlice2.ogg` | swing | Kenney，[原包](https://kenney.nl/assets/rpg-audio)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `drawKnife1.ogg` | swing | Kenney，[原包](https://kenney.nl/assets/rpg-audio)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `impactPunch_medium_000.ogg` | body | Kenney，[原包](https://kenney.nl/assets/impact-sounds)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `impactPunch_medium_001.ogg` | body | Kenney，[原包](https://kenney.nl/assets/impact-sounds)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `impactPunch_medium_002.ogg` | body | Kenney，[原包](https://kenney.nl/assets/impact-sounds)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `impactSoft_medium_000.ogg` | flesh | Kenney，[原包](https://kenney.nl/assets/impact-sounds)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `impactSoft_medium_001.ogg` | flesh | Kenney，[原包](https://kenney.nl/assets/impact-sounds)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `impactSoft_medium_002.ogg` | flesh | Kenney，[原包](https://kenney.nl/assets/impact-sounds)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `impactPlate_light_000.ogg` | bone | Kenney，[原包](https://kenney.nl/assets/impact-sounds)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `impactPlate_light_001.ogg` | bone | Kenney，[原包](https://kenney.nl/assets/impact-sounds)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `impactPlate_light_002.ogg` | bone | Kenney，[原包](https://kenney.nl/assets/impact-sounds)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `impactWood_medium_000.ogg` | wood | Kenney，[原包](https://kenney.nl/assets/impact-sounds)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `impactWood_medium_001.ogg` | wood | Kenney，[原包](https://kenney.nl/assets/impact-sounds)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `impactWood_medium_002.ogg` | wood | Kenney，[原包](https://kenney.nl/assets/impact-sounds)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `impactMetal_medium_000.ogg` | metal | Kenney，[原包](https://kenney.nl/assets/impact-sounds)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `impactMetal_medium_001.ogg` | metal | Kenney，[原包](https://kenney.nl/assets/impact-sounds)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `impactMetal_medium_002.ogg` | metal | Kenney，[原包](https://kenney.nl/assets/impact-sounds)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `impactBell_heavy_000.ogg` | spirit | Kenney，[原包](https://kenney.nl/assets/impact-sounds)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `impactBell_heavy_001.ogg` | spirit | Kenney，[原包](https://kenney.nl/assets/impact-sounds)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `impactBell_heavy_002.ogg` | spirit | Kenney，[原包](https://kenney.nl/assets/impact-sounds)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `impactPunch_heavy_000.ogg` | weight | Kenney，[原包](https://kenney.nl/assets/impact-sounds)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `impactPunch_heavy_001.ogg` | weight | Kenney，[原包](https://kenney.nl/assets/impact-sounds)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| `impactPunch_heavy_002.ogg` | weight | Kenney，[原包](https://kenney.nl/assets/impact-sounds)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |

## v3 原创动作图
使用本项目已有女剑士与赫尔侧身待机第一帧作为两张固定参考，以 OpenAI 图像生成分别制作动作姿势表；未使用外部游戏角色或资源。透明底、轮廓/武器跨格、坐标及脚底对齐均逐动作检查。仅合格姿势进入 `assets/sprites_v3/raw`，另见 `LICENSES/Ashen-Oath-V3-art-provenance.txt`。重烘资源：`python3 tools/pack-v3-sprites.py`（仅开发需 Pillow），再按 README 刷新清单与浏览器遮挡表。两份不透明的赫尔换相原稿未采用，现有换相姿势保留。

赫尔的二阶段换相使用三张独立新姿势，分别为抱胸压低、仰头咆哮、垂锯立稳。连枷前两拍增加预备、横抡、回扫三个姿势，沿用原本的命中时间。以上由 ImageGen 以仓库中赫尔的原创姿势为参考生成，按轮廓分割、清除透明底噪并对齐双脚及手、锯尖锚点。来源见 LICENSES/Ashen-Oath-V3-art-provenance.txt。
