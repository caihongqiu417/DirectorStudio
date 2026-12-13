# 同一座低桥，从两端走一次

正画这座桥时，公共试走让身高 1.75 米的人走完了桥下 20 米。用同一个人的半径去量画面里的木梁，171 个足点中有 12 个会碰头。调换两个控制点再画，桥下最低处竟高了 7.96 厘米。地形路线的实验实现用同一组桥梁截面生成可见面和通行代理，两种画法都在行进 8.010 米时停住。改用 1.55 米身高，两端均能通过。

## 输入和测法

复用地形路线的两个原始输出。脚本验证桥和路的尺度、姿态、稳定编号及其余字段一致，两条路径的控制点顺序均反转。桥面编号 `upper`、长 22 米、标称宽 3.2 米、旋转 4°、抬高 0.92 米。桥下路编号 `lower`、长 20 米、标称宽 1.5 米。每份输入的 `ops` 均在独立空工程中预览，再由测试确认该预览并保存新文件。[正画输入](<C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/bridge/rolled-low.json>) · [反画输入](<C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/bridge/rolled-low-reverse.json>) · [输入生成脚本](../landform/bridge-survey.ts)

各层在同一个世界位置标 A、B，两种画法都从 A 到 B 和从 B 到 A 测一次。共 48 条结果，包含两种画法、两层路、两个行进方向、三种体型和两份实现。导航分辨率 0.125 米。取公共中心路线的足点，在两份实现上用独立入口的实际 `createWalkPlayback` 调 `walk`，速度 1.55 米/秒，固定每秒 30 帧。当导航拒绝时仍尝试沿同一中心线走，记录真正停下的帧和位置。三角面检查独立于试走，以圆形身体的投影检查上方最低面，向下检测足点到支撑面的误差。地面 XZ，右手系，Y 向上，距离统一为米。[步行入口](../../app/playability/traveller.ts) · [三角网格检查](../landform/mesh.ts)

## 桥下的结果

表中每行包含两岸相向试走，往返结果一致。圆身最低处按正画／反画列出。导航净高来自可达路线，窄路或净高被拒绝时另记原因。

| 身高、半径（米） | 实现 | 导航 | 实走距离（米） | 圆身最低处（米） | 会碰头的点数（共 171 点） |
|---|---|---|---:|---|---|
| 1.75、0.28 | 公共 | 可达，净高 2.044 | 20.000 | 1.693／1.773 | 12／0 |
| 1.75、0.28 | 实验 | 梁底净空不足 | 8.010 | 1.694／1.694 | 12／12 |
| 1.55、0.28 | 公共 | 可达，净高 2.044 | 20.000 | 1.693／1.773 | 0／0 |
| 1.55、0.28 | 实验 | 可达，净高 1.669 | 20.000 | 1.694／1.694 | 0／0 |
| 1.55、0.80 | 公共 | 路宽不足 | 20.000 | 1.653／1.712 | 0／0 |
| 1.55、0.80 | 实验 | 路宽不足 | 20.000 | 1.654／1.654 | 0／0 |

实验版常人体型从 A 出发在 (−2.880, 0.055, −1.795) 停住，从 B 出发在 (−2.606, 0.055, 2.179) 停住，都是第 156 帧，即 5.20 秒。较矮体型的导航净高比圆身对三角面实测值保守约 2.5 厘米。直径 1.60 米的测试体超过标称路宽 1.50 米，导航拒绝；试走按碰撞体移动，路边没有挡墙，中心线仍可走完。

桥面上三种体型，两份实现的往返导航和实走都可通过 22 米。公共导航报告最窄 3.200 米，实验导航计入桥侧构件后为 2.352 米。桥面 186 个足点均命中支撑面，公共网格与足点最大高差 21.50 毫米，实验网格为 0.54 毫米。桥下路足点与网格的最大高差小于 0.001 毫米。[逐条记录](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/bridge/run-R2f3Cv/results.json>)

## 与导出碰撞的关系

脚本用 Three.js 的 GLTFExporter 把两种桥的实际渲染网格各写成独立 GLB，分别从磁盘读回。为逐面核对，输出使用世界坐标、双面无纹理材质。用桥下路的同一组足点朝正上方发射单根射线，取最小命中距离。单根射线量头顶中心，表中的圆身另含肩侧覆盖范围。

| 网格文件 | 三角形 | 正画中心净高（米） | 反画中心净高（米） |
|---|---:|---:|---:|
| [公共正画](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/bridge/run-R2f3Cv/forward-public.glb>) · [反画](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/bridge/run-R2f3Cv/reverse-public.glb>) | 3,382 | 1.71260 | 1.78821 |
| [实验正画](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/bridge/run-R2f3Cv/forward-experimental.glb>) · [反画](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/bridge/run-R2f3Cv/reverse-experimental.glb>) | 2,880 | 1.71312 | 1.71312 |

公共导出从已确认的 World 调用 `compile` 和 `buildView`，将桥节点标成 `floor`，并将 `site.obstacles` 写入清单。本例公共碰撞代理数为零，梁、墩及栏杆的三角形却会随桥网格写出。Unity 接入对具有碰撞的节点给每个子网格装 MeshCollider。Unreal 接入用复杂网格作为简单碰撞，并为此类节点设置 BlockAll。[交换实现](../../renderer/exchange.ts) · [Unity 导入器](../../adapters/unity/Editor/ZaojingImport.cs) · [Unreal 导入器](../../adapters/unreal/import_zaojing.py)

公共渲染器单独生成梁和墩。实验桥的纵梁按水平法线挤出，保持竖直截面，桥墩沿跨度均布；渲染和代理使用同一截面。在这座桥上，实验编译提供 182 个带 `bridgePart` 的代理。直接拿它们校验现有 `exchange@1` 障碍数组会被严格 schema 拒绝。接公共出口时需让编译与渲染使用同一份桥结构，再显式映射交换契约的字段或升级契约。此次只实际运行 CPU 步行、几何导出读回和清单字段校验；完整含地形纹理的交换包、Unity 和 Unreal 宿主物理仍待主线验证。[公共桥网格](../../renderer/routes.ts) · [实验桥截面](../../sdk/landform/bridge.ts) · [交换格式](../../sdk/exchange.ts)

## 复现

在 `MapStudio` 下运行。每次运行将在目标目录创建新的 `run-*`，保留已有结果。测试使用工作台的 `saveProject` 保存 ZIP 工程，随后从磁盘经 `openProject` 重开，逐字段核对 World 和附件数量，再用重开的工程跑下表所有检测。两份输入、两份工程和四个 GLB 的 SHA-256 均记在 `results.json`。首次输出 `run-FrfYYn` 的工程文件误存为纯 JSON；这里的链接已指向重开验证通过的新工程。[工作台保存与打开](../../app/files.ts)

```powershell
node --import tsx tests/playability/bridge-crosscheck.mjs "C:/Users/26349/Documents/ZaojingReview/landform-source-1797094006029/bridge" "C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/bridge"
```

可编辑工程与本轮脚本：[正画工程](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/bridge/run-R2f3Cv/forward.zaojing>) · [反画工程](<C:/Users/26349/Documents/ZaojingReview/play-scene-1212-b/bridge/run-R2f3Cv/reverse.zaojing>) · [交叉复测](bridge-crosscheck.mjs)
