import type {Color} from 'three'

/** 在线性色空间中保留用户选色的色相。导出几何的宿主也能直接取到墨底和描边色。 */
export function inkPalette(base:Color,edge:Color){
  const scale=Math.max(.045,base.r,base.g,base.b)
  edge.lerp(base,.27)
  const peak=Math.max(edge.r,edge.g,edge.b)
  if(peak<.015)edge.setRGB(.31,.37,.48)
  else edge.multiplyScalar((.48+.37*peak)/peak)
  base.multiplyScalar(.014/scale).addScalar(.0024)
}

// 边缘与墨底各自求值。远处的亚像素细线要按覆盖率减弱，避免整片变成高亮色。
export const inkFragment=/* glsl */`
  float inkLine(float d,float width){
    float aa=max(.001,fwidth(d)*.64);
    return (1.-smoothstep(max(0.,width-aa),width+aa,abs(d)))*min(1.,width/aa);
  }
  #if defined(VEIL)
    vec4 brushedInk(vec2 uv){
      float u=uv.x,v=uv.y*2.-1.;
      float flow=u*7.7-time*2.6;
      float curl=.031*sin(flow+v*5.)+.019*sin(flow*2.7+v*9.);
      float d=abs(v+curl);
      float fibers=.5+.5*cos(v*39.+curl*19.+sin(u*10.+v*5.));
      float dry=smoothstep(.53,.94,d);
      float cover=(1.-smoothstep(.74,1.,d))*(1.-dry*.62*fibers);
      float rim=inkLine(d-.71,.042);
      float grain=inkLine(v-.45+curl*2.,.015)*(.5+.5*sin(flow));
      float bevel=pow(d*.91,4.);
      vec3 body=tint*(.63+fibers*.45+bevel*.74);
      vec3 trim=mix(accent,vec3(1.),.11);
      float line=rim*(.21+.69*vInk.y)+.64*grain;
      vec3 rgb=body+trim*line*(.53+.42*glow);
      return vec4(rgb,cover*min(1.,vInk.w*1.23));
    }
  #elif !defined(SPRITE)
    vec4 lacquer(vec2 uv){
      float u=uv.x,v=uv.y;
      vec3 n=normalize(cross(dFdx(viewPos),dFdy(viewPos)));
      vec3 eye=normalize(-viewPos);
      float rim=pow(clamp(1.-abs(dot(n,eye)),0.,1.),3.7);
      float sweep=dot(reflect(-eye,n),normalize(vec3(.23,.73,-.51)));
      float sheen=.5+.5*sin(sweep*4.5+u*1.7+time*.93);
      float mark=0.,trim=0.;
      if(vInk.x<.5){
        // 晶体的三角面以中线为轴，沿切面留出细小反光。
        float edge=abs(u-.5)+abs(v-.49);
        trim=inkLine(edge-.47,.014)*(.45+.5*sheen);
        mark=inkLine(sweep-.72+v*.23,.039);
      }else if(vInk.x<1.5){
        float stripe=5.*(v-.03+.09*sin(u*4.-1.5)+.08*u*u);
        float cell=length(vec2((u-.763)*11.,(fract(stripe)-.5)*2.55));
        float veins=inkLine(sin(stripe*3.14159),.1);
        trim=inkLine(abs(2.*v-1.)-.94,.027)+inkLine(cell-.59,.09);
        mark=veins*.48+inkLine(u-.836-.036*sin(v*28.),.009);
      }else if(vInk.x<2.5){
        float stream=sin(18.84956*u+2.6*sin(6.*v+time)+time*2.);
        trim=inkLine(stream,.066)*(.24+.77*sheen);
        mark=inkLine(sweep-.81,.036);
      }else{
        float edge=abs(2.*v-1.);
        trim=inkLine(edge-.91,.029)+inkLine(u-.91,.013);
        mark=inkLine(edge,.038)+.24*inkLine(sin(26.*u+edge*4.),.14);
      }
      vec3 body=tint*(.48+.98*sheen+.42*vInk.y);
      vec3 glint=mix(accent,vec3(1.),.15);
      vec3 rgb=body+glint*(.47*rim+.39*mark+.83*trim)*(.6+.32*glow);
      return vec4(rgb*vInk.z,vInk.w);
    }
  #endif
`
