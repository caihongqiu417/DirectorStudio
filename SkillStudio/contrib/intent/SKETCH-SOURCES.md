# 草图来源与复核方法

实际看过 Google Quick, Draw! 的真人限时笔迹。留出样本中的剑既有十字简笔，也有分笔画出的护手、弯曲的刃和没有封口的柄；圆也会带缺口、重线甚至文字。工作台保留上传的原图，允许玩家只圈其中一处。匹配时将局部笔迹作为点集归一化，保留宽长比和各笔相对位置。投影到当前画面的地面范围与纸上的无标尺轮廓分别处理。[Quick, Draw! 数据格式和许可](https://github.com/googlecreativelab/quickdraw-dataset)

参考 $P 作者关于多笔输入、笔顺和方向的设计说明。本线采用主轴对齐与双向距离匹配，源码由本线编写。Motion Doodles 作者用连续的线、弧和环描述动作；Riot 制作人记录了团队用二十秒速写探索角色表达的过程。这两项资料用于区分图上画了什么、玩家想让它怎么动，以及进入可播放预览之后如何验证。[多笔点云识别](https://depts.washington.edu/acelab/proj/dollar/pdollar.html) · [Motion Doodles](https://www.cs.ubc.ca/~van/papers/2004-TOG-doodles/index.html) · [Riot 团队的早期速写与试玩](https://www.riotgames.com/fr/work-with-us/disciplines/dev-management/dont-go-chasing-waterfall-using-agile-methods-in-creative-development)

## 数据与修改

Google, Inc. 发布的 The Quick, Draw! Dataset 采用 CC BY 4.0。quickdraw.py 从官方简化向量中取 sword、circle、hammer、key、lollipop、zigzag、face 每类前 96 条，不按原游戏是否认出筛选。去掉时间、地区等无关字段。references.json 来自每类第 0 至 47 条，按弧长密度采样、主轴对齐后量化到 16×16 单元。prepare-references.ts 可以重新导出该文件。第 64 至 95 条用于留出测试。没有下载模型权重。[数据](https://github.com/googlecreativelab/quickdraw-dataset) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

human-input.json 随源码保留三张简化向量。圈的 ID 是 6175027131056128，脸是 4511079705083904，剑是 5879696199778304。human-review.mjs 把脸和剑两张独立真人画作排在同一张纸上检验局部选择，显示时做等比缩放和平移；将圈映射到测试视口时对齐其投影平面。合成的纸页由测试程序排版，不能当作一位玩家画的完整技能分镜。两笔改剑尖是自动化输入。成品预览中的角色和道具由本线程序绘制。
