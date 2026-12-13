import * as T from 'three'
import { bounds, clamp, ease, rng } from '../sdk/geometry.js'
import { foundation } from '../sdk/structure.js'
import type { Compiled } from '../sdk/compiler.js'
import type { XZ } from '../sdk/model.js'

// Shaded leaf, sunlit leaf and the much smaller seed heads, in sRGB.
const seasons = {
  spring: ['#469541', '#b6dc4a', '#f0ef9e'],
  summer: ['#398143', '#a7c537', '#ead477'],
  autumn: ['#bf7016', '#f4c435', '#ffea98'],
  winter: ['#8b763e', '#c8b97c', '#f3e4bc'],
}

/** Maximum horizontal room for an entire tuft, including wind. The broad phase
 * uses world metres. Foundation and stair measurements use the same local
 * slab dimensions as the building mesh, including non-uniform scale. */
function plantingSpace(site:Compiled) {
  const radius=site.world.terrain.span/2
  const roads=[...site.ground.roads.values()].filter(r=>r.node.visible).map(r=>{
    const {left,right,top,bottom}=bounds(r.curve.points)
    const half=r.width/2, use=r.route.use
    const edge=use==='river'?half*1.12:half+(use==='bridge'?.19:.12)
    return {curve:r.curve,edge,left:left-edge,right:right+edge,top:top-edge,bottom:bottom+edge}
  })
  const buildings=site.objects.flatMap(n=>{
    if(n.body.kind!=='building')return []
    return [{n,...foundation(n,n.body)}]
  })
  return (p:XZ)=>{
    const [x,z]=p
    let room=Math.min(1,radius-Math.max(Math.abs(x),Math.abs(z)))
    for(const r of roads) {
      if(x<r.left-room||x>r.right+room||z<r.top-room||z>r.bottom+room)continue
      room=Math.min(room,r.curve.nearest(p).distance-r.edge)
      if(room<=0)return 0
    }
    for(const {n,gap,reach} of buildings){
      if(Math.max(Math.abs(x-n.position[0]),Math.abs(z-n.position[2]))>reach+room)continue
      room=Math.min(room,gap(p))
      if(room<=0)return 0
    }
    return room
  }
}

// Sample the two actual terrain triangles in a grid cell. Ignore the outer
// horizon, whose spacing grows geometrically outside the editable tile.
function surfaceSampler(site:Compiled,terrain?:T.BufferGeometry){
  if(!terrain)return (x:number,z:number)=>site.ground.height([x,z])
  const positions=terrain.attributes.position, size=Math.sqrt(positions.count)
  const span=site.world.terrain.span
  let first=0
  while(first<size&&positions.getX(first)<-span/2-1e-4)first++
  const cells=size-1-2*first, pixelsPerMetre=cells/span
  return (x:number,z:number)=>{
    const a=clamp((x+span/2)*pixelsPerMetre,0,cells), b=clamp((z+span/2)*pixelsPerMetre,0,cells)
    const i=Math.min(cells-1,Math.floor(a)),j=Math.min(cells-1,Math.floor(b))
    const u=a-i,v=b-j,base=first+i+(first+j)*size
    return positions.getY(base)*(1-Math.max(u,v))+positions.getY(base+size+1)*Math.min(u,v)
      +positions.getY(base+(u>v?1:size))*Math.abs(u-v)
  }
}

