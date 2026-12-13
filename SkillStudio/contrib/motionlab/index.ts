import * as T from 'three'
import type {Actor,Pose,Anchor} from '../../motion/index'

export const performers = {
  vellum: {name:'青绢', thigh:.411, shin:.394, torso:.44, shoulder:.165, hair:0x302840, coat:0x248a83, lining:0xc9edc7, skin:0xdc9978, braid:6},
  ochre: {name:'赭羽', thigh:.45, shin:.431, torso:.48, shoulder:.20, hair:0x512b27, coat:0xa54c38, lining:0xffc67d, skin:0xac7259, braid:2}
}
export type PerformerId = keyof typeof performers
const ease=(x:number)=>T.MathUtils.smoothstep(x,0,1)
const pulse=(f:number,a:number,b:number,c:number)=>ease((f-a)/(b-a))*(1-ease((f-b)/(c-b)))
export const source={fps:30,first:0,last:48,release:22}

export async function loadPerformer(id:PerformerId='vellum'):Promise<Actor>{
  const s=performers[id]
  if(!s)throw Error('未知演员 '+id)
  const root=new T.Group()
  function bone(parent:T.Object3D,name:string,x=0,y=0,z=0){
    const b=new T.Bone();b.name=name;b.position.set(x,y,z);parent.add(b);return b
  }
  // Each ring specifies height, width, depth and optional forward offset in metres.
  function painted(parent:T.Object3D,color:number,rings:number[][],segments=16){
    const positions:number[]=[],colors:number[]=[],indices:number[]=[]
    const base=new T.Color(color)
    rings.forEach(([y,w,d,z=0],j)=>{
      for(let i=0;i<segments;i++){
        const a=i*2*Math.PI/segments
        positions.push(w*Math.sin(a),y,z+d*Math.cos(a))
        const shade=.82+.13*Math.cos(a-.6)+.052*Math.sin(3*a+j*.81)
        colors.push(base.r*shade,base.g*shade,base.b*shade)
        if(j){const k=j*segments+i,n=j*segments+(i+1)%segments
          indices.push(k-segments,n-segments,k,n-segments,n,k)}
      }
    })
    const g=new T.BufferGeometry();g.setIndex(indices)
    g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.computeVertexNormals()
    const mesh=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.96}))
    parent.add(mesh);return mesh
  }
  const hip=bone(root,'pelvis'),chest=bone(hip,'chest'),head=bone(chest,'head',0,s.torso)
  painted(hip,s.coat,[[-.19,.199,.138],[-.155,.19,.132],[-.04,.165,.115],[.09,.117,.09]])
  painted(hip,s.lining,[[-.19,.201,.14],[-.174,.197,.137]])
  painted(chest,s.coat,[[.035,.123,.1],[.13,.122,.092],[.28,s.shoulder,.123],[.36,s.shoulder,.092],[.41,.067,.066]])
  painted(chest,0xb7894c,[[.075,.126,.1],[.104,.126,.1]])
  painted(head,s.skin,[[-.05,.052,.05],[.028,.053,.056],[.045,.059,.073,.019],[.095,.087,.083,.009],[.169,.09,.084],[.215,.062,.068],[.23,0,0]])
  painted(head,s.hair,[[.15,.094,.089],[.195,.095,.088],[.232,.071,.068],[.25,.019,.026],[.252,0,0]])
  for(const side of [-1,1]){
    const eye=bone(head,'eye'+side,side*.039,.137,.081)
    painted(eye,s.hair,[[-.005,.015,.004],[0,.021,.006],[.006,.014,.004]])
    const lock=bone(head,'lock'+side,side*.076,.144,.018)
    painted(lock,s.hair,[[-.098,.005,.011],[-.05,.021,.028],[.045,.027,.058]])
  }
  const nose=bone(head,'nose',0,.11,.089)
  painted(nose,s.skin,[[-.012,.012,.012],[0,.014,.017],[.026,.006,.005]],10)
  painted(head,0xab655e,[[.075,.013,.003,.098],[.079,.024,.006,.097],[.082,.013,.004,.097]],10)
  for(const sign of [-1,1]){
    const ear=bone(head,'ear'+sign,sign*.087,.117,-.002)
    painted(ear,s.skin,[[-.022,.008,.012],[.003,.014,.019],[.023,.008,.012]])
    painted(ear,s.lining,[[-.046,0,0],[-.032,.009,.009],[-.018,.003,.003]],6)
    const fringe=bone(head,'fringe'+sign,sign*.045,.165,.071)
    fringe.rotation.z=-.32
    painted(fringe,s.hair,[[-.036,0,0],[-.01,.027,.02],[.034,.046,.017],[.055,.01,.012]])
    const lapel=bone(chest,'lapel'+sign,sign*.057,.31,.105)
    lapel.rotation.z=-sign*.53
    painted(lapel,s.lining,[[-.079,.013,.01],[.04,.018,.011],[.083,.013,.009]])
    const panel=bone(hip,'embroidered-panel'+sign,sign*.089,-.012,.103)
    panel.rotation.z=sign*.14
    painted(panel,s.lining,[[-.209,0,0],[-.17,.04,.006,.023],[.038,.03,.006]])
    painted(panel,s.coat,[[-.17,0,0,.031],[-.112,.017,.004,.025],[-.06,0,0,.019]],8)
  }
  const plait=bone(head,'braid',0,.16,-.084)
  for(let i=0;i<s.braid;i++)painted(plait,i%2?s.hair:0x514052,[[-.051*i-.061,.015,.014],[-.051*i-.029,.033,.031],[-.051*i,.021,.021]])
  const limbs=([-1,1] as const).map(sign=>{
    const side=sign===1?'left':'right'
    const thigh=bone(hip,'thigh-'+side,sign*.091)
    const knee=bone(thigh,'knee-'+side,0,-s.thigh)
    const ankle=bone(knee,'ankle-'+side,0,-s.shin)
    const shoe=painted(ankle,0x393344,[[-.064,.057,.111,.039],[-.045,.06,.117,.038],[.006,.056,.105,.031],[.078,.04,.049]])
    shoe.name='shoe-'+side
    painted(thigh,0x414057,[[-s.thigh,.059,.063],[-.16,.086,.092],[0,.081,.085]])
    painted(knee,s.coat,[[-s.shin,.042,.052],[-.14,.063,.071],[0,.056,.058]])
    const arm=bone(chest,'arm-'+side,sign*s.shoulder,.326)
    const elbow=bone(arm,'elbow-'+side,0,-.268)
    const wrist=bone(elbow,'wrist-'+side,0,-.239)
    painted(arm,s.coat,[[-.268,.06,.063],[-.21,.055,.053],[-.035,.069,.071],[.026,.035,.04]])
    painted(elbow,s.skin,[[-.239,.029,.032],[-.104,.045,.048],[0,.047,.05]])
    painted(elbow,s.lining,[[-.222,.035,.037],[-.184,.038,.041]])
    painted(wrist,s.skin,[[-.099,.017,.017],[-.067,.035,.025],[-.028,.034,.025],[0,.028,.03]])
    for(let n=0;n<4;n++){
      const finger=bone(wrist,side+'-finger-'+n,(n-1.5)*.015,-.081,.002)
      painted(finger,s.skin,[[-.034+Math.abs(n-1)*.004,.004,.006],[-.019,.007,.008],[0,.008,.009]],8)
    }
    const thumb=bone(wrist,side+'-thumb',-sign*.027,-.049,.005)
    thumb.rotation.z=-sign*.38
    painted(thumb,s.skin,[[-.032,.006,.007],[0,.013,.014]],8)
    const palm=bone(wrist,side,0,-.055,.022)
    return {sign,thigh,knee,ankle,arm,elbow,wrist,palm}
  })
  function sample(p:Pose){
    const duration=Math.max(.002,p.duration),release=T.MathUtils.clamp(p.release,.001,duration-.001)
    const time=T.MathUtils.clamp(p.time,0,duration)
    const f=time<release?22*time/release:22+26*(time-release)/(duration-release)
    const active=!['idle','frozen','hit'].includes(p.action)
    const prep=active?pulse(f,0,11,22):0, stroke=active?pulse(f,10,22,44):0
    const follow=active?pulse(f,20,30,48):0
    const jump=p.action==='leap',dash=p.action==='move',sweep=p.action==='sweep'
    const air=jump?.32*pulse(f,14,22,32):0
    const landing=jump?.11*pulse(f,29,35,48):0
    const side=p.hand==='left'?1:-1
    const hipZ=.045*stroke-.043*prep+.023*follow
    hip.position.set(side*(.038*prep-.048*stroke),s.thigh+s.shin+.044-.075*prep-landing+air-(dash?.095*pulse(f,3,16,42):0),hipZ)
    chest.rotation.set(-.13*prep+.15*stroke+.08*follow,side*(sweep?.83:.32)*(stroke-.71*prep),-.09*side*stroke)
    head.rotation.set(-chest.rotation.x*.6,-chest.rotation.y*.55,0)
    plait.rotation.x=.11*prep-.21*follow
    for(const l of limbs){
      const lead=l.sign===side, use=p.hand==='center'||lead
      const leading=l.sign===1
      const step=dash?(leading?pulse(f,3,11,20):pulse(f,21,29,39)):active&&lead?pulse(f,1,9,18)+pulse(f,34,41,48):0
      const footZ=(lead?.072:-.085)+(lead?.10*ease(f/18)*(1-ease((f-34)/14)):0)*(active?1:0)
      const travelled=p.distance??.38*ease((f-8)/22)
      const placement=.38*(leading?ease((f-3)/17):ease((f-21)/18))
      const dx=-hip.position.x+(dash?placement-travelled:0), dz=(dash?(lead?.072:-.085):footZ)-hipZ
      const down=hip.position.y-(.064+air+.061*step+(jump?.07*stroke:0))
      const len=Math.min(Math.hypot(dx,down,dz),s.thigh+s.shin-.00001)
      const cos=(a:number)=>Math.acos(T.MathUtils.clamp(a,-1,1))
      l.thigh.rotation.order='ZXY'
      l.thigh.rotation.z=Math.atan2(dx,down)
      l.thigh.rotation.x=-Math.atan2(dz,Math.hypot(dx,down))-cos((s.thigh**2+len**2-s.shin**2)/(2*s.thigh*len))
      l.knee.rotation.x=Math.PI-cos((s.thigh**2+s.shin**2-len**2)/(2*s.thigh*s.shin))
      l.ankle.quaternion.copy(l.thigh.quaternion).multiply(l.knee.quaternion).invert()
      const reach=use?stroke*T.MathUtils.clamp(p.power,.5,1.5):stroke*.48
      l.arm.rotation.order='YXZ'
      l.arm.rotation.set(-.09+.40*prep-(p.action==='gather'?.86:1.42)*reach,l.sign*(sweep?.96:.22)*(prep-stroke),l.sign*(.15+.29*prep+.16*follow))
      l.elbow.rotation.x=-.22-(p.action==='gather'?1.10:.49)*reach-.54*prep
      l.wrist.rotation.set(-.07*reach,l.sign*.14*follow,l.sign*.12*prep)
    }
    root.updateWorldMatrix(true,true)
  }
  const world=(o:T.Object3D)=>o.getWorldPosition(new T.Vector3())
  function point(a:Anchor):T.Vector3{
    if(a==='center')return point('left').lerp(point('right'),.5)
    if(a==='chest')return chest.localToWorld(new T.Vector3(0,.28,.09))
    if(a==='feet')return world(limbs[0].ankle).lerp(world(limbs[1].ankle),.5).add(root.localToWorld(new T.Vector3(0,-.064,0)).sub(world(root)))
    return world(limbs[a==='right'?0:1].palm)
  }
  sample({action:'idle',time:0,release:.7,duration:1.6,power:1,hand:'right'})
  return {root,sample,point,dispose(){root.removeFromParent();root.traverse(o=>{if(o instanceof T.Mesh){o.geometry.dispose();o.material.dispose()}})}}
}
