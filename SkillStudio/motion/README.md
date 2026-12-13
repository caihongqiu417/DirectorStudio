# 导入人物动作

把用户的 GLB 或 BVH 文件以 ArrayBuffer 传给 `loadMotion`。它在本机读取骨架和动作，不载入文件里的角色外观、镜头、音频和纹理。预览可选用[人形角色库](../public/actors/README.md)或[原创翼兽](owl.ts)。文本生成和动作库检索见[本地动作服务](service/README.md)。

```ts
import {loadActor, loadMotion} from './index'

const actor = await loadActor('ranger')
const buffer = await file.arrayBuffer()
const pack = await loadMotion(file.name, buffer)
const clip = pack.clips[0]
const motion = {clip,start:0,end:clip.duration,speed:1}
actor.sample({
  motion,action:'cast',power:1,time:.3,release:.3,
  duration:clip.duration,hand:'right'
})
const origin = actor.point('right')
```

剪辑列表返回名称、原片秒数和识别的骨骼数。保存工程时保留原始字节、选中的序号、裁入和裁出秒、正倍速。重开工程重新取得剪辑句柄。时间线第 t 秒读取源动作的 `start + speed * t` 秒，裁入点的水平髋位置作为原点。起势最多混合 0.1 秒，播到裁出后用 0.12 秒回待机。出手时刻由工程指定，每次离手采该时刻的世界空间掌心。换挂点会改变特效起点，原片的用手习惯保留。

支持单一人形骨架、内嵌动画数据的 GLB 2.0 和单根 BVH。自动识别 Mixamo、常见 BVH、KayKit、Quaternius 等骨名，至少需要骨盆、左右上臂与前臂；缺少腿时保留预览角色的待机站姿。只有变形目标或静态模型的文件没有可导入的动作。复杂自定义命名、辅助约束、多人同文件及角色身材差异很大的贴身交互仍需人工检查。外部导入保留原表演节奏，不按内置连发动作自动持姿。

## 非人形角色

在空工程手工新建并采用一招，打开「试验场」，把施法者或目标的「外形」改成「曦羽灵枭」，预览后采用。接入方可直接调用 `await loadActor('owl')`。所有可选角色在 `actorChoices`，需要人形骨架的工具可使用 `humanoidChoices`。翼兽网格、配色和多关节表演直接由 [owl.ts](owl.ts) 构造，无需下载外部素材。

以米为长度单位，Y 向上，前方为局部 +Z。宿主设置根节点的位置和朝向。左右挂点跟随两翼的青色宝石，中心挂点取两者中点，胸部和脚部挂点跟随悬浮的身体。内置表演支持待机、前飞、聚气、出手、横扫、腾空、受击及冰冻。冻结时姿势停住，设置 `showFx:false` 可以单看姿态。导入人形动作时，将源角色两侧肩到腕的方向映射到对应翼根，保留翼兽的悬浮、尾羽、翼肘和眨眼表演。人形步态和髋部位移不会转移到翼兽。该外形可用于宿主已有的召唤物和场上角色，生成、归属及存续时间由宿主管理。

在 SkillStudio 目录执行 `node --import tsx --test tests/motion.test.ts` 检查出手、连续发射、状态、导入动作、倒拖及坐标变换。用 `node tests/motion-review.mjs "$env:TEMP/SkillStudioOwl" --owl --movie` 复拍三种角度的全身表演。1.4 秒动作、离手 0.65 秒、发力 1 倍的平地测试中，右侧挂点沿前方移动 0.700 米，八种表演按 30 fps 逐帧量取的最低网格点离地 0.108 米。

## 实现依据

- [Three.js BVHLoader](https://threejs.org/docs/pages/BVHLoader.html) 和 [GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html) 解码文件。GLB 也支持 Meshopt 压缩。按源动画时间采样完整骨架，保留未直接映射的父节点旋转。
- 参考 [pixiv three-vrm 的 Mixamo 重定向示例](https://github.com/pixiv/three-vrm/blob/dev/packages/three-vrm/examples/humanoidAnimation/loadMixamoAnimation.js) 对齐静止姿态。用双肩与骨盆建立角色局部轴，结合臂、腿的初始骨段方向校正 A 姿和 T 姿之间的差异。
- [Three.js SkeletonUtils.retarget](https://threejs.org/docs/pages/module-SkeletonUtils.html) 转换到目标关节的父空间。按静止腿长比换算水平髋轨迹，并以最终蒙皮鞋底贴住支撑面。双踝和髋同时抬高时保留腾空。短腿角色接成人深弓步时按目标臂长调整肩部，避免手掌穿地。

## 复测

在 SkillStudio 目录执行以下命令。第二条使用本机 Chrome 与 FFmpeg，按固定 30 fps 缓存各帧并编码，生成正反面原速影片和侧面挂点帧。

```powershell
node --import tsx --test tests/motion.test.ts
node tests/motion-review.mjs "$env:TEMP/SkillStudioTransfer" --transfer --movie
```

复拍依次展示三次离手、导入术士的 Spellcast_Shoot、导入成人巡守的 Throw、平地行走。四个人物共用同一导入剪辑和时间窗。三发间隔 0.175 秒，首发为第 24 帧，第二、第三发在 29.25 帧和 34.5 帧。检查第 24、29、35 帧时右手仍在身前，末发后收势。行走片段按 0.8 米每秒平移。

### 本次样例读数

| 人物 | 站立施法左脚骨最大漂移 | 匀速行走支撑前掌最大水平漂移 | 腾空时较低鞋底最高点 |
|---|---:|---:|---:|
| 星帽术士 | 0.108 mm | 15.45 mm | 0.370 m |
| 金盔骑士 | 0.116 mm | 17.80 mm | 0.357 m |
| 兜帽游侠 | 0.097 mm | 14.67 mm | 0.368 m |
| 林地巡守 | 0.416 mm | 2.97 mm | 1.158 m |

上表使用各角色内置表演与平地参考步幅，时长 1.4 秒，离手 0.65 秒，发力 1 倍。支撑期左右鞋底距 y=0 的最大误差均小于 0.001 mm。行走水平漂移按原片支撑区间的前掌骨位置计算，具体采样区间见角色库说明。换角色复测中，术士 GLB 的第 8 帧右掌向前移动 0.369 m，在巡守骨架上为 0.637 m，两者都相对各自的待机右掌。按两倍速播放、调转角色方向、切到 BVH 再拖回，测试检查同一帧的挂点是否复现。
