# 星织 · FxLab

## 先在画面上试

从 SkillStudio 根目录运行 `node contrib/fxlab/studio.mjs`，打开 [技能蓝图](http://127.0.0.1:49232/?graph&review)。这是当下工作台源码的临时内存构建，使用已有 SDK、WASM、角色与舞台。服务只提供本地静态资源和离线状态，未连接模型或发布端。

1. 新建空工程，点「俯视」「画一画」，在两个人脚下画大圈。输入“蓄力的时候就亮这块，蓄完让里面的人飞一点”，点「预览笔迹」。再对着其中一人画小圈，留空文字预览。接着输入“蓄力太久了”。点「采用」「保存」，再点「打开工程」。可用 [缩圈并缩短等待后的工程](examples/field-short.skillproject) 继续画。
2. 另开空工程，在「全身」画面围着施法者画一圈，输入“我想这么转”。预览后说“想要速度更快”，采用。暂停并拖到旋转中，圈住剑尖，沿剑身画一个更长的轮廓，直接预览。点「放弃」可回到刚才的转速和尺寸。重画并说“这把再大点”，采用后保存。也可以打开 [加快后的工程](examples/spin-fast.skillproject) 和 [加大后的工程](examples/spin-larger.skillproject) 对照。
3. 页面中可以鼠标点操作，回看进度支持 Home 和方向键。上面两条路径通过现有的画笔、蓝图及道具系统完成。上传图片、任意自由轮廓转碰撞区域和发布版桌面程序不在本次验证内。

退出上面的服务后运行 `node contrib/fxlab/server.mjs`，打开 [独立试片台](http://127.0.0.1:49232/)。两种服务共用专属端口，请一次运行一个。选「横扫」「脚下法阵」或「远程飞行」后点主题。用「无特效」「原版」「新版」和不同机位对照，切换分层、换位、叠加及落空，预览可采用或放弃。也可以从 [样例目录](examples/) 打开内置动作的单招工程。播放支持原速、半速与逐帧。这个试片台专门比较图层，画笔与蓝图请用上面的工作台。

## 接口

```ts
import {ArtLayers, type ArtLayer} from './contrib/fxlab/index.js'
const art = new ArtLayers(scene)
const input: ArtLayer[] = [{skill, time, center, yaw, hand, frame, aim}]
art.update(showFx && useArt ? input : [])
// 需要回到原版或移除表演时
art.update([])
// 场景销毁时
art.dispose()
```

- 实例跟随 Three.js 场景。每次传全部活动技能，`time` 为该次释放的局部秒数。任意倒拖和重复取样均由当前输入重建。右手系，Y 向上，米。时间来自作品帧除以 fps。第一名演员为施法者，实体按稳定 ID 对应。
- `center` 为施法者脚下，圆形区域优先取 `skill.zone`。绕 Y 的 `yaw` 用弧度，0 朝 +Z。可选 `direction` 取 ±1。手部或道具挂点给 `hand`，目标给 `aim`。帧来自现有 `createRuntime(bytes)` 的 `sample`，连招可传 `{...frame, motion: globalFrame.motion}` 反映最终世界轨迹。
- `charge / body / tail / impact / status` 对应五组开关。形状由 `shape` 与 `form` 驱动。翼、晶形与非花瓣自定义形使用织纹，弧形与花瓣使用潮纹。色彩来自 `color / accent / look`。不同技能可以同时出现。旋转时地面层透明度权重为 0.48，持物大小和范围互相独立。
- 宿主已画蓄力提示时省略 `includeRange`。缺少该提示的宿主可传 `includeRange: true`，在 `showRange` 打开时显示圆或扇形固定边界，出手即撤。它与手上蓄力分开判断。正式工作台由 `Windup` 画自己的提示，保留原有退场。
- `art.pickables` 返回当前可见图层网格，`userData` 有 `part / skillId / time`，其中 `charge` 对应编辑器的 `action`，`trail` 对应 `tail`。它是候选集合，地纹遮罩、点状朝向相机的闪光及透明笔触不可直接以普通三角形射线命中判定精确选区。
- 正式入口 `app/view.ts` 已有局部技能与带持物技能的分流，可用 `?graph&classicFx` 看原版。独立台为了统一照明，先走旧版取样再隐藏旧特效网格，用本库重画，也展示空手远程。接入方对同个技能只渲染一套网格。工作台当前空手远程默认分支与拾取缺口见 [RESULT.md](RESULT.md)。

## 检查

在 SkillStudio 根目录执行。依赖工程现有 Node、Three.js、tsx、TypeScript、esbuild、playwright-core 与当前 `public/runtime.wasm`。录像另需 Chrome、FFmpeg 和 ffprobe。录像和报告放在用户文档下的 `SkillStudioDev/contrib/fxlab/`。脚本自动启停本线服务，手动试片页需要先退出。

```powershell
$out = Join-Path $env:USERPROFILE 'Documents/SkillStudioDev/contrib/fxlab'
$env:TSX_DISABLE_CACHE = '1'
node node_modules/typescript/bin/tsc -p contrib/fxlab
node --import tsx --test contrib/fxlab/fxlab.test.ts
node contrib/fxlab/review.mjs release tide-sweep silk-sweep tide-field silk-field tide-flight silk-flight
node tests/vfx-playback.mjs "$out/release"
node contrib/fxlab/measure.mjs release
$env:FXLAB_VIEWS = 'film'
node contrib/fxlab/review.mjs films --full --bloom tide-sweep silk-sweep tide-field silk-field tide-flight silk-flight
Remove-Item Env:FXLAB_VIEWS
node tests/vfx-playback.mjs "$out/films"
node contrib/fxlab/drawing.mjs drawn --gpu
node tests/vfx-playback.mjs "$out/drawn"
node contrib/fxlab/compare.mjs drawn
node tests/vfx-playback.mjs "$out/drawn/compare"
node contrib/fxlab/drawing.mjs ink --quick --ink --gpu
```

`drawing.mjs` 去掉 `--gpu` 使用 SwiftShader，开启时依赖 nvidia-smi 并在取样间让出时间。只看操作和少量实帧可用 `node contrib/fxlab/drawing.mjs check --quick`，该模式不导出视频。加上 `--ink` 可复测空白工程纯笔迹预览、取消和重开后重画。复测请用新输出名以保留之前的证据。
