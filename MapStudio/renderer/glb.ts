/** Browser-free validation shared by the project archive and model loader.
 * Reading a project must not initialise the procedural foliage renderer. */
export type Media = Map<string,Blob>
export function validateGLB(data:ArrayBuffer) {
  const view=new DataView(data)
  if(data.byteLength<20||view.getUint32(0,true)!==0x46546c67||view.getUint32(4,true)!==2||view.getUint32(8,true)!==data.byteLength)
    throw Error('需要完整的 GLB 2.0 文件。')
  const n=view.getUint32(12,true)
  const json=JSON.parse(new TextDecoder().decode(new Uint8Array(data,20,n)))
  for(const chunk of [...(json.buffers??[]),...(json.images??[])])
    if(chunk.uri&&!chunk.uri.startsWith('data:'))throw Error('请先将所有资源嵌入 GLB，不接受外链纹理。')
  if(json.skins?.length)throw Error('该文件包含蒙皮，请先导出用于场景搭建的静态模型。')
}
