# 青绢与赭羽 · 双人动作研究

在 SkillStudio/contrib/motionlab 运行。复用 SkillStudio 已安装的 three、esbuild、tsx、zod、playwright-core。录像使用 Chrome 和 PATH 中的 FFmpeg。

```powershell
node preview.mjs
```

打开 http://127.0.0.1:49163 。从空工程点「预览四段表演」，点「采用」。播放或逐帧定位，点「调本段发力」，对比后采用或取消。可以保存工程，也可以选择 motionlab.skillproject 重开。键盘 Tab 聚焦按钮，Enter 激活。

```powershell
../../node_modules/.bin/tsx.cmd test.ts
../../node_modules/.bin/tsc.cmd --noEmit --target es2022 --module esnext --moduleResolution bundler --skipLibCheck preview.ts index.ts test.ts
# 先关闭独立预览，再复拍
node capture.mjs front fx rear swap
```

```ts
import { loadPerformer } from './contrib/motionlab'
const actor = await loadPerformer('vellum')
scene.add(actor.root)
actor.sample({action:'sweep',time:22/30,duration:48/30,release:22/30,power:1,hand:'right'})
const palmWorld = actor.point('right')
actor.dispose()
```

角色、服装、动作曲线、发饰和手环由本目录源码生成。两位演员共享制作方法，各自定义大腿、小腿、躯干、肩宽、辫长和配色。本次原创资源允许项目方使用、修改及随产品分发。three.js 保留其 MIT 授权。作品采用右手系、Y 向上、米、秒。

阅读了 three.js 的 Bone 源码及层级示例，直接复用库内 Bone、Object3D 和世界变换求掌位。[three.js Bone](https://github.com/mrdoob/three.js/blob/dev/src/objects/Bone.js)

阅读 Maya Playblast 对活动视图、时间范围和逐帧采集的说明。复拍使用固定作品时间求值、读取实际视口、顺序编码 30 fps，软件渲染所花的时间不影响成片速度。[Autodesk Playblast](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Animation/files/GUID-1C6EDC8D-DA67-490E-81F1-1205336DEBD9.htm)

## 玩家怎么描述和调整技能

玩家用看到的动作和结果说需求。动作团队用剪影、支撑和惯性审片，面向玩家的示例则保留他们自己的说法。以下两组原话供后续设计和验收使用。

- “我想要一个重击蓄力的技能，蓄力的时候显示技能范围，蓄力完击飞一点范围内其他英雄。”看完继续说“这个击飞太多了”“蓄力时间太长了”。第一句建立了蓄力、显示范围、蓄满后让范围内其他英雄稍微离地的顺序。追改沿用刚才的预览，分别处理击飞效果和等待时间。
- “我想要一个类似亚瑟的转圈圈的技能。”看完说“想要速度更快”，再说“转圈时候剑更大点”。角色名帮助理解玩家想要的玩法，表演和造型保持原创。第一轮调转圈速度，第二轮保留刚调好的速度，让旋转期间的剑在画面里变大。

玩家也可以用圈画、线条和草图描述第一版，在预览上圈住对象并重画某一处。验收时保留连续的编辑过程。例如先在地面画出蓄力范围，预览后把圈画小，观察边缘两侧的英雄谁被击飞，再说“蓄力太久了”。另一次从转圈草图开始，加快转速后暂停，圈住剑，画到想要的长度，采用后重开核对剑的轮廓和刚调好的转速。命中区域与剑的视觉尺寸分别验收。
