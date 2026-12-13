import { z } from 'zod'
import type { PreviewFrame } from '../sdk/preview.js'

// Only numeric weights are accepted. Feature order and normalization match
// tools/learn_preview.py. No time, object-specific key or reference RGB input.
const row=(n:number)=>z.array(z.number().finite().min(-65504).max(65504)).length(n)
const weights=z.strictObject({
  input:z.literal(10),hidden:z.literal(16),w1:z.array(row(16)).length(10),
  b1:row(16),w2:z.array(row(3)).length(16),b2:row(3)
})
const vertex=`#version 300 es
void main() {
  vec2 p=vec2(gl_VertexID==1 ? 3. : -1.,gl_VertexID==2 ? 3. : -1.);
  gl_Position=vec4(p,0.,1.);
}`
const fragment=`#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D blockRGB, normals, depths, ids;
uniform vec4 w1[40], b1[4];
uniform vec3 w2[16], b2;
out vec4 outputRGB;
float decode(vec3 c){return dot(floor(c*255.+.5),vec3(1.,256.,65536.));}
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy);
  p.y=textureSize(blockRGB,0).y-p.y-1;
  vec3 color=texelFetch(blockRGB,p,0).rgb;
  vec3 n=texelFetch(normals,p,0).rgb;
  float d=decode(texelFetch(depths,p,0).rgb);
  float key=decode(texelFetch(ids,p,0).rgb);
  float x[10]=float[10](color.r,color.g,color.b,n.r,n.g,n.b,
     d/(d+20000.),float(key>0.),float(key==1.),float(key==2.));
  vec3 y=b2;
  for(int i=0;i<4;++i){
    vec4 h=b1[i];
    for(int j=0;j<10;++j)h+=x[j]*w1[j*4+i];
    h=max(h,vec4(0.));
    for(int k=0;k<4;++k)y+=h[k]*w2[4*i+k];
  }
  outputRGB=vec4(1./(1.+exp(-y)),1.);
}`

/** A separate WebGL context makes the learned colour pass impossible to
 * feed into picking, lighting, screenshots or geometry by accident. */
export function appearancePreview(data:unknown){
  const params=weights.parse(data)
  const canvas=document.createElement('canvas')
  const gl=canvas.getContext('webgl2',{antialias:false,alpha:false,depth:false,preserveDrawingBuffer:true})
  if(!gl)throw Error('试色需要 WebGL 2')
  const program=gl.createProgram()!
  for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]] as const){
    const s=gl.createShader(type)!
    gl.shaderSource(s,source)
    gl.compileShader(s)
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s)??'着色器无效')
    gl.attachShader(program,s);gl.deleteShader(s)
  }
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program)??'试色不可用')
  gl.useProgram(program)
  gl.disable(gl.DITHER)
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE)
  const uniform=(name:string)=>gl.getUniformLocation(program,name)
  gl.uniform4fv(uniform('w1[0]'),params.w1.flat())
  gl.uniform4fv(uniform('b1[0]'),params.b1)
  gl.uniform3fv(uniform('w2[0]'),params.w2.flat())
  gl.uniform3fv(uniform('b2'),params.b2)
  const textures=['blockRGB','normals','depths','ids'].map((name,i)=>{
    const t=gl.createTexture()
    gl.activeTexture(gl.TEXTURE0+i)
    gl.bindTexture(gl.TEXTURE_2D,t)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
    gl.uniform1i(uniform(name),i)
    return t
  })
  const predict=({width,height,block,id,normal,depth}:PreviewFrame<HTMLCanvasElement>)=>{
    if(block.width!==width||block.height!==height||[normal,depth,id].some(t=>t.length!==width*height*4))
      throw Error('场景与试色图层大小不一致。')
    if(canvas.width!==width||canvas.height!==height){
      canvas.width=width;canvas.height=height;gl.viewport(0,0,width,height)
    }
    gl.activeTexture(gl.TEXTURE0)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,block)
    for(const [i,bytes] of [normal,depth,id].entries()){
      gl.activeTexture(gl.TEXTURE1+i)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
    }
    gl.drawArrays(gl.TRIANGLES,0,3)
    return canvas
  }
  const synchronize=()=>{
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4))
    if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR)throw Error('试色绘制失败。')
  }
  return {canvas,gl,predict,synchronize,dispose(){
    textures.forEach(t=>gl.deleteTexture(t))
    gl.deleteProgram(program)
    canvas.remove()
  }}
}
