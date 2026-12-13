import {fastPreview} from './preview.mjs'
import {shotCamera} from './guide.js'

/** Full-size pointwise projection. One network request at the shot boundary.
 * Uses its own canvas/context, leaving the editor's GL state untouched.
 * Float uniforms and the native implementation share the same BGR layout.
 */
export function shotDisplay(target){
  target.width=512
  target.height=288
  const gl=target.getContext('webgl2',{alpha:false,antialias:false,preserveDrawingBuffer:true})
  if(!gl)throw Error('本机试色需要 WebGL2')
  const program=gl.createProgram()
  function attach(type,text){
    const shader=gl.createShader(type)
    gl.shaderSource(shader,text)
    gl.compileShader(shader)
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(program,shader)
    gl.deleteShader(shader)
  }
  attach(gl.VERTEX_SHADER,`#version 300 es
    void main(){
      vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
      gl_Position=vec4(p*2.-1.,0.,1.);
    }`)
  attach(gl.FRAGMENT_SHADER,`#version 300 es
    precision highp float;
    uniform highp sampler2D material;
    uniform vec4 plane[16];
    uniform vec3 weight[20];
    out vec4 frag;
    void main(){
      vec3 x=texelFetch(material,ivec2(gl_FragCoord.xy),0).bgr*255.;
      vec3 y=weight[0]+x.x*weight[1]+x.y*weight[2]+x.z*weight[3];
      for(int i=0;i<16;++i){
        y+=max(dot(plane[i],vec4(1.,x)),0.)*weight[4+i];
      }
      frag=vec4(clamp(y.bgr/255.,0.,1.),1.);
    }`)
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  gl.disable(gl.DITHER)
  const texture=gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D,texture)
  gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,512,288)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true)
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE)
  const planes=gl.getUniformLocation(program,'plane[0]')
  const weights=gl.getUniformLocation(program,'weight[0]')
  let active=false,disposed=false
  function prepare(encoded){
    const buf=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))
    const x=new Float32Array(buf.buffer)
    if(x.length!==124||!x.every(Number.isFinite))throw Error('试色参数格式不对')
    const p=Float32Array.from({length:64},(_,i)=>x[(i%4)*16+Math.floor(i/4)])
    gl.uniform4fv(planes,p)
    gl.uniform3fv(weights,x.subarray(64))
    active=true
  }
  function draw(canvas){
    if(!active||disposed||gl.isContextLost())throw Error('试色需要重新初始化')
    if(canvas.width!==512||canvas.height!==288)throw Error('输入画布必须为 512 × 288')
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,canvas)
    gl.drawArrays(gl.TRIANGLES,0,3)
  }
  function reset(){
    active=false
    gl.clear(gl.COLOR_BUFFER_BIT)
  }
  function dispose(){
    if(disposed)return
    reset()
    gl.deleteTexture(texture)
    gl.deleteProgram(program)
    disposed=true
  }
  return {gl,prepare,draw,reset,dispose}
}

export function localShotCamera(v,target,endpoint='/preview'){
  const display=shotDisplay(target)
  // Do not JPEG-compress the calibration pair. The shader will subsequently
  // read the native material pixels. Both paths see the same colour space.
  const trainer=fastPreview(document.createElement('canvas'),{codec:'rgba',endpoint,mapOnly:true})
  let pending=false,generation=0
  function reset(){
    generation++
    pending=false
    trainer.reset()
    display.reset()
  }
  async function request(source,pass,id,key){
    const tag=generation
    if(key){
      pending=true
      const response=await trainer.request(source,pass,id,key,true)
      if(tag!==generation)return
      pending=false
      if(!response?.shotMap)throw Error('请启用首帧拟合服务')
      display.prepare(response.shotMap)
      // Draw the prediction even at the seed. The fitted pair is excluded
      // from every quality metric.
      display.draw(source)
      return response
    }
    if(pending)return
    display.draw(source)
    return {shot:true}
  }
  const camera=shotCamera(v,{request,reset})
  return {...camera,gl:display.gl,dispose(){camera.reset();display.dispose()}}
}
