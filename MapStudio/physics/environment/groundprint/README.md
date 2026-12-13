# 局部地表压实与回填

`index.mjs` 是零依赖 ESM。统一包的子路径为 `./physics/environment/groundprint`。视图从地图 iframe 内导入，实际 URL 由宿主注册。

```js
const view = createGroundprintView(stage, {
  createGroundprint,
  surface: (x,z) => stage.surface(x,z),
  rules: {materials:{soil:{depth:.016,recovery:15}}}
})
// 每个模拟步只提供本步新发生的命中。
view.step(dt,{actors,hits,weather})
view.draw()
stage.render()
// 编辑规则时清除旧痕迹，避免按新规则误读旧载荷。
view.setRules({impacts:.8,footsteps:1})
view.reset()
view.dispose() // 在 stage.end() 或换地图之前调用
```

直接调用 `createGroundprint({surface,rules})` 可在任意引擎使用。返回的 `step(dt,input)` 和 `marks` 提供当前痕迹的借用引用，请勿写入。`sample(x,z)` 返回含形变的高度 height、相对未变形地面的有符号位移 offset 和材料。下陷为负，边缘为正。单个痕迹形状由 `profile(mark,x,z)*mark.depth` 给出。叠加时优先选最深下陷，否则选最高隆起。不同引擎可据此生成局部网格。状态仅用于播放，不覆盖地图文件、行走碰撞或脚部求解。

- 使用米、秒、弧度。Y 向上，yaw 从 +Z 转向 +X。surface 返回 height、material、可选 normal 和 water。water 可为绝对水面高度、含 depth 或 height 的对象、布尔值或 null。
- actor 包含 id、x、y、z、yaw、vx、vy、vz。grounded 为 false 时中断追踪。feet 为同一顺序的世界鞋底接触点数组，离地超出接触阈值时跳过。数组为空则按根位置行程和朝向估步。hit 为单步球形触发，包含 x、y、z、radius、strength，球与地面相交才压实。weather 的 rain、snow 取 0 到 1。
- 默认 stepLength 为 0.62 m，contact 为 0.065 m，maxRadius 为 1.6 m，maxMarks 为 96。footsteps 与 impacts 分别控制载荷倍率，可设 0 至 4，默认 1。materials 按键覆盖默认参数，自定义材质缺省值沿用 soil，false 关闭该材质。石地及未知材料默认不压实。
- 材料参数 depth 是脚印最大压深，单位 m。rim 是堆边与压深的比例。recovery 是无降水时回填完成的秒数。雪、沙、泥、土分别为 (0.070, 0.26, 32)、(0.038, 0.34, 14)、(0.055, 0.40, 22)、(0.014, 0.27, 10)。降雨软化土和泥，雨雪加速回填。参数是可调的视觉模拟值，未求解土方守恒。
- MapStudio 带 userData.terrain 的原点对齐规则索引地形使用私有副本临时替换局部三角形。细分间距约 1.9 cm，复用原贴图、土层权重和光照。软硬边界用约 5.5 cm 的支撑采样，可能有厘米级偏差。按新近程度限制细分面积，大量密集命中时较早痕迹可能提前退出视图。宿主只提供高度查询而没有可替换网格时，视图仅可在原表面上表现局部堆边及相对压痕。没有屏幕贴花。

## 本地验证

从独立发布目录运行，浏览器验证需要已安装的 Chrome 和 FFmpeg。可用 CHROME_PATH 指定 Chrome。输出目录只放测试文件，重复执行会更新同名样片。

```powershell
$p='MapStudio/physics/environment/groundprint'
$env:GROUNDPRINT_OUTPUT="$HOME/Videos/DirectorStudio-Final/Unified/groundprint"
New-Item -ItemType Directory -Force -Path $env:GROUNDPRINT_OUTPUT | Out-Null
$env:TEMP=$env:TMP=$env:GROUNDPRINT_OUTPUT
node --test "$p/groundprint.test.mjs"
node "$p/verify.mjs"
```

测试在独立空白 Session 中提出地形预览，保存可继续编辑的地图 JSON。review.mjs 保留行走轨迹、足底拖动及触发时刻。groundprint.mp4 连续展示雪、沙、泥、湿土，交替镜像走位和反向机位。每段 64 帧，24 fps，第 17–32 帧拖动，第 40 帧冲击，从 0 编号。镜头单独观察地面，角色由输入轨迹代表。雪使用白色测试材质和沙地网格，另三种使用地图原材质。metrics.json 的 observed 是射线命中高度，expected 来自 SDK。p50、p95、peak 是 step + draw 的 CPU 毫秒数，不含 WebGL 绘制及录制。

设计参考包括 [WB Games 的 GDC 雪地分享](https://gdcvault.com/play/1020177/Deformable-Snow-Rendering-in-Batman) 和 [动态足印与软地面研究](https://arxiv.org/abs/2209.10215)。仅参考公开方法，未引入外部模型、纹理或实现代码。
