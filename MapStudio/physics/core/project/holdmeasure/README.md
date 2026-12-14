# 持有修正的播放器实采复核

[罗盘实测](~/Documents/ZaojingReview/CinePhysics-1213/core/project/holdhost/play-uqau3gyg/measure-32ev25z8/0.measure.json) · [青釉杯实测](~/Documents/ZaojingReview/CinePhysics-1213/core/project/holdhost/play-uqau3gyg/measure-_7lumxom/1.measure.json) · [播放器批次](~/Documents/ZaojingReview/CinePhysics-1213/core/project/holdhost/play-uqau3gyg/report.json) · [原预览与接线](../holdfit/README.md)

私有 CPU 播放器把平移轨叠加在原持有解算之后。两份作品各 52 帧，24 帧每秒。只有 F9–14 改变。复核器没有再次启动播放器，也没有写入工程。它从原始 zstd 流补全未变帧，在有平移时读取该帧的实际导出网格。每帧都与本次播放器写出的 `states.geometry` 核对。没有用计划平移计算出的网格替代实采变化帧。

## 结论

两件作品共 104 帧，四只手每帧的材料、面序和三角顶点字节与原片完全一致。整身骨架文件也与原片逐字节一致。四组手对物和六组异手对共 1040 次整帧最近面搜索。按相邻时间点相同顶点做直线扫掠，合计 102 个区间，相交与未决均为零。原播放器日志记录了两件作品的 52 帧反向定位与各 6 帧撤销复查。

| 实测距离，毫米 | 罗盘 | 青釉杯 |
|---|---:|---:|
| 递出手 F11 | 1.009835 | 0.844060 |
| 递出手 F12 | 1.398902 | 1.367490 |
| 递出手 F13 | 1.399768 | 1.394557 |
| 全片十组最小间隙 | F14，0.355902 | F6，0.254641 |
| 接收手到道具最近距离 | F20，4.945218 | F20，5.468711 |
| 递出手与接收手最近距离 | F29，6.834858 | F20，30.305397 |
| F12 掌垫到实物表面 | 4.188209 | 11.968808 |
| F12 掌垫到指定握点 | 14.608686 | 16.050840 |
| F12 拇指、食指到实物表面 | 3.211、34.228 | 6.048、18.361 |
| 递出手 F35 → F36 | 0.408202 → 5.789034 | 0.652982 → 5.492408 |
| 实采道具顶点相对刚性平移的最大偏差 | 0.000060 | 0.000060 |

F11–13 递出手套均回到 1.5 毫米以内。掌垫和手指仍可离开道具，无法据此证明夹稳、受力或摩擦。整帧间隙为可见手部子网格的实测，帧间是线性运动假设。未覆盖其他身体部位、衣料、场景、碰撞体与引擎小数帧。上面链接的原预览影片由平移前后的网格计算生成，实采数值单独存放在此次报告。

## 用法

在本目录执行。使用 Python 3.14 的标准库 zstd、NumPy、SciPy 和 .NET 10 SDK。不启动引擎服务，不需要 GPU。每次运行在指定批次下新建 `measure-*`，不会覆盖旧报告。

```powershell
$root = '~/Documents/ZaojingReview/CinePhysics-1213/core/project'
$job = "$root/holdhost/play-uqau3gyg"
$env:HOLD_CAPTURE = $job
$env:OPENBLAS_NUM_THREADS = $env:OMP_NUM_THREADS = '1'
python -B -X utf8 measure.py $job "$root/retreat/world-1opy8km6" "$root/holdfit/check-RD4J1b"
python -B -X utf8 test_measure.py -v
```

只测一件时，在命令末尾追加 `0` 或 `1`。Python 接入可直接使用 `scan`。

```python
from measure import scan

report = scan(job, k, original, fit)
print(report['out'], report['minimum'], report['focusMaximumMm'])
print(report['rows'][12]['skinMm'], report['rows'][12]['padMm'])
```

- `job` 包含实际 `k.states.json` 与 `k.diff.bin`。后者只含非零平移帧，按作品时间递增，每帧包含原帧号和五组完整表面。`original` 的 `verified.json` 提供原包、骨架批次与原始压缩网格位置。`fit` 提供独立的 `binding.json`、`k.plan.json` 和 `k.scan.json`。
- `rows[t].closest` 保存每组最近面索引、材质与距离。面索引按导出分组内的扁平三角顺序。前四组顺序由 `order` 标明，第五组为物件。主手和靠近的面还保存实测三角坐标。世界位置为 Unity 原生坐标，单位米。`shiftMm` 是实测世界位移，单位毫米。
- `intervals[t]` 对应 F[t] 到 F[t+1]。使用原 [Linear.cs](../sweep/Linear.cs) 的扫掠与 [Distance.cs](../gripcheck/Distance.cs) 的面距算法。若帧缺失、顺序错误、网格摘要或绑定不符、四手变化、道具不满足刚性平移、最近面不合预期，或任一组出现穿插或未决，则抛错，不写成功报告。
- 三项回归测试已通过，覆盖实际批次与日志、截断和乱序、单手顶点被改以及错误物件位移。两件复核合计新增约 0.70 MB，临时编译仅写在对应的 `measure-*` 子目录内。