const layers=6, rowSize=512
function foliageMaterial(time:T.IUniform<number>,wind:number,roots:T.DataTexture){
  const material=new T.MeshStandardMaterial({name:'草丛',side:T.DoubleSide,vertexColors:true,roughness:.93})
  material.addEventListener('dispose',()=>roots.dispose())
  material.customProgramCacheKey=()=> 'zaojing-meadow'
  material.onBeforeCompile=s=>{
    s.uniforms.atTime=time
    s.uniforms.strength={value:wind}
    s.uniforms.roots={value:roots}
    // The coarse gust follows the leaf shader. The finer ripple is local to
    // the blades. Sway is measured in metres and falls to zero at each root.
    s.vertexShader='attribute vec4 sway; uniform highp sampler2D roots; uniform float atTime,strength; varying float leafTip;\n'+s.vertexShader
      .replace('#include <begin_vertex>',`
        float layer=float(gl_InstanceID);
        vec2 centre=sway.yz;
        float flex=sway.x;
        vec3 blade=position;
        if(gl_InstanceID>0){
          // Additional fans are generated in the viewport only. Their root
          // spread is bounded by local slope and remaining planting space.
          int part=int(sway.w);
          int slot=(part/3)*${layers-1}+gl_InstanceID-1;
          vec4 anchor=texelFetch(roots,ivec2(slot%${rowSize},slot/${rowSize}),0);
          float phase=floor(anchor.w)*(6.283185/256.);
          float azimuth=layer*2.39996+phase;
          vec2 arm=vec2(cos(azimuth),sin(azimuth));
          float turn=azimuth*.73;
          mat2 spin=mat2(cos(turn),sin(turn),-sin(turn),cos(turn));
          float rise=.22*sin(phase*3.1+layer*4.27)-.02;
          vec2 radius=position.xz-centre;
          blade.xz=centre+spin*radius+arm*fract(anchor.w)*sqrt(layer*.2);
          blade.y+=rise*flex+anchor[part%3];
          blade.xz+=arm*flex*min(.13,flex*.22);
          vColor.rgb*=mix(vec3(.73,.59,.52),vec3(1.13,1.15,1.09),.5+.5*sin(layer*2.4+phase));
        }
        float gust=sin(dot(blade.xz,vec2(.52,.37))+atTime*1.55);
        float ripple=sin(dot(blade.xz,vec2(2.9,-1.6))+atTime*3.7);
        float bend=strength*(.14+.094*gust+.043*ripple);
        vec3 transformed=blade+flex*vec3(bend,-.5*bend*bend,strength*.042*ripple);
        leafTip=smoothstep(.01,.42,flex);`)
      .replace('#include <beginnormal_vertex>',`
        #include <beginnormal_vertex>
        objectNormal=normalize(mix(objectNormal,vec3(0.,1.,0.),.69));`)
    // Thin leaves share an upright canopy normal on both sides. Reuse the
    // shadowed directional light so backlit tips never glow in deep shadow.
    s.fragmentShader='varying float leafTip;\n'+s.fragmentShader
      .replace('#include <normal_fragment_begin>',`
        #include <normal_fragment_begin>
        #ifdef DOUBLE_SIDED
          normal*=faceDirection;
        #endif`)
      .replace('#include <lights_fragment_end>',`
        #include <lights_fragment_end>
        #if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
          float through=pow(max(0.,dot(-geometryViewDir,directLight.direction)),3.);
          reflectedLight.directDiffuse+=directLight.color*diffuseColor.rgb*RECIPROCAL_PI*
            (.08+through*(.38+.58*leafTip));
        #endif`)
  }
  return material
}

/** One indexed mesh. Each fan shares two root vertices between a curved main
 * blade and two low shoots. Occasional seed heads cross at right angles so
 * they remain visible when turning around. The exporter strips only sway. */
