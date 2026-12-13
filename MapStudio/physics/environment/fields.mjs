// Per-surface grids. Stored values are metres, at the vertices of the world-space rectangle.
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x))
export function positive(x, name, allowZero = false) {
  if (!(Number.isFinite(x) && (allowZero ? x >= 0 : x > 0))) throw RangeError(name)
  return x
}

export function field({id, kind, bounds, y = 0, cell = 0.05, ...settings}, gravity) {
  if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite) || !Number.isFinite(y))
    throw TypeError('expected [xmin,zmin,xmax,zmax] and finite y')
  const [x0,z0,x1,z1] = bounds
  positive(cell, 'cell')
  const nx = Math.max(2, Math.ceil(positive(x1-x0,'bounds.x') / cell)) + 1
  const nz = Math.max(2, Math.ceil(positive(z1-z0,'bounds.z') / cell)) + 1
  const n = nx*nz
  if (n > 262144) throw RangeError('split surface or increase cell size')
  const dx = (x1-x0)/(nx-1), dz = (z1-z0)/(nz-1)
  const meta = {id,kind,bounds:[...bounds],y,nx,nz,dx,dz}
  const array = () => new Float64Array(n)
  const parameter = (k, v, zero) => positive(settings[k] ?? v,k,zero)
  const state = {}
  let maxDt = Infinity

  // Rasterize within a swept disc in the horizontal plane. Toe position is optional.
  function stamp(a,b,r,visit) {
    const ux=b[0]-a[0], uz=b[2]-a[2], d2=ux*ux+uz*uz
    const i0=Math.max(0,Math.ceil((Math.min(a[0],b[0])-r-x0)/dx))
    const i1=Math.min(nx-1,Math.floor((Math.max(a[0],b[0])+r-x0)/dx))
    const j0=Math.max(0,Math.ceil((Math.min(a[2],b[2])-r-z0)/dz))
    const j1=Math.min(nz-1,Math.floor((Math.max(a[2],b[2])+r-z0)/dz))
    for(let j=j0;j<=j1;j++) for(let i=i0;i<=i1;i++) {
      const x=x0+i*dx-a[0], z=z0+j*dz-a[2]
      const t=d2 ? clamp((x*ux+z*uz)/d2) : 0
      const rx=x-t*ux, rz=z-t*uz
      const q=(rx*rx+rz*rz)/(r*r)
      if(q < 1) visit(j*nx+i, q, rx, rz, a[1]+t*(b[1]-a[1]))
    }
  }

  // Small-slope damped wave with reflecting banks. The pulse shape is an artistic coupling.
  function water() {
    const depth=parameter('depth',0.35), density=parameter('density',1000)
    const speed=parameter('speed',Math.sqrt(gravity*depth))
    const damping=parameter('damping',2.8,true), drag=parameter('drag',0.65,true)
    const gain=parameter('coupling',0.7,true)
    const h=state.height=array(), v=state.velocity=array()
    const cx=(speed/dx)**2, cz=(speed/dz)**2
    maxDt=0.85/Math.sqrt(cx+cz)
    function fraction([x,cy,z],r) {
      // Difference of two cap volumes, normalized by the full sphere.
      const cap=d=>{const u=clamp(0.5+d/(2*r)); return u*u*(3-2*u)}
      const vertical=cap(y-cy)-cap(y-depth-cy)
      // Separable approximation near banks, exact for a single clipping plane.
      return vertical * (cap(x-x0)-cap(x-x1)) * (cap(z-z0)-cap(z-z1))
    }
    function contact({a,old,velocity,probe}) {
      const r=probe.radius
      const now=fraction(a,r), before=fraction(old,r)
      if(now===0 && before===0) return
      const distance=Math.hypot(a[0]-old[0],a[2]-old[2])
      const immersion=clamp((y-a[1]+r)/(2*r))
      const wake=(now+before)*0.5*distance/r*Math.exp(-Math.max(0,y-a[1]-r)/r)
      const kick=gain*(now-before+0.45*wake)
      if(kick) {
        // Balanced forcing prevents accumulated DC water-level drift, including near a bank.
        const width=2.8*Math.max(r,dx,dz)
        let sum=0, norm=0
        stamp(a,a,width,(_,q)=>{sum+=Math.exp(-9*q); norm+=1-q})
        if(norm>0) stamp(a,a,width,(k,q)=>{v[k]+=kick*(Math.exp(-9*q)-sum*(1-q)/norm)})
      }
      if(!now) return
      const volume=now*4*Math.PI*r**3/3
      const buoyancy=density*gravity*volume
      const coeff=0.5*density*drag*Math.PI*r*r*now*Math.hypot(...velocity)
      const force=velocity.map((s,k)=>(k===1?buoyancy:0)-coeff*s)
      return {fraction:now,immersion,volume,buoyancy,force,dragCoefficient:coeff}
    }
    function advance(dt) {
      const decay=Math.exp(-damping*dt)
      for(let j=0,k=0;j<nz;j++) for(let i=0;i<nx;i++,k++) {
        const ax=h[i?k-1:k]+h[i<nx-1?k+1:k]-2*h[k]
        const az=h[j?k-nx:k]+h[j<nz-1?k+nx:k]-2*h[k]
        v[k]=(v[k]+dt*(cx*ax+cz*az))*decay
      }
      for(let k=0;k<n;k++) h[k]+=dt*v[k]
    }
    return {contact,advance,channels:['height']}
  }

  function ground() {
    const grass=kind==='grass'
    const height=parameter('height',0.32), reach=parameter('reach',0.11,true)
    const response=parameter('response',0.075), recovery=parameter('recovery',grass?0.17:25,true)
    const thickness=parameter('maxDepth',0.035), stiffness=parameter('pressure',25000)
    const tolerance=parameter('tolerance',0.008,true)
    const target=array(), tx=array(), tz=array()
    const x=array(), z=array(), vx=array(), vz=array()
    if(grass) Object.assign(state,{bendX:x,bendZ:z,vx,vz})
    else state.depression=x
    function contact({a,b,probe}) {
      const r=probe.radius, width=r+(grass?reach:0)
      const area=Math.PI*r*r+2*r*Math.hypot(b[0]-a[0],b[2]-a[2])
      if(!grass && !probe.load) return
      let strength=0
      stamp(a,b,width,(k,q,rx,rz,cy)=>{
        const gap=cy-r-y
        if(cy+r<y || gap > (grass?height:tolerance)) return
        const influence=grass ? clamp(1-gap/height)*(1-q)**2 :
          (1-Math.exp(-probe.load/(area*stiffness)))*(1-q*q)
        strength=Math.max(strength,influence)
        if(grass && influence>target[k]) {
          // Radial parting direction. At the stem centre use the toe direction.
          const len=Math.hypot(rx,rz)
          const forward=Math.hypot(b[0]-a[0],b[2]-a[2])
          const amount=height*0.88*influence
          tx[k]=amount*(len>1e-7?rx/len:forward?(b[0]-a[0])/forward:1)
          tz[k]=amount*(len>1e-7?rz/len:forward?(b[2]-a[2])/forward:0)
        }
        target[k]=Math.max(target[k],influence)
      })
      if(strength>0) return {strength}
    }
    // Exact update of a critically damped spring with constant target over one sample.
    function spring(pos,vel,k,to,w,dt,e) {
      const d=pos[k]-to, u=vel[k]+w*d
      pos[k]=to+(d+dt*u)*e
      vel[k]=(vel[k]-dt*w*u)*e
    }
    function advance(dt) {
      const press=1/response, release=recovery?1/recovery:0
      const p=Math.exp(-press*dt), s=Math.exp(-release*dt)
      for(let k=0;k<n;k++) {
        if(grass) {
          const w=target[k]?press:release, e=target[k]?p:s
          if(w) {
            spring(x,vx,k,tx[k],w,dt,e)
            spring(z,vz,k,tz[k],w,dt,e)
          } else vx[k]=vz[k]=0
          tx[k]=tz[k]=0
        } else {
          const goal=target[k]*thickness
          x[k]=goal>x[k]?goal+(x[k]-goal)*p:target[k]?x[k]:x[k]*s
        }
        target[k]=0
      }
    }
    return {contact,advance,channels:grass?['bendX','bendZ']:['depression']}
  }

  if(!['water','grass','soil'].includes(kind)) throw TypeError('unknown surface kind')
  const {contact,advance,channels}=kind==='water'?water():ground()
  function output(includeFields) {
    let peak=0, index=0
    const first=state[channels[0]], second=state[channels[1]]
    for(let k=0;k<n;k++) {
      const value=first[k]**2+(second?second[k]**2:0)
      if(value>peak) {peak=value; index=k}
    }
    const result={...meta,bounds:[...bounds],peak:Math.sqrt(peak),
      peakXZ:peak?[x0+index%nx*dx,z0+Math.floor(index/nx)*dz]:null}
    if(includeFields) for(const name of channels) result[name]=Array.from(state[name])
    return result
  }
  return {id,kind,spacing:Math.min(dx,dz),maxDt,state,contact,advance,output}
}
