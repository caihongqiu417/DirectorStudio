# 云上庭院 · 栖霞台

这是星织技能工坊的 Three.js 练习场。青石台、莲纹、望栏、叶灯、树冠、石峰和引水桥均由本目录源码生成。练习区跟随角色脚下的地面基准，树冠随作品时间轻微摆动。灯光、环境与脚下阴影不写入角色和工程。

## 在工作台看

从 SkillStudio 根目录运行 `node contrib/stageart/preview.mjs`，打开 [独立预览](http://127.0.0.1:49233/?pro)。这是实际工作台的本地内存构建，提供角色、积木图和 WASM，不启动模型或设计接口。手工新建，点「视听」选「跟进」，点「采用」和「保存」。在「试验场」选择「云上庭院」或「暮色悬庭」比较。全身、反面、俯视、近景、演出可直接点选。空格播放，方向键逐帧，右键环绕，滚轮缩放，WASD 移动施法者。用 Ctrl+C 结束预览，再运行录像脚本，二者共用 49233。

| 可打开的工程 | 观察点 |
|---|---|
| [court](court.skillproject) | 从空工程手工新建。三枚晶翼，演出镜头跟进 |
| [swap](swap.skillproject) | 改由第三位演员施法，键盘移动 1 米和 0.75 米 |
| [light](light.skillproject) | 乘风。跃起、单手、较短出手时间和风声 |
| [heavy](heavy.skillproject) | 沉息。双手聚气、延长起势和脉冲声 |
| [layers](layers.skillproject) | 沉息出手时被动触发低亮度回风，观察两个层级 |
| [miss](miss.skillproject) | 换位后收短射程，飞至空地，没有接触事件 |

## 接口

```ts
import {createStage} from './contrib/stageart/index.js'
const stage = createStage(scene)
stage.sample(frame / fps)
renderer.render(scene, camera)
stage.dispose()
```

`sample` 与 `update` 为同一绝对秒数入口。右手系，Y 向上，米，台面 y=0。建议使用工作台原有 8 米角色拖动和 8.7 米落点范围。环境切换时先释放上个舞台。独立宿主将角色根作为 scene 的直接子节点，给 `userData.entity` 赋稳定实体 ID，启用角色网格投影。脚下局部阴影识别 `foot_l/r` 和 `ball_l/r` 关节，其余骨架仍有主光投影。无需载入外部场景资源。没有生成碰撞体。

建议沿用 34° 垂直视场、近远裁面 0.05 与 170 米，16∶9 全身机位在 (0.917, 4.368, 9.811) 看向 (0, 0.93, 0)，反面翻转 X 和 Z，俯视在 (0, 14.63, 4.1)。实拍沿用纵向视口偏移 5.1%。保留 ACES Filmic 色调映射、曝光 1.13 和 sRGB 输出。中间目标使用半浮点、4 样本和 OutputPass，泛光强度 0.34、半径 0.52、阈值 1.02。开启阴影，建议使用 PCFShadowMap。实拍沿用主入口的 PCFSoftShadowMap。只给太阳分配一张 2048² 阴影图。远景依靠高度、距离和色彩分层，保持人物与路径在焦内。

## 依据与资源

- 读了 [Riot 图形管线的阴影与静态几何章节](https://technology.riotgames.com/node/55) 和 [地图团队的环境清晰度实践](https://playvalorant.com/en-us/news/dev/the-art-of-valorant-map-environments/)。静物明暗绘进顶点，演员使用动态阴影。减少中心装饰的局部对比，把细节放到操作区外。
- 检查了 [Three.js r183 半球光示例源码](https://github.com/mrdoob/three.js/blob/r183/examples/webgl_lights_hemisphere.html#L90-L179) 的天光、地面反射色、定向阴影范围和接收面。实际使用项目已安装的 three 0.183.2 与其 MeshStandardMaterial 着色器块，按米制舞台重设光位、颜色、阴影和材质。未复制示例资产或代码段。
- 参照[美术总监访谈](https://www.uisdc.com/king-glory-art-interview)中气质、内容和表现的关系，[人物案例](https://www.leagueoflegends.com/en-us/news/dev/champion-insights-lillia/)中的性格与动作、[角色动画教学](https://www.riotgames.com/en/artedu/character-animation)的姿态和时间间距，以及[特效层级与噪音](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/)。乘风、沉息和回风是本项目的验证样例。
- 参考 [David Tart 第 45 页](https://content.animationmentor.com/pdfs/AnimationMentor_TipsTricks_EveryAnimator.pdf#page=45)、[Maya Playblast](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm) 与 [Epic 回放调试](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-rewind-debugger-in-unreal-engine)，先缓存作品帧，以原速回放，再按事件帧复核。
- 所有新网格、配色、程序纹理、着色器增量及示例编排均为本次原创，按项目源码授权处理。运行时依赖 [Three.js 的 MIT 许可](https://github.com/mrdoob/three.js/blob/r183/LICENSE)。预览调用工作台已有的 astral、ember、ranger 与原动作，来源是 Quaternius 的 CC0 资源。见[原件路径与摘要](../../public/actors/heroes-sources.json)、[巡守来源](../../public/actors/ranger-sources.json)及[许可](../../public/actors/Quaternius.txt)。本目录没有修改、重打包或再分发角色文件。

复现录像、测试和限制见 [RESULT.md](RESULT.md)。
