# 重新落脚前后的同机位复拍

先看 `film-qoi8nvoi/2-side.mp4` 的 F129，再看 `2-other.mp4`。原片里箱子第二次扫向小腿，右栏演员已经走过箱子。两版接触时的骨盆横向位置相差 212 毫米，到 F129 已相差 272 毫米。这个空间代价需要导演判断。

全部影片在本机取证根目录的 `core/grade/deflectview/film-qoi8nvoi`。左栏原走位，右栏重排，片长各 6.125 秒，147 帧，24 帧每秒，1600 × 964。主面和反面都显示固定全身和同步近景。近景取两只对应右脚的中点作为共同参照，左右两栏不分别追踪箱子。箱子离开近景后，请看全身画面。

| 片名 | 原版与试排 | 最大骨盆横移 | 值得复看 |
| --- | --- | ---: | --- |
| 0-side.mp4、0-other.mp4 | 正向，带内部边处理的三角面地板 | 80 毫米 | F95 支撑结束后才改动。F119.375 原大腿穿箱 22.126 毫米，重排后该段不再相交。 |
| 1-side.mp4、1-other.mp4 | 反向换位，同一三角面地板 | 295 毫米 | F71 原腿部卡箱，F85 新版右脚持续推箱。过箱后的落点与原作不同。 |
| 2-side.mp4、2-other.mp4 | 反向换位，倾斜小盒地板 | 272 毫米 | F129.5 原小腿穿箱 114.857 毫米。右栏全段峰值在 F71，仍为 3.310 毫米。 |

三组的演员、位置、地面及箱子都从各自的可编辑工程及独立审核重建。逐一重开 SDK，验证骨点、箱轨、每个受力子步和地面对箱子的合力。实际绘制单骨绑定排练 GLB 全部三角形、动态箱体及工程中的地面摘取面。复用 [CPU 深度光栅化](../../project/sustainview/raster.mjs)。影子为示意，未显示其余场景装饰与水面。没有运行 Unity。

- 画面顶部标出当前和最大骨盆水平偏移。每栏箱移是当前相对首帧的箱心水平净位移。末帧演员回到原路线时，箱子停留位置与原轨仍相差 367、1187 和 1490 毫米。
- 红色标记全身可见网格进入箱体超过 5 毫米的物理步。绿色只标记达到 1 毫米联合条件的区间，含受力点、同一部位的可见接触、地面承重与双腿交线检查。两种颜色之间还有大量中间情形。黄色冲量和入箱峰值覆盖本作品帧末尾的八个物理步，F0 只看首个采样。图像每秒 24 帧，无法直接看清每秒 192 个子步内的毫米级差别。
- 反面机位会看到箱子挡住右腿。主面与反面按同一时基对读。反向两版在接触时都接近旧正向路径，仅相差约 15、2 毫米。具体用量、几何证据、脱离步数及失败对照见 [deflect](../deflect/README.md)。

## 复算

在 `MapStudio/physics` 下设置 `CINE_CORE` 指向取证目录的 core。需要现有 Node、Rapier、three、Python、NumPy、Pillow、微软雅黑、FFmpeg 和 ffprobe。每次输出至独立新目录。预查构图可追加 `--still 71 85 119 129`，正式输出时去掉该选项。

~~~powershell
$core = $env:CINE_CORE
$out = "$core/grade/deflectview"
$prev = "$core/grade/deflect"
$old = "$core/project/bedcheck"
$base = "$core/grade/bedmesh/run-ByBZC0"
New-Item -ItemType Directory -Path $out -Force | Out-Null
$env:TEMP = $env:TMP = $env:MAP_DIST = $out
python -B core/grade/deflectview/film.py $base $out --pair '正向   三角地面' "$prev/run-aAWoB5" "$old/review-qa1f4ps0" "$prev/review-ga8x_1pl" --pair '反向   三角地面' "$prev/run-ql1jwA" "$prev/review-mzwsoram" "$prev/review-9qz9qpap" --pair '反向   分块地面' "$prev/run-I3f2cr" "$old/audit-60djgvad" "$prev/review-9w1kcwao"
$film = "$out/film-qoi8nvoi"
python -B core/grade/deflectview/review.py $film
~~~

`film.json` 记录输入与审核摘要、实际机位、影片 SHA-256、帧率和时长。重新输出后需替换最后两行所用的影片目录。核验脚本逐片解码缩图，核对每支 147 帧和文件摘要，抽查 F71、F85 和 F119 或 F129。留存 `review-cs7tpelx` 中的三张对照表和 `decoded.json`，共解码 882 帧，没有重复的整幅缩图。此项只验证离线编码。原速浏览器播放由主线另行记录，入口为 `node core/project/desk/play.mjs $film $独立播放目录`。
