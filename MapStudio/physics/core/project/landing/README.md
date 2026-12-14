# 交接落空后，道具何时碰地

更新后的[工作台版](EDITOR.md)可在已有的松手试拍后切换为外形求解，并重开经核对的作品。下文记录初次后台实验的限制。

本轮确认两件原生作品使用 Studio 摄影棚。正式布景由 `Assets/Art/CoastalScenery.cs` 的 `BuildStage` 创建，地板中心 Y 为 −0.13 米，厚度 0.26 米，顶面 Y 为 0。工作台 [prepare.mjs](../prepare.mjs) 使用同一高度。场景中的外景地形参数在这个布景不生效。

工作台用首次正冲量触发 `scene.landed`。事件属于包含该子步的作品帧，帧末姿态可能已经回弹。原版用单个包围盒，盒角先于道具表面到达地面。原始审片视频只有图像流，作品无对白音频，无法核实落地音效同步。对照片保持无声。

## 结果

本轮证据在 `~/Documents/ZaojingReview/CinePhysics-1213/core/project/landing/trial-yMRLLp/`。对照 **box** 与 **exact480**。两件作品各 52 帧，24 fps。两版 F0–35 和全部演员数据一致，F36 起自由运动，首次冲量都在 F48。以下均为相对地面的毫米数。负数表示最低点进入地面。

| 道具 | 原版首次冲量步末 | 凸包首次冲量步末 | 原版 F48 末 | 凸包 F48 末 | 凸包全段最低子步 |
| --- | --- | --- | --- | --- | --- |
| 罗盘 | 21.822，步 3/10 | 0.100，步 8/20 | 27.438 | 4.039 | −1.034 |
| 青釉杯 | 8.142，步 4/10 | 约 0，步 8/20 | 13.802 | 3.273 | −0.260 |

原单盒使用 240 Hz。另在相同 240 Hz 下改用三角化凸包，首次冲量步末的最低点分别为 0.100 和 0.003 毫米，罗盘后续最大下穿仍为 4.415 毫米。正式候选同时将求解频率提高到 480 Hz。F51 实测两件分别下穿 0.977 和 0.013 毫米。不能据此宣称没有穿插或已经静止。现有镜头只保留首次撞地后的 3 个作品帧。

- `0-exact480.directorpack` 和 `1-exact480.directorpack` 为可编辑的候选副本。原版 `0-box.directorpack`、`1-box.directorpack` 与 `review09` 的对应 avoid 包逐字节相同。所有输出独立，原作未写入。
- `report.json` 汇总各配置。各包同名 JSON 保存每个作品帧和自由运动的全部子步，含冲量及最低点高度。首次冲量读数取求解步末，未求连续碰撞的精确时刻。
- `views-OCUT9w/front.mp4`、`reverse.mp4` 各包含罗盘和杯子完整动作，104 帧，约 4.33 秒。两栏同机位同步跟随外形。道具按真实网格重绘，人物为关节示意。底部是固定地面的侧向外轮廓投影。
- `views-OCUT9w/height.json` 保存两版 Unity CPU 回读的所有帧末最低点。原版取 `gripcheck/read-rn4f0hnv`，候选取 `gripcheck/read-aieedetd` 和 `surface-gocmwvpa`，校验输入包哈希。对照离线轨的最大高度偏差分别小于 0.000116、0.000065 毫米。另反解候选原生工程的欧拉角关键帧交叉检查高度。
- `views-OCUT9w/check/report.json` 记录双机位各自完整 1× 播放。单个离线浏览器关闭 GPU 与硬件解码，208/208 帧全部观测，丢帧 0，迟超一帧 0，实播合计 8.683 秒。

## 最小接入

在 `choose` 生成待预览的松手镜头后，从已初始化的 Rapier 和该镜头建立可选后端。两项返回值配套传入，不改变默认求解。宿主仍在确认时才导出新副本，撤销时使用原包。

```js
import {createTake} from '../../../index.mjs'
import {bake} from '../../studio/bake.mjs'
import {surfaceLanding} from './surface.mjs'
import {savePackage} from '../browser.mjs'

export async function preview(take, R, confirm) {
  const {project, overrides} = surfaceLanding(take, R, {hull: 'exact', hz: 480})
  const cache = bake(createTake(project, overrides), undefined, project)
  if (await confirm(cache)) return savePackage(project, cache)
}
```

仅适用于一件有固定缩放网格的松手道具和一块水平地面。以 GLB 三角面引用的实际顶点构造凸包，质量中心由 Rapier 计算，质量和摩擦等参数沿用原配置。凸包可用于平面支撑，不能代表孔洞、杯内壁和其他凹部。这里的 exact 表示显式生成凸包面，求解仍有数值误差。运行时必须保留相同后端与配置。已有工作台的默认重算仍用单盒，尚未改写其导入识别规则。

## 复现与断言

从 `MapStudio/physics` 执行。使用现有 Node、Rapier、Three、Python、Pillow、SciPy、NumPy、FFmpeg、ffprobe 和离线浏览器。命令复用先前的实采结果，不需要再开 Unity。每次将 trial、views 名称换为前一条打印的新目录名。若原生附件或采样哈希变动，核验会停止。

```powershell
$p = Join-Path $HOME 'Documents/ZaojingReview/CinePhysics-1213/core/project'
$env:TEMP = $env:TMP = "$p/landing/tmp"
$env:MAP_DIST = "$p/landing/dist"
New-Item -ItemType Directory -Path $env:TEMP -Force | Out-Null
node --single-threaded core/project/landing/run.mjs
node --single-threaded core/project/landing/views.mjs trial-yMRLLp
python -B core/project/landing/film.py trial-yMRLLp views-OCUT9w
$v = "$p/landing/trial-yMRLLp/views-OCUT9w"
node core/project/desk/play.mjs "$v" "$v/check"
```

`run.mjs` 在两份真实工程上逐项断言原版哈希、原作品帧、演员数据、保护键、非目标文档字段、首次正冲量与落地事件。试验标签 h240、h480、h960 是 Rapier 自动凸包，exact240、exact480、exact960 是显式三角化凸包。正式对照片固定使用 exact480。