export function meadow(site:Compiled,time:T.IUniform<number>,terrain?:T.BufferGeometry){
  const {world,ground}=site, {span,cover}=world.terrain
  const surface=surfaceSampler(site,terrain)
  const [shade,light,seed]=seasons[world.sky.season].map(c=>new T.Color(c))
  const roomAt=plantingSpace(site)
  // Jitter a fixed grid, then thin by a continuous growth field. Changes to
  // cover and local exclusions keep all surviving roots in place. Cap large
  // worlds at 62,500 candidate tufts, independent of camera or subject.
  const side=Math.min(250,Math.ceil(span*2.55)), cell=span/side
  const samples=rng(world.seed+719)
  const tufts=[]
  let ears=0
  for(let i=0;i<side*side;i++){
    const x=(i%side+.05+.9*samples())*cell-span/2
    const z=(Math.floor(i/side)+.05+.9*samples())*cell-span/2
    const chance=samples()
    if(chance>=cover)continue
    const swath=ground.noise(.078*x,.078*z)
    const patch=ground.noise(.36*x,.36*z)
    const growth=ease(-.73,.38,.65*swath+.55*patch)
    if(chance>=cover*(.12+.88*growth))continue
    const p:XZ=[x,z],soil=ground.sample(p)
    if(soil.clear||soil.protected||soil.amount>.6)continue
    const room=roomAt(p)
    if(room<.105)continue
    const y=ground.height(p)
    const slope=ground.slope(p)
    if(y<=(ground.waterAt(p)??-Infinity)+.08||slope>42)continue
    const random=rng(world.seed^Math.imul(i+1,0x9e3779b1))
    const vigour=clamp(.49*growth+.34*random()+.17*ground.noise(.18*z,4-.18*x))
    const h=(.22+.57*vigour)*(world.sky.season==='winter'?.72:1)
    // Allow for roots, blade lean, curvature and maximum wind displacement.
    const envelope=.18+.9*h
    const scale=Math.min(1,room/envelope)
    const spread=Math.min(.31,Math.max(0,room-envelope),.035/(.01+Math.tan(slope*Math.PI/180)))
    const head=random()<.07+.37*growth*growth
    if(head)ears++
    tufts.push({x,z,h:h*scale,scale,head,swath,patch,random,spread})
  }

  const vertices=tufts.length*18+ears*10
  const pos=new Float32Array(vertices*3), colors=new Float32Array(vertices*3), sway=new Float32Array(vertices*4)
  const Index=vertices>65535?Uint32Array:Uint16Array
  const index=new Index((tufts.length*10+ears*6)*3)
  // Each additional layer gets one texel per tuft. RGB are vertical offsets
  // for the two fans and ear, A holds an integer phase and sub-metre spread.
  // Computing these once avoids resampling terrain for every animated tip.
  const rows=Math.max(1,Math.ceil(tufts.length*(layers-1)/rowSize))
  const rootData=new Float32Array(rowSize*rows*4)
  let v=0,k=0,centreX=0,centreZ=0,part=0
  function vertex(x:number,y:number,z:number,flex:number,c:T.Color,brightness:number) {
    const n=v*3
    pos[n]=x;pos[n+1]=y;pos[n+2]=z
    colors[n]=c.r*brightness;colors[n+1]=c.g*brightness;colors[n+2]=c.b*brightness
    sway[v*4]=flex;sway[v*4+1]=centreX;sway[v*4+2]=centreZ;sway[v*4+3]=part
    v++
  }
  function triangle(a:number,b:number,c:number){
    index[k++]=a;index[k++]=b;index[k++]=c
  }
  const tint=new T.Color()
  for(const [i,{x,z,h,scale,head,swath,patch,random,spread:scatterRadius}] of tufts.entries()){
    centreX=x;centreZ=z
    const start=v
    const azimuth=random()*Math.PI*2
    const tone=.48+.26*swath-.19*patch+.33*(random()-.5)
    for(let j=0;j<2;j++){
      part=i*3+j
      const angle=azimuth+j*(1.58+.94*random()),dx=Math.cos(angle),dz=Math.sin(angle)
      const spread=(.04+.08*random())*scale
      const tx=x+dx*spread,tz=z+dz*spread
      const height=h*(j===0?1:.55+.34*random()),width=(.005+.007*random())*scale
      const reach=(.18+.26*random())*height
      const n=v
      tint.copy(shade).lerp(light,clamp(tone+.28*(random()-.5)))
      // Three blades share a row of four anchored points across the foot.
      const foot=[-3,-1,1,3]
      let ty=Infinity
      for(const offset of foot)ty=Math.min(ty,surface(tx+dz*width*offset,tz-dx*width*offset))
      ty-=.022*scale
      for(const offset of foot)vertex(tx+dz*width*offset,ty,tz-dx*width*offset,0,tint,.19)
      for(const side of [-.7,.7])vertex(tx+dx*reach*.28+dz*width*side,ty+.68*height,
        tz+dz*reach*.28-dx*width*side,height*.42,tint,.79)
      vertex(tx+dx*reach,ty+height,tz+dz*reach,height,tint,1)
      for(const side of [-1,1]){
        const lean=side*(.23+.22*random())*height,high=(.32+.34*random())*height
        vertex(tx+dz*lean+dx*reach*.36,ty+high,tz-dx*lean+dz*reach*.36,high*.85,tint,.79)
      }
      triangle(n,n+1,n+7);triangle(n+2,n+3,n+8)
      triangle(n+1,n+2,n+4);triangle(n+2,n+5,n+4);triangle(n+4,n+5,n+6)
    }
    // Anchor each fan just below its lowest corner. Applying one vertical
    // shift to the whole fan preserves leaf shape even on a steep bank.
    const phase=Math.floor(((x*.851+z*1.137)%1+1)%1*256)
    for(let layer=1;layer<layers;layer++){
      const angle=layer*2.39996+phase*(6.283185/256)
      const sin=Math.sin(angle*.73),cos=Math.cos(angle*.73)
      const slot=(i*(layers-1)+layer-1)*4
      rootData[slot+3]=phase+scatterRadius
      const dist=(rootData[slot+3]-phase)*Math.sqrt(layer*.2)
      const cx=x+Math.cos(angle)*dist,cz=z+Math.sin(angle)*dist
      for(let j=0;j<2;j++){
        const base=(start+j*9)*3
        let low=Infinity
        for(let t=base;t<base+12;t+=3){
          const a=pos[t]-x,b=pos[t+2]-z
          low=Math.min(low,surface(cx+a*cos-b*sin,cz+a*sin+b*cos))
        }
        rootData[slot+j]=low-pos[base+1]-.022*scale
      }
      if(head)rootData[slot+2]=surface(cx,cz)-surface(x,z)
    }
    if(!head)continue
    part=i*3+2
    const n=v,dx=Math.cos(azimuth),dz=Math.sin(azimuth)
    const stem=h*1.04, plume=h*(.22+.18*random()),width=scale*(.006+.007*random())
    const base=surface(x,z)-.026*scale, bend=.085*h
    for(const sign of [-1,1])vertex(x+dz*sign*.0028*scale,base,z-dx*sign*.0028*scale,0,tint,.27)
    for(const sign of [-1,1])vertex(x+dx*bend+dz*sign*.002*scale,base+stem,z+dz*bend-dx*sign*.002*scale,stem*.8,tint,.95)
    triangle(n,n+1,n+2);triangle(n+1,n+3,n+2)
    vertex(x+dx*bend,base+stem,z+dz*bend,stem*.8,seed,.58)
    vertex(x+dx*bend*2,base+stem+plume,z+dz*bend*2,stem+plume,seed,1)
    for(const [u,w] of [[dx,dz],[dz,-dx]]){
      const mid=v
      for(const sign of [-1,1])vertex(x+dx*bend*1.38+u*sign*width,base+stem+plume*.38,
        z+dz*bend*1.38+w*sign*width,stem+plume*.18,seed,.92)
      triangle(n+4,mid,mid+1);triangle(mid,n+5,mid+1)
    }
  }
  // Instanced drawing retains an ordinary Mesh and one indexed source for
  // portable exports. The extra five layers never duplicate the GLB buffers.
  const geometry=new T.InstancedBufferGeometry()
  geometry.instanceCount=layers
  geometry.setAttribute('position',new T.BufferAttribute(pos,3))
  geometry.setAttribute('color',new T.BufferAttribute(colors,3))
  geometry.setAttribute('sway',new T.BufferAttribute(sway,4))
  geometry.setIndex(new T.BufferAttribute(index,1))
  geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
  if(geometry.boundingSphere)geometry.boundingSphere.radius+=1
  const roots=new T.DataTexture(rootData,rowSize,rows,T.RGBAFormat,T.FloatType)
  roots.needsUpdate=true
  const mesh=new T.Mesh(geometry,foliageMaterial(time,world.sky.wind,roots))
  mesh.name='地表覆盖';mesh.userData.detail=true;mesh.receiveShadow=true
  return mesh
}
