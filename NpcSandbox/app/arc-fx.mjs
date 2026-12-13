import * as T from 'three'

const {sin,cos,min,max,exp,PI}=Math,tau=PI*2
const smooth=x=>(x=min(1,max(0,x)),x*x*(3-2*x))
const V=()=>new T.Vector3()
const Y=V().set(0,1,0),Z=V().set(0,0,1)

// A double-sided disc engraved with two counterrotating layers. Use distance
// from the nearest stroke and pixel derivatives so the marks survive a cut
// from a palm close-up to the entire stage. All discs share geometry.
function seal(group,plane){
  const uniforms={phase:{value:0},amount:{value:0},hue:{value:new T.Color()}}
  const material=new T.ShaderMaterial({
    uniforms,transparent:true,side:T.DoubleSide,forceSinglePass:true,
    depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`
      varying vec2 p;
      void main(){
        p=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 p;
      uniform float amount,phase;
      uniform vec3 hue;
      vec2 sector(float a,float n){
        float w=6.2831853/n;
        float b=mod(a+w*.5,w)-w*.5;
        return vec2(cos(b),abs(sin(b)));
      }
      float line(float d,float width,float aa){
        float x=abs(d);
        return (1.-smoothstep(max(0.,width-aa),width+aa,x))*min(1.,1.7*width/aa);
      }
      void main(){
        float r=length(p);
        float aa=clamp(.65*length(fwidth(p)),.001,.08);
        if(r>1.||r<.12)discard;
        float a=atan(p.y,p.x);
        vec2 f=sector(a+phase,8.)*r;
        vec2 g=sector(a-.55*phase,8.)*r;
        vec2 h=sector(a-.55*phase,64.)*r;
        float ticks=line(h.y,.004,aa)*smoothstep(.836,.854,r)
                    *(1.-smoothstep(.89,.91,r));
        float rim=line(r-.935,.008,aa)+line(r-.832,.004,aa)
                 +line(r-.662,.006,aa)+line(r-.62,.0027,aa);
        float petals=line(length(f-vec2(.355,-.31))-.379,.008,aa);
        float star=line(abs(f.x-.387)*.36+f.y-.082,.005,aa);
        float inset=line(abs(g.x-.748)*.68+g.y-.094,.006,aa);
        float seed=1.-smoothstep(.023,.038,abs(g.x-.748)*.72+g.y);
        float rays=line(g.y,.006,aa)*smoothstep(.76,.95,r);
        float gold=.97*rim+.63*ticks+petals+.88*inset+1.8*seed+1.3*rays;
        float aura=.075*exp(-32.*abs(r-.66))+.084*exp(-21.*abs(r-.91));
        vec3 ink=vec3(1.75,.78,.18)*gold+hue*(aura+.92*star+.15*petals);
        gl_FragColor=vec4(ink,amount*(1.-smoothstep(.954,1.,r)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  })
  const mesh=new T.Mesh(plane,material)
  mesh.name='ArcSeal'
  group.add(mesh)
  return {
    hide(){mesh.visible=false},
    draw(at,normal,radius,angle,level,color){
      if(level<.004)return
      mesh.visible=true
      mesh.position.copy(at)
      mesh.quaternion.setFromUnitVectors(Z,normal)
      mesh.scale.setScalar(radius)
      uniforms.amount.value=level
      uniforms.phase.value=angle
      uniforms.hue.value.copy(color)
    }
  }
}

// Metres, Y up. The same functions sample a host report, a director's cue
// or a single out-of-order review frame. No particles survive a cut.
export function arcFX(group,{silk,dust,base,pearl,gold,noise,dir,side,up,head}){
  const plane=new T.PlaneGeometry(2,2)
  const floor=seal(group,plane),palm=seal(group,plane),ward=seal(group,plane)
  const corona=seal(group,plane),echo=seal(group,plane)
  const hub=V(),normal=V(),across=V()
  const p=V(),n=V(),q=V()
  const offset=(o,x,y,z)=>p.copy(o).addScaledVector(dir,x).addScaledVector(up,y).addScaledVector(side,z)
  const ice=new T.InstancedMesh(new T.OctahedronGeometry(1),new T.MeshStandardMaterial({
    roughness:.23,metalness:.34,flatShading:true,emissiveIntensity:.16,
    transparent:true,opacity:.74,depthWrite:false
  }),80)
  ice.name='ArcCrystals'
  ice.frustumCulled=false
  ice.instanceMatrix.setUsage(T.DynamicDrawUsage)
  group.add(ice)
  const shard=new T.Object3D()
  let bolt,amber,frost

  function crystal(position,direction,height,width){
    if(height<.006)return
    shard.position.copy(position)
    shard.quaternion.setFromUnitVectors(Y,direction.normalize())
    shard.rotateY(ice.count*2.4)
    shard.scale.set(width,height,width*.81)
    shard.updateMatrix()
    ice.setMatrixAt(ice.count++,shard.matrix)
  }

  function reset(){
    floor.hide();palm.hide();ward.hide();corona.hide();echo.hide()
    ice.visible=false
    ice.count=0
  }
  function flush(){
    if(!ice.count)return
    ice.visible=true
    ice.material.color.copy(base)
    ice.material.emissive.copy(base)
    ice.instanceMatrix.needsUpdate=true
  }
  function prepare({skill,color}){
    bolt=skill==='violet-bolt'
    amber=skill==='amber-arc'
    frost=skill==='starfall'
    const tint=bolt?0xab5aff:amber?0xff6715:0x13caff
    base.set(color??tint)
  }

  // Gather around the live palm. On release the two impressions of the seal
  // separate. One stays at the launch mark, the other dies away on the floor.
  function charge({hand,origin,from,air=0,time,elapsed,release,kind},strength){
    const age=kind==='cast'?elapsed-release:-1
    const u=kind==='cast'?smooth(elapsed/max(.05,release)):smooth(elapsed/.71)
    const level=smooth(elapsed/.19)*strength*(.31+.69*u)*(1-smooth(age/.37))
    if(level<.003)return
    const o=age<0?hand:origin,t=time??elapsed
    const burst=smooth(age/.19)
    const size=.096+.126*u+.43*burst
    n.copy(dir).addScaledVector(side,.45).addScaledVector(up,.26).normalize()
    offset(o,.153+.088*burst,.028,0)
    palm.draw(p,n,size,t*.77+burst*.34,level,base)
    // A full-size seal opens behind the shoulders. The fan contracts
    // through the release plane and leaves the centre open for the face.
    if(frost&&from){
      const open=smooth((u-.12)/.68),fold=smooth((age+.024)/.31)
      const light=level*open*(1-fold)
      normal.copy(dir).setY(0).normalize().addScaledVector(side,.82).normalize()
      across.crossVectors(Y,normal).normalize()
      hub.copy(from).addScaledVector(normal,-.53)
      hub.y=1.38+air+.16*open
      const radius=(.42+1.02*open)*(1-.6*fold)
      corona.draw(hub,normal,radius,t*.67,.82*light,base)
      for(let i=0;i<11;i++){
        const a=(i-5)*.364+.075*sin(t*2.6),x=sin(a),y=cos(a)
        q.copy(across).multiplyScalar(x).addScaledVector(Y,y)
        p.copy(hub).addScaledVector(q,radius*(.84+.28*open))
        q.addScaledVector(normal,.43+fold*2.5)
        const size=(i%2?.21:.42)*light
        crystal(p,q,size,.16*size)
        dust.add(p,.35,base,.59*light)
      }
    }
    if(frost&&age<.08){
      const draw=level*(1-smooth((age+.035)/.115))
      const r=(.31+.35*u)*(1-.82*smooth((age+.18)/.25))
      // Keep the lower edge of the orbit open. The casting hand sweeps
      // above the brow and a full wheel would cross the actor's eyes.
      for(let i=0;i<9;i++){
        const a=i*PI/8+.13*sin(t*3+i*.91)
        const front=.26+.16*sin(2*a+t*3.1)
        offset(o,front,.12+r*sin(a),r*cos(a))
        q.copy(dir).addScaledVector(up,-.54*sin(a)).addScaledVector(side,-.54*cos(a))
        crystal(p,q,.144*draw,.033*draw)
        dust.add(p,.21,base,.44*draw)
        silk.start()
        for(let j=0;j<=14;j++){
          const u=j/14,b=a+.39*u*sin(t*1.8)
          offset(o,front-.53*u,.12+r*sin(b)+.23*u,r*cos(b))
          silk.point(p,.021*(1-u),i%2?pearl:base,draw*(1-u))
        }
      }
    }
    const grounded=level*(1-smooth(air/.49))*(1-smooth(age/.25))
    for(let i=0;i<49;i++){
      const f=(noise(i+213)+t*(.71+.64*noise(i+252)))%1
      const a=i*2.4+t*2+2*f,r=(1-f)*(.39+.49*noise(i+634))
      offset(o,-r*noise(i+424),r*(sin(a)-.2),r*cos(a))
      dust.add(p,.021+.05*noise(i+63),i%3?base:gold,level*sin(PI*f),i%7?0:2)
    }
    if(!from||grounded<.005)return
    p.copy(from);p.y+=.019
    floor.draw(p,Y,.64+.46*u+.59*burst,-.4*t,.85*grounded,base)
    // A staggered current pulls the floor's light up into the hand.
    for(let i=0;i<6;i++){
      const phase=i*2.4+t*2.1,lead=(noise(i+41)+t*.85)%1
      silk.start()
      for(let j=0;j<=32;j++){
        const v=j/32,a=phase+v*3.3
        const r=(.58+.38*noise(i+278))*(1-v)**1.3
        p.lerpVectors(from,o,v).addScaledVector(side,r*cos(a)).addScaledVector(dir,r*sin(a))
        p.y=from.y+.024+(o.y-from.y-.024)*v**1.32
        const light=exp(-86*(v-lead)**2)
        silk.point(p,(.006+.014*light)*sin(PI*v),i%3?base:gold,grounded*(.29+.94*light))
      }
    }
  }

  // Violet breaks into branching forks. Amber has a sharp swept crescent,
  // while the tide's paired crests curl back around a hollow central stream.
  function flight(origin,to,t,u,after,contact,level){
    const d=max(.01,origin.distanceTo(to)),age=max(0,after)
    const lead=contact?min(1,u):min(u,1+age*14/d)
    const tail=min(lead,4.8/d)*(1-smooth(age/(contact?.24:.39)))
    const spread=smooth(d*lead/.54)*(1-smooth(age/.22))
    const arch=min(.28,d*(bolt?.017:amber?.045:.09))
    const path=x=>p.lerpVectors(origin,to,x).addScaledVector(up,arch*sin(PI*min(x,1)))
    head.copy(path(lead))
    const tint=amber?gold:base
    if(frost){
      // Five paths diverge above the stage, then meet at the original
      // contact point. Each wake samples the same path backwards.
      for(let i=0;i<5;i++){
        const phase=tau*i/5+noise(53+i)*.31
        silk.start()
        for(let j=0;j<=32;j++){
          const v=j/32,x=lead-tail*v*.9,a=phase+1.52*x
          const r=sin(PI*min(x,1))*min(1.22,.27*d)
          path(x).addScaledVector(up,r*(.47+.92*sin(a))).addScaledVector(side,r*cos(a))
          if(j===0&&lead<1){
            const size=level*min(1,4*r)
            q.subVectors(to,p)
            crystal(p,q,.19*size,.046*size)
            dust.add(p,.35,base,.93*size,1.33)
          }
          silk.point(p,(i%2?.049:.028)*(1-v),i%2?pearl:base,level*(1-v))
        }
      }
    }
    for(let i=0;i<12;i++){
      const family=Math.floor(i/3),strand=i%3
      const a=family*PI*.5+strand*.083+t*3.76
      const sheet=i===1||strand===0&&i>0
      const width=i===0?.049:i===1?.43:strand===0?.19:strand===1?.022:.009
      const color=i===0?pearl:i===1?base:strand===2?gold:strand===1?pearl:base
      const reach=.71+.29*noise(family+93)
      silk.start()
      for(let j=0;j<=44;j++){
        const v=j/44,x=lead-v*tail*reach
        path(x)
        if(bolt){
          // Sample fixed world-space knots, so seeking or slowing down never
          // changes the locations of corners in the lightning.
          const bend=(k,seed)=>{
            const knot=k*d*4.8,h=Math.floor(knot)
            return (noise(h+seed)-.5)*(1-knot+h)+(noise(h+seed+1)-.5)*(knot-h)
          }
          const r=spread*sin(PI*v)**.6*(i<3?.19:.29+family*.11)
          p.addScaledVector(up,r*bend(x,83+47*family)).addScaledVector(side,r*bend(x,432+64*family))
        }else if(i>1){
          const angle=a+7.6*x+.46*sin(x*8+family)
          const h=spread*(amber?.29:.245)*(1+.12*strand+.19*sin(family*3+23*x+t*7))*sin(PI*v)**.65
          p.addScaledVector(up,h*sin(angle)).addScaledVector(side,h*cos(angle))
        }
        const flicker=.84+.16*sin(18*x-17*t+strand)
        const tip=(1-v)**.66
        const flow=sheet?x*d*1.42-t*4.26+7.3*family:undefined
        const nose=sheet?.13+.87*smooth(v/.16):1
        silk.point(p,width*flicker*tip*nose,color,level*tip*(i===0?1.48:i===1?.85:.88),flow)
      }
    }
    if(!bolt&&spread>.001){
      for(let i=0;i<6;i++){
        const angle=(amber?.43:1.03)+.31*sin(t*4)+.035*i
        const r=spread*(amber?.83:.47)*(1-.073*i)
        silk.start()
        for(let j=0;j<=48;j++){
          const v=j/24-1,a=v*(amber?1.31:2.27)
          const h=r*sin(a)
          offset(head,-min(lead*d,r*(1-cos(a))),h*cos(angle),h*sin(angle))
          const w=sin((1+v)*PI*.5)
          silk.point(p,(i===0?.031:i===1?.24:.019)*w,i===0?pearl:i%3?base:tint,level*w*(i===1?.92:1.14),
            i===1?3*v-t*4:undefined)
        }
      }
    }
    for(let i=0;i<85;i++){
      const s=noise(i+60),x=lead-tail*s,a=i*2.4+3*t
      const r=(.07+.38*noise(i+75))*sin(PI*s)*spread
      path(x).addScaledVector(up,r*sin(a)).addScaledVector(side,r*cos(a))
      dust.add(p,.014+.06*noise(i+7),i%7?tint:pearl,level*(1-.7*s))
    }
    dust.add(head,.95,base,.68*level)
    dust.add(head,.31,pearl,level,2.2,.21)
    dust.add(head,1.43,tint,.5*level,1.9,.048)
  }

  function shield(to,after,strength){
    const fade=strength*smooth((after+.26)/.18)*(1-smooth(after/.43))
    const flash=after<0?0:exp(-after*7)
    const r=.36+.24*smooth((after+.26)/.27)+.19*smooth(after/.21)
    n.copy(dir).addScaledVector(side,-.35).addScaledVector(up,-.15).normalize()
    ward.draw(to,n,r,.65*after,fade*(.79+1.6*flash),base)
    dust.add(to,1.12,gold,.33*fade)
  }

  function burst(o,t,level,block){
    if(t>.46)return
    const wave=(1-smooth(t/.46))*level
    const r=(1-exp(-6.8*(t+.026)))*(block?1.06:1.51)
    const hue=block?gold:base
    dust.add(o,1.68,hue,1.14*level*exp(-t*12))
    // Uneven, torn lobes leave a clear centre as the reaction takes over.
    for(let i=0;i<15;i++){
      const angle=i*2.4,start=.61+noise(57+i)*.37
      const length=.41+.45*noise(i+36)
      silk.start()
      for(let j=0;j<=20;j++){
        const v=j/20,a=angle+length*v+t*(i%2?1:-1)
        const d=(.038+r)*(start+.13*v+.013*sin(22*a))
        const h=sin(PI*v)
        offset(o,-d*(block?.15+.46*v:.07+.14*v),d*sin(a),d*cos(a))
        silk.point(p,(i%3?.021:.083)*h,i%4?hue:pearl,wave*(.4+.5*h))
      }
    }
    for(let i=0;i<21;i++){
      const a=2.4*i,v=4+6*noise(i+28)
      const end=(1-exp(-(t+.028)*5.2))*v/5.2
      q.copy(dir).multiplyScalar(block?-.8:.19-.5*noise(i))
        .addScaledVector(side,cos(a)).addScaledVector(up,sin(a)-.22)
      silk.start()
      for(let j=0;j<5;j++){
        const f=j/4,d=end*(.23+.77*f)
        p.copy(o).addScaledVector(q,d)
        p.y=max(.016,p.y-2.5*t*t)
        const sheet=i%4===1
        silk.point(p,(sheet?.23:.012+.054*noise(i+147))*sin(PI*f),i%3?hue:pearl,wave*(.1+1.03*f),
          sheet?2*d-9*t+3*i:undefined)
      }
    }
  }

  // The floor splits only beneath a confirmed impact. Each fork lights as
  // the wave reaches its radius, then cools from the inside out.
  function fracture(o,t,radius,level){
    if(t<0||t>.69)return
    for(let i=0;i<12;i++){
      const a=2.4*i,size=.57+noise(i+427)*1.1
      const x=cos(a),z=sin(a)
      silk.start()
      for(let j=0;j<=12;j++){
        const u=j/12,d=.06+u*size
        if(d>radius)break
        const bend=(noise(19*i+j)-.5)*.16+.18*sin(4*u)*u
        p.set(o.x+d*x-bend*z,.013,o.z+d*z+bend*x)
        const heat=.18+.14*d/size
        const light=level*(1-smooth((t-heat)/.38))*(1-u)
        silk.point(p,(.016+.022*noise(53*i+j))*(1-u),i%3?base:gold,light*1.72)
      }
    }
  }

  // A crown of ice follows the ground wave, outside the landing mark. Each
  // spike grows from the floor and contracts back into it before the cut.
  function freeze(o,t,level){
    if(!frost||t<0||t>1.05)return
    const open=smooth(t/.29),fade=1-smooth((t-.29)/.75)
    hub.copy(o).setY(.027)
    echo.draw(hub,Y,.44+open*1.53,t*1.33,level*1.16*fade,base)
    // Follow-through radiates from the contact mark. There is no ground
    // response on a missed projectile or a protected target.
    for(let i=0;i<17;i++){
      const a=i*2.4,r=.34+noise(i+361)*1.42
      const u=smooth((t-r*.046)/.49)
      const v=sin(u*PI)*fade
      if(v<.01)continue
      q.set(cos(a)*.26,1,sin(a)*.26).normalize()
      p.set(o.x+r*cos(a),.07+u*(.9+1.73*noise(i+171)),o.z+r*sin(a))
      crystal(p,q,.27*v,.05*v)
      dust.add(p,.23,base,.61*v)
    }
    for(let i=0;i<21;i++){
      const a=2.4*i,r=.84+.97*noise(i+209)
      const age=t-.089*r
      const amount=level*smooth(age/.115)*(1-smooth((age-.22)/.57))
      const h=(.113+.51*noise(i+151))*amount
      if(h<.006)continue
      const x=cos(a),z=sin(a)
      n.set(x*.74,1,z*.74).normalize()
      p.set(o.x+r*x,0,o.z+r*z).addScaledVector(n,h*.82)
      crystal(p,n,h,h*.24)
      p.addScaledVector(n,h)
      dust.add(p,.27,base,.56*amount)
      p.y+=age*(.5+noise(i+45))
      dust.add(p,.047,pearl,amount,2)
    }
  }

  // Footfall dust belongs to the character's actual end mark. Its clock
  // advances independently of the spell, including a leap that missed.
  function landing(mark,level,silt,index){
    const {at,step}=mark
    const t=step?.landingAge
    if(!at||!step?.peak||!(t>=0&&t<.43))return
    const lift=min(1,.41+.92*step.peak)
    const fade=level*lift*(1-smooth((t-.064)/.35))
    for(let i=0;i<24;i++){
      const a=2.4*i+index*1.17,v=noise(i+126+index*93)
      const r=.11+(1.1+1.5*v)*t
      p.set(at.x+r*cos(a),at.y+.044+t*v*.24,at.z+r*sin(a))
      dust.add(p,.22+.33*v+t*.49,silt,.47*fade,-1-i-t*1.54,.092+.14*v+t*.32)
      if(i%4===0){
        silk.start()
        for(let j=0;j<=10;j++){
          const u=j*.1,b=a+u*1.17
          p.set(at.x+r*cos(b),at.y+.019+.04*t,at.z+r*sin(b))
          silk.point(p,.031*sin(PI*u),silt,fade*.49)
        }
      }
    }
  }

  return {reset,flush,prepare,charge,flight,shield,burst,fracture,freeze,landing}
}
