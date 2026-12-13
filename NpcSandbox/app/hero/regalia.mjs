import * as T from 'three'

// The two original costumes pack ribbons, metal, clothing and hair into one
// atlas each. Dye in linear colour, before the material's normal/roughness pass.
// Keep the weave, edge wear, occlusion and highlights from the source atlases.
export const regalia={
  azurite:    {silk:0x1266b3,shade:0x102852,sash:0xcbf6ff,trim:0xb8eaff,flash:0x51efff,stone:0x0084cb},
  cinnabar:  {silk:0xbd1a1a,shade:0x340811,sash:0xfc9625,trim:0xffb541,flash:0xff6a16,stone:0xda2e0c},
  harborWoman:{silk:0xebebd8,shade:0x0c494e,sash:0x119a83,trim:0xffd36b,flash:0x5effda,stone:0x008775},
  harborMan:  {silk:0x482279,shade:0x190f36,sash:0xb675ef,trim:0xb8a1ea,flash:0xc676ff,stone:0x691bb1}
}
const rgb=hex=>'vec3('+new T.Color(hex).toArray().map(n=>n.toFixed(5)).join(',')+')'

function pattern(material,look,code){
  const m=material.clone(),base=material.onBeforeCompile
  m.customProgramCacheKey=()=>`fantasy-${look}-${material.name}`
  m.onBeforeCompile=(shader,renderer)=>{
    base.call(material,shader,renderer)
    shader.vertexShader='varying vec3 patternPoint;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\npatternPoint=position;')
    shader.fragmentShader='varying vec3 patternPoint;\n'+shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\n'+code)
  }
  return m
}

export function brocadeDye(material,look){
  const {silk,shade,sash,trim}=regalia[look]
  const frost=look==='azurite',moon=look==='harborWoman',night=look==='harborMan'
  return pattern(material,look,`
    vec3 dye=diffuseColor.rgb;
    float value=sqrt(dot(dye,vec3(.299,.587,.114)));
    vec3 q=patternPoint;
    ${frost||moon?`
      float binding=smoothstep(.16,.46,(dye.r-dye.b)/max(.004,dye.r));
      float upper=smoothstep(.825,.914,q.y);
      float band=(1.-smoothstep(.035,.058,abs(q.y-.916)))*(1.-smoothstep(.13,.19,abs(q.x)));
      vec3 cloth=mix(${rgb(shade)},${rgb(silk)},upper*(1.-band*.76));
      vec3 thread=mix(cloth,${rgb(sash)},binding);
      float lustre=clamp((value-.054)*3.5,.08,1.17);
      vec3 silkDye=thread*lustre*lustre;
      float seam=abs(fract((abs(q.x)+q.y)*15.4)-.5);
      float second=abs(fract((abs(q.x)-q.y)*15.4)-.5);
      float weave=1.-smoothstep(.016,.044+fwidth(seam),max(seam,second)-.33);
      silkDye*=1.+.084*weave*(1.-smoothstep(.035,.13,fwidth(seam)));
      float hair=max(smoothstep(1.227,1.272,q.y),step(q.z,-.099)*step(1.004,q.y));
      diffuseColor.rgb=mix(silkDye,dye*vec3(.54,1.25,2.84)+vec3(.002,.005,.013),hair*(1.-binding));
    `:`
      float bronze=smoothstep(.19,.37,dye.g/max(.007,dye.r))*smoothstep(.175,.38,value);
      float enamel=smoothstep(.22,.51,(dye.r-dye.b)/max(.005,dye.r));
      vec3 lacquer=mix(${rgb(shade)},${rgb(silk)},enamel);
      vec3 coat=lerpColour;
      diffuseColor.rgb=mix(coat,${rgb(trim)}*(value*1.34),bronze);
    `.replace('lerpColour',night?'lacquer*clamp(value*value*6.7,.06,1.4)+dye*.044':'dye*vec3(1.21,.91,.89)')}`
  )
}

export function collarDye(material,look){
  const {shade,trim}=regalia[look]
  return pattern(material,look,`
    float l=dot(diffuseColor.rgb,vec3(.299,.587,.114));
    diffuseColor.rgb=mix(${rgb(shade)}*(.58+5.*l),${rgb(trim)}*(.3+l*1.04),smoothstep(.062,.143,l));`)
}

// In bind coordinates the forehead pattern stays attached to the face, even
// through speech, eyebrow raises, tilts and profile shots. Fade fine strokes
// once the camera can no longer resolve them.
export function seal(material,look){
  const {stone,flash}=regalia[look]
  const moon=look==='harborWoman',night=look==='harborMan'
  const high=moon||look==='azurite'?'1.393':'1.528'
  return pattern(material,look,`
    vec2 mark=vec2(abs(patternPoint.x),patternPoint.y-${high})*1000.;
    mark.y-=${moon?'27.':night?'29.':'26.'};
    float width=max(.44,.63*fwidth(mark.y));
    float heart=mark.x+abs(mark.y)*.45-3.02;
    float arabesque=abs(mark.y+5.4-1.24*mark.x+.042*mark.x*mark.x)-1.04;
    float thorn=abs(mark.y+4.2-.194*mark.x-.056*mark.x*mark.x)-.77;
    float shape=${moon?'abs(length(mark-vec2(.0,2.))-7.)-1.1':night?'min(thorn,arabesque)':'arabesque'};
    float symbol=min(heart,max(shape,max(mark.x-13.,3.7-mark.x)));
    float ink=(1.-smoothstep(-width,width,symbol))*smoothstep(.086,.112,patternPoint.z)*(1.-smoothstep(2.,6.,width));
    diffuseColor.rgb=mix(diffuseColor.rgb,${rgb(stone)},ink);
    totalEmissiveRadiance+=${rgb(flash)}*.38*ink*(1.-smoothstep(-1.45,-.32,heart));`)
}
