# 运行时 GLB 道具导入

Windows 客户端在 `PropGlb.Import` 中校验并解码静态模型，在工程里保存 `glb:<SHA256>`。每个作品目录的 `Models` 文件夹保存原 GLB，名称按原始字节的 SHA-256 计算。复制作品需一起复制 `.director` 和 `Models`；同一模型摆放多次只保存一份。草稿、另存和示例复制都经过 `ProjectFiles`。缺模型、哈希不符时，打开操作会报出具体文件，导入错误不提交新道具。

`PropGlb.cpp` 使用原版 cgltf v1.15 的 `cgltf_parse`、`cgltf_validate`、`cgltf_accessor_unpack_floats` 与节点世界矩阵。Windows 版的 C 接口把顶点和资源索引交给 `ImportedGlb`，原始字节仅在解析期间固定。内嵌 PNG/JPEG 由 Unity 解码。每个实例沿用同一份可读网格、材质和贴图；最后一个实例释放模型资源。重建原生插件时在项目根运行 `Native\PropGlb\build.cmd`，需要 Visual Studio x64 C++ 工具。运行已打包客户端无需编译器与互联网。[cgltf 作者源代码 v1.15](https://github.com/jkuhlmann/cgltf/tree/v1.15) · [MIT 许可](cgltf.LICENSE)

Unity glTFast 可从字节数组异步加载，再异步实例化场景；Khronos 的 UnityGLTF 也提供运行时加载。本客户端使用同步的静态道具入口，使读盘、拖到指定帧和立即导出均得到同一份已准备的网格；保留现有 Built-in 和电影路径追踪对材质的读取方式。[Unity glTFast 6.12 运行时加载](https://docs.unity3d.com/Packages/com.unity.cloud.gltfast@6.12/manual/ImportRuntime.html) · [Khronos UnityGLTF](https://github.com/KhronosGroup/UnityGLTF)

支持 GLB 2.0 静态三角形、索引或非索引、节点整体变换、UV0、切线法线、metallic-roughness、底色、发光、双面和透明裁切。实时渲染读取遮蔽图，电影路径追踪通过三维几何计算遮蔽。每种材质显示 `源索引 · 作者名称`。GLB 中没有名字的材质保留源索引。蒙皮、动画、形变、顶点色、外链图、BLEND 和依赖必需扩展的文件会给出限制说明。电影输出沿用当前图集分辨率，底色、法线和自发光为每张 1024²，粗糙度与金属度为每张 512²。

模型作者可以添加空节点 `SOCKET_Tabletop` 或 `SOCKET_Sill`。接点名取前缀后的文字，位置与 +Z 轴经节点层级变换成为道具局部的位置与方向；`SOCKET_Join_` 开头的点还允许模块拼接。导入保持源单位米和原点，转换 glTF 与 Unity 坐标系，两个重名接点会报告歧义。没有作者标记的模型不生成假定接点。
