import * as T from 'three'

// Thin-lens approximation for the preview. The crisp foreground masks samples
// from across a depth edge; the film only applies the effect to dialogue shots.
export function lens(renderer){
  if(!renderer.extensions.has('EXT_color_buffer_float'))return (scene,cam)=>renderer.render(scene,cam)
  const film=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,samples:4,depthTexture:new T.DepthTexture(1,1)})
  const screen=new T.Scene(),ortho=new T.OrthographicCamera(-1,1,1,-1,0,1)
  const uniforms={colorTex:{value:film.texture},depthTex:{value:film.depthTexture},nearFar:{value:new T.Vector2()},distanceF:{value:1},blur:{value:0},cinematic:{value:0}}
  screen.add(new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    depthTest:false,depthWrite:false,uniforms,
    vertexShader:'varying vec2 st; void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:`varying vec2 st;
    uniform sampler2D colorTex;
    uniform sampler2D depthTex;
    uniform vec2 nearFar;
    uniform float distanceF,blur,cinematic;
    float depth(vec2 uv){
      float d=texture2D(depthTex,uv).r;
      return nearFar.x*nearFar.y/(nearFar.y-(nearFar.y-nearFar.x)*d);
    }
    void main(){
      vec3 color=texture2D(colorTex,st).rgb;
      float z=depth(st);
      float coc=blur*smoothstep(.10,.82,1.-distanceF/z);
      if(coc>0.0004){
        float weight=1.;
        vec2 dir=vec2(1.,0.);
        mat2 rot=mat2(-.73737,.67549,-.67549,-.73737);
        for(int i=0;i<32;i++){
          dir=rot*dir;
          vec2 p=st+vec2(.5625,1.)*dir*coc*sqrt((float(i)+.5)/32.);
          float k=smoothstep(distanceF*1.13,distanceF*1.45,depth(p));
          vec3 col=texture2D(colorTex,p).rgb;
          k*=1.+min(1.,dot(col,vec3(.25,.56,.19)));
          color+=col*k;
          weight+=k;
        }
        color/=weight;
      }
      vec2 p=st-.5;
      if(cinematic>.5){
        vec3 bloom=vec3(0.);
        vec2 dir=vec2(.5625,1.);
        vec2 angle=vec2(.7071,.7071);
        for(int j=0;j<18;j++){
          float r=(float(j)+1.)/18.;
          vec3 point=texture2D(colorTex,st+dir*angle*r*r*.043).rgb;
          bloom+=clamp(point-vec3(.92),0.,9.)*(1.-r*.57);
          angle=mat2(-.73737,.67549,-.67549,-.73737)*angle;
        }
        color+=bloom*.018;
        color=color*vec3(1.05,.965,.935)+vec3(.003,.0065,.013);
        color=mix(vec3(dot(color,vec3(.213,.715,.072))),color,1.074);
        color*=1.-.18*smoothstep(.055,.34,dot(p,p));
      }
      color*=1.-.42*smoothstep(.065,.43,dot(p,p));
      gl_FragColor=vec4(color,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
  })))
  return function(scene,cam,mode,distance){
    if(!['close','pair','action','portrait'].includes(mode))return renderer.render(scene,cam)
    const {width,height}=renderer.domElement
    film.setSize(width,height)
    uniforms.nearFar.value.set(cam.near,cam.far)
    uniforms.distanceF.value=distance
    uniforms.cinematic.value=mode==='action'||mode==='portrait'?1:0
    uniforms.blur.value=mode==='action'?.0028:mode==='portrait'?.027:mode==='close'?.021:.0075
    renderer.setRenderTarget(film)
    renderer.render(scene,cam)
    renderer.setRenderTarget(null)
    renderer.render(screen,ortho)
  }
}
