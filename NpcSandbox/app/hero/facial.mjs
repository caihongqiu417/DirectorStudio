import {BufferGeometry,Float32BufferAttribute,MathUtils} from 'three'

const smooth=(a,b,x)=>MathUtils.smoothstep(x,a,b)
const bell=x=>Math.exp(-x*x)

// Change the resting profile below the orbital rim. Keep the eyelids registered
// to the eyeballs, and leave the ears, neck, hands and hairline in place.
export function sculptHarbor(face,scholar){
  const p=face.geometry.attributes.position
  const eye=scholar?1.393:1.528
  for(let i=0;i<p.count;i++){
    const a=p.getX(i),x=Math.abs(a),y=p.getY(i),h=eye-y,z=p.getZ(i)
    const mask=smooth(.042,.098,z)*smooth(.009,.025,h)*(1-smooth(.089,.112,h))
    if(!mask)continue
    const cheek=mask*bell((x-.043)/.021)*bell((h-.04)/.024)
    const jaw=mask*bell((x-.042)/.018)*bell((h-.074)/.032)
    const nose=mask*bell(x/.012)*bell((h-.035)/.015)*smooth(.135,.144,z)
    if(scholar){
      p.setXYZ(i,a+Math.sign(a)*(.004*cheek+.003*jaw),y+.002*cheek,z+.003*cheek-.003*nose)
    }else{
      p.setXYZ(i,a-Math.sign(a)*(.002*cheek+.004*jaw),y-.003*cheek-.003*nose,z-.004*cheek+.004*nose)
    }
  }
  face.geometry.computeVertexNormals()
  if(scholar)return
  // Use bind-space detail. The laugh lines and silver stubble must follow
  // the face morphs and skinning, even when the actor turns into profile.
  face.material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 skinPoint;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nskinPoint=position;')
    shader.fragmentShader='varying vec3 skinPoint;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      vec3 mm=skinPoint*1000.;
      vec2 q=vec2(abs(mm.x),mm.y-1455.);
      float front=smoothstep(72.,114.,mm.z)*(1.-smoothstep(59.,70.,q.x));
      float fold=q.x-(28.-q.y*.51-.008*q.y*q.y);
      float eye=q.y-57.-.021*(q.x-31.)*(q.x-31.);
      float crinkle=exp(-.19*eye*eye-.004*(q.x-31.)*(q.x-31.));
      float crease=exp(-.21*fold*fold-.0021*(q.y-6.)*(q.y-6.));
      diffuseColor.rgb*=1.-front*(.19*crinkle+.22*crease);
      float edge=-19.+.012*q.x*q.x;
      float beard=front*(1.-smoothstep(edge-6.,edge+6.,q.y))*(1.-smoothstep(38.,45.,q.x))
        *smoothstep(-54.,-38.,q.y);
      float moustache=1.-smoothstep(3.,6.5,abs(q.y-14.+q.x*q.x*.018));
      beard=max(beard,moustache*front*smoothstep(0.,5.,q.x)*(1.-smoothstep(20.,25.,q.x)));
      float bristle=sin(4.1*q.x+.43*q.y+1.7*sin(q.x*2.17+.62*q.y));
      bristle*=1.-smoothstep(.25,1.,fwidth(q.x));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.18,.165,.158)+.043*bristle,.74*beard);
    `)
  }
}

// All four faces use relative MakeHuman shapes, in metres before actor scaling.
// Keep the jaw hinge, but give the fleshy part of the lip some forward travel.
// On the imported A shape it otherwise recedes almost as far as it drops.
export function fitMouth(face,scholar){
  const geo=face.geometry,p=geo.attributes.position
  const {position,normal}=geo.morphAttributes
  const jaw=position[face.morphTargetDictionary.Fcl_MTH_A]
  const joy=position[face.morphTargetDictionary.Fcl_MTH_Joy]
  const delta=new Float32BufferAttribute(new Float32Array(p.count*3),3)
  const center=scholar?1.331:1.455
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),h=p.getY(i)-center,z=p.getZ(i)
    if(Math.abs(h)>.033||Math.abs(x)>.045||z<.103)continue
    const outer=smooth(.103,.127,z)*(1-smooth(.02,.044,Math.abs(x)))
    const lip=outer*bell(h/.013)
    const lower=smooth(.002,.029,-jaw.getY(i))
    jaw.setZ(i,jaw.getZ(i)+.011*lower*lip)
    // Allow the corners to rise in a smile without driving the lower lip
    // through the upper one when the audio returns to silence.
    joy.setY(i,joy.getY(i)-.00165*lower*lip)
    joy.setZ(i,joy.getZ(i)+.002*(1-lower)*lip)
    delta.setXYZ(i,-.235*x*outer*bell(h/.018),-.12*h*lip,.0046*lip)
  }
  const index=position.length
  const target=new BufferGeometry().setIndex(geo.index)
  const rounded=p.clone()
  for(let i=0;i<p.count;i++)rounded.setXYZ(i,p.getX(i)+delta.getX(i),p.getY(i)+delta.getY(i),p.getZ(i)+delta.getZ(i))
  target.setAttribute('position',rounded)
  target.computeVertexNormals()
  const n=target.attributes.normal,base=geo.attributes.normal
  for(let i=0;i<n.count;i++){
    if(delta.getZ(i)===0)n.setXYZ(i,0,0,0)
    else n.setXYZ(i,n.getX(i)-base.getX(i),n.getY(i)-base.getY(i),n.getZ(i)-base.getZ(i))
  }
  position.push(delta)
  normal.push(n)
  face.morphTargetDictionary.LipRound=index
  face.morphTargetInfluences.push(0)
}

// A brightness estimate from the supplied 24 kHz mono PCM, not a phoneme
// recognizer. Smooth across neighbouring work frames so a seek and sequential
// playback give the same result. Quiet pauses have no articulation.
const profiles=new WeakMap()
function brightness(cue,fps,frame){
  if(!cue.pcm||frame<cue.frame||frame>=cue.frame+cue.frames)return null
  let profile=profiles.get(cue)
  if(!profile||profile.fps!==fps||profile.pcm!==cue.pcm){
    const bytes=atob(cue.pcm),window=24000/fps
    const values=new Float32Array(Math.ceil(bytes.length/(2*window)))
    let prev=0
    for(let f=0;f<values.length;f++){
      let energy=0,diff=0
      const end=Math.min(bytes.length,2*Math.round((f+1)*window))
      for(let i=2*Math.round(f*window);i<end;i+=2){
        const sample=(bytes.charCodeAt(i)|bytes.charCodeAt(i+1)<<8)<<16>>16
        energy+=sample*sample
        diff+=(sample-prev)**2
        prev=sample
      }
      values[f]=energy>window*80**2?Math.min(.8,Math.sqrt(diff/energy)):.26
    }
    profile={fps,pcm:cue.pcm,values}
    profiles.set(cue,profile)
  }
  const f=frame-cue.frame
  return [.18,.42,.30,.1].reduce((v,w,j)=>v+w*(profile.values[f-1+j]??.26),0)
}

export function faceWeights(p,cue,frame,fps,speaker,look){
  const senior=look==='harborMan',warm=look==='harborWoman'
  const bright=speaker&&p.jaw>0?brightness(cue,fps,frame):null
  const narrow=bright===null?0:smooth(.31,.64,bright)
  const round=bright===null?0:(1-smooth(.11,.29,bright))*.76-.45*smooth(.26,.56,bright)
  const smile=Math.min(.81,p.smile*(warm?1.16:senior?.85:1))
  const lid=(senior?.15:warm?.066:.015)+smile*.085
  return {
    Fcl_MTH_A:p.jaw*(senior?.29:warm?.35:.325)*(1-.52*narrow),
    LipRound:round*smooth(0,.49,p.jaw)*(1-.5*smile),
    Fcl_MTH_Joy:smile,
    Fcl_EYE_Close:lid+(1-lid)*Math.min(1,p.blink),
    Fcl_BRW_Surprised:p.brow*(senior?.79:1)
  }
}
