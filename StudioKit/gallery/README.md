# 可编辑地图作品架

在地图工作台点「逛逛作品」，选一张地图预览。选择「原版」比较，点「确认修改」进入编辑，也可以放弃。先另存想保留的工程。作品架只读，保存会得到独立的 `.zaojing` 副本。

| 作品 | 可试的操作 | 节点 | 内嵌模型 | 制作源码 |
| --- | --- | ---: | ---: | --- |
| 听潮湾 | 拉近茶桌，移动一只杯子 | 685 | 17 | [海湾布景与道具](../../MapStudio/experiments/bay-home/README.md) |
| 岚沟矿场 | 沿站点试走，给小车留出通道 | 155 | 11 | [矿场与生产线](../../MapStudio/experiments/works-loop/README.md) |
| 鸣金渡 | 试走三路，切到桥头回望 | 329 | 0 | [河谷与路线](../../MapStudio/experiments/lane-valley/README.md) |
| 雁回岭 | 比较不同机位，调整山径和驿站 | 189 | 4 | [山村与植被](../../MapStudio/experiments/ridge-village/README.md) |
| 岬湾 · 六角格 | 观察山口两边的道路与村镇 | 1502 | 29 | [格网工坊](../../MapStudio/experiments/frontier-grid/README.md) |
| 岬湾 · 方格 | 对比方格道路与六角格的走向 | 1418 | 36 | [格网工坊](../../MapStudio/experiments/frontier-grid/README.md) |

这些工程与封面选自造境公开作品架。内嵌的 GLB 均由对应实验的程序建模脚本生成，工程内保留出处与哈希。部分场景还引用同版 `MapStudio/data` 的内置资源，详见[素材、作者、CC0 许可与文件哈希](../../MapStudio/data/credits.json)。需要一并保留内置库和造境渲染器。

鸣金渡与矿场带有 `navigation.json`。矿场另有 `transport.json`，两张格网地图另有 `frontier-grid/board-v1.json`。公共编辑器保存时保留这些附件。编辑传送网络、格制或重算格子配方请使用对应实验工具。手工移动受配方控制的物件后，专用工具可能拒绝覆盖修改，建议先保留原版。

## 独立接入

从已安装依赖并完成构建的仓库根目录启动地图服务。

```powershell
$env:ZAOJING_WORKS = (Resolve-Path ./StudioKit/gallery).Path
node MapStudio/server/start.mjs
```

在控制台输出的工作台地址后加 `?work=bay` 可直接预览听潮湾。服务通过 `GET /api/status` 的 `works` 字段给出清单，只允许按清单中的编号读取 `/api/works/{id}.jpg` 与 `/api/works/{id}.zaojing`。接入其他作品可参考[作品架协议](../../MapStudio/docs/作品架与试色.md)。
