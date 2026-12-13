# 双人身体表演复核

`sdk/kinetics.mjs` 可在无引擎环境按时间采样。`app/kinetics.mjs` 把结果叠在 Harbor 角色的对白姿势上。两者都不读取地图、技能内核或上一个渲染帧。

```js
import {kineticsAt} from '../sdk/kinetics.mjs'
const pose=kineticsAt({
  kind:'cast',t:24/30,duration:1.8,accent:.8,side:-1,strength:1,stance:1
},{time:6.8})
```

| 输入 | 含义 |
| --- | --- |
| `kind` | `ready` 低姿戒备、`charge` 聚势、`cast` 释放、`evade` 侧闪、`brace` 迎接、`impact` 承压、`drive` 快速移动 |
| `t`、`duration`、`accent` | 动作内时间、总时长、重拍时刻，均为秒。施放取释放时刻，侧闪取最深位置，受压取接触时刻，身体反应在接触后展开。省略重拍时按动作比例计算 |
| `side`、`strength` | 主侧 +1 为左，−1 为右。动作力度范围 0–1 |
| `stance`、`air` | 站姿展开量 0–1、骨盆额外离地高度（米）。换镜时保持站姿，开场和退场预留半秒展步、并步。腾空时脚点也应由宿主抬起 |
| `time`、`step.phase` | 全片时间（秒）、本步归一化进度。根运动、转身与落点由宿主提供 |

右手系，+Y 向上，演员局部 +X 向左，+Z 向前。输出骨盆偏移以腿长为单位，各角度为弧度。手臂数组按左、右排列，包含上下臂方向、开指量、前臂转角与手腕抬角。挂点可在应用世界变换后取主手的腕和中指根。无动作时返回 null。需要收势的中断可在退场时平滑减小力度和站姿。

## 复现

在 NpcSandbox 目录运行。第一个命令覆盖 24、30、60 fps 和任意时刻重采样。第二个命令在 CPU 上逐帧解算两个原始 GLB。最后一条可换成当前保存的作品，检查实际镜头和角色。作品模式包含走位和腾空，不能把飞行高度判为脚滑。

```powershell
node --test tests/kinetics.test.mjs
node review/kinetics.mjs
node review/kinetics.mjs examples/moonlight.take.json
```

隔离排演固定全身机位，30 fps，384 帧，每段 48 帧。两人均固定脚点，单独核对屈膝、扭转和抬臂对蒙皮的影响。女演员第 96–143 帧施放，男演员同步侧闪。第 192–239 帧互换主动方。第 240–287 帧女演员承压，第 288–335 帧男演员承压。该排演不含技能判定、特效、语音或世界位移。

| 最大值 | 零基帧号 | 结果 |
| --- | ---: | ---: |
| 支撑鞋底至地面绝对高度 | 270 | <0.001 毫米 |
| 同一鞋底材料点的水平漂移 | 125 | <0.001 毫米 |
| 肘至腕和腕至中指根的夹角 | 217 | 18.91° |
| 腕部世界朝向相邻帧变化 | 265 | 32.86° |
| 腕部相对前臂的相邻帧变化 | 313 | 2.57° |

初版第 118 帧，反向摆臂的方向直线插值在中段接近零，造成转动突快。改成球面插值后做了左右互换复核。另将施放后的回收独立于起势，避免长对白令手臂再次举起。HarborPilot 的旧披肩在大幅抬臂时局部仍可见袖山，换装需重新检查。

## 来源与方法

[Riot 的 Still Here 资料](https://www.leagueoflegends.com/en-us/news/community/still-here-reference-materials/)和[《王者荣耀》官方频道的《目标》](https://www.youtube.com/watch?v=MdQA8z9VemQ)用于研究动作轮廓与节奏。复核方法参考 [David Tart 的审片建议](https://content.animationmentor.com/pdfs/AnimationMentor_TipsTricks_EveryAnimator.pdf#page=45)和 [Maya Playblast](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm)。腿部解算参考 [ozz-animation 足部 IK 示例](https://github.com/guillaumeblanc/ozz-animation/blob/master/samples/foot_ik/sample_foot_ik.cc)，先按两腿可达距离修正骨盆，再解膝盖与踝朝向。

动作素材来自 [CMU Graphics Lab](https://mocap.cs.cmu.edu/) 的 02_07、76_03、76_04。原始 BVH 约 120 Hz，先重采样到 30 Hz，分别提取第 300–351、190–241、9–60 帧的髋高、躯干方向和肩部坐标系中的上下臂方向。代码内保留来源、转换者与授权说明。仅离线重建才需要仓库的原始动作，命令为 `node review/kinetics-bake.mjs --write`。
