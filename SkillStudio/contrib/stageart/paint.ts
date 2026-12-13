import * as T from 'three'

export const V=T.Vector3
export type P=T.Vector3
export const tau=2*Math.PI
export const {sin,cos,pow,floor,abs}=Math
export const color=(c:T.ColorRepresentation,v=1)=>new T.Color(c).multiplyScalar(v)
export const ring=(a:number,r:number,h=0)=>new V(sin(a)*r,h,cos(a)*r)
export function random(seed:number){
  return ()=>((seed=seed*16807%2147483647)/2147483647)
}

// World-space scenery. Facets have a painted value ramp, so only the actors
// have to be drawn into the live shadow map.
export class Paint {
  private xyz:number[]=[]
  private rgb:number[]=[]
  private indices:number[]=[]
  private vertex(p:P,c:T.Color){
    this.rgb.push(c.r,c.g,c.b)
    return this.xyz.push(p.x,p.y,p.z)/3-1
  }
  tri(a:P,b:P,c:P,x:T.Color,y=x,z=x){
    this.indices.push(this.vertex(a,x),this.vertex(b,y),this.vertex(c,z))
  }
  quad(a:P,b:P,c:P,d:P,x:T.Color,y=x,z=x,w=z){
    const i=this.vertex(a,x)
    this.vertex(b,y);this.vertex(c,z);this.vertex(d,w)
    this.indices.push(i,i+1,i+2,i,i+2,i+3)
  }
  /** Tapered strokes, arbitrary orientation. */
  stroke(a:P,b:P,r:number,s:number,c:T.Color,n=6,cap=false){
    const axis=b.clone().sub(a).normalize()
    const u=new V().crossVectors(axis,abs(axis.z)<.95?new V(0,0,1):new V(1,0,0)).normalize()
    const v=new V().crossVectors(axis,u)
    const dir=(i:number)=>u.clone().multiplyScalar(cos(i*tau/n)).addScaledVector(v,sin(i*tau/n))
    let x=dir(0)
    for(let i=1;i<=n;i++){
      const y=dir(i)
      const l=a.clone().addScaledVector(x,r),m=a.clone().addScaledVector(y,r)
      const p=b.clone().addScaledVector(y,s),q=b.clone().addScaledVector(x,s)
      const col=c.clone().multiplyScalar(.83+.32*x.y-.38*x.x+.11*x.z)
      this.quad(l,m,p,q,color(col,.69),color(col,.69),col)
      if(cap)this.tri(p,q,b,color(c,1.36))
      x=y
    }
  }
  /** Repeated ring profiles for masonry, caps and mouldings. */
  turned(base:P,profile:[number,number,number][],n:number,start=0){
    for(let i=1;i<profile.length;i++){
      const [h,r]=profile[i-1],[top,outer,tint]=profile[i]
      for(let k=0;k<n;k++){
        const a=start+tau*k/n,b=start+tau*(k+1)/n
        const c=color(tint,.87-.29*sin((a+b)/2)+.06*cos((a+b)/2))
        this.quad(ring(a,r,h).add(base),ring(b,r,h).add(base),
          ring(b,outer,top).add(base),ring(a,outer,top).add(base),color(c,.67),color(c,.67),c)
      }
    }
  }
  mesh(name:string){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(this.xyz,3))
    g.setAttribute('color',new T.Float32BufferAttribute(this.rgb,3))
    g.setIndex(this.indices)
    const m=new T.Mesh(g,new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true}))
    m.name=name
    return m
  }
}
