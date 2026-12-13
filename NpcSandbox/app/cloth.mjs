// The lining, trim and brocade use bind positions, so the weave follows skinning.
// Distance-field outlines fade at sub-pixel size to keep shoulder shots stable.
export function brocade(material,scholar){
  material.customProgramCacheKey=()=>scholar?'silk-schol':'silk-sail'
  material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 cut;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ncut=position;')
    shader.fragmentShader=`varying vec3 cut;
    float thread(float d,float radius){
      float w=max(.0001,fwidth(d)*.58);
      return (1.-smoothstep(max(0.,radius-w),radius+w,abs(d)))*min(1.,radius/w);
    }
    `+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      vec2 q=vec2(cut.x,cut.y);
      vec2 tile=vec2(q.x*1.1+q.y,q.y-q.x*1.1);
      vec2 cell=abs(mod(tile+.027,.054)-.027);
      float lozenge=thread(max(cell.x,cell.y)-.021,.0012);
      float flower=thread(length(abs(cell)-.006)-.004,.0011);
      float wave=sin(91.*q.x+4.*sin(21.*q.y))*.048+.92;
      vec3 base=diffuseColor.rgb*wave;
      vec3 silk=vec3(.71,.382,.112);
      float edge=${scholar?'cut.y-1.292':'cut.y-1.364+abs(cut.x)*.19'};
      float seam=thread(edge,.0019)+thread(edge+.007,.0009);
      base*=1.-smoothstep(-.042,-.014,edge)*.41;
      base=mix(base,silk,.58*seam);
      ${scholar?
        'base=mix(base,vec3(.31,.104,.041),.23*lozenge+.29*flower);':
        'base=mix(base,vec3(.12,.236,.199),.29*lozenge+.28*flower);'}
      diffuseColor.rgb=base;
    `)
  }
}
