// 左侧布片落向绷绳。右侧同一根绳的松弛弧落向下方的横段，随后抬高横段。
export function demo() {
  const sheet={id:'drape',kind:'cloth',vertices:[],triangles:[],pins:[],
    radius:0.014,damping:4,friction:0.6,bendCompliance:0.3}
  const cols=4,rows=7
  for (let j=0;j<=rows;j++) for (let i=0;i<=cols;i++) {
    const k=sheet.vertices.length, t=j/rows*2-1
    sheet.vertices.push([-1.12+0.2*i,1.51-0.15*t*t,0.73*t])
    if (i && j) {
      const a=k-cols-2,b=a+1,c=k-1
      if ((i+j)%2) sheet.triangles.push([a,b,k],[a,k,c])
      else sheet.triangles.push([a,b,c],[c,b,k])
    }
  }
  const rope={kind:'rope',radius:0.026,damping:4,friction:0.5,compliance:0.000002}
  const rail={...rope,id:'rail',vertices:Array.from({length:7},(_,i)=>[-1.35+0.21*i,1.17,0]),
    pins:[{index:0},{index:6}]}
  const vertices=[],pins=[]
  for (let i=0;i<=6;i++) vertices.push([0.26+0.18*i,0.95,0])
  for (const index of [0,6]) pins.push({index,body:'lift',offset:vertices[index].slice()})
  for (let i=0;i<=10;i++) {
    const t=i/5-1
    vertices.push([0.8,1.14+0.46*(1-t*t),0.57*t])
  }
  pins.push({index:7},{index:17})
  const loop={...rope,id:'loop',vertices,pins,bendCompliance:0.5}
  const config={selfCollision:true,hz:240,iterations:5,groundY:0,items:[sheet,rail,loop],colliders:[]}
  const frames=Array.from({length:78},(_,tick)=>{
    const rise=Math.max(0,Math.min(1,(tick-27)/21))
    const bodies=[{id:'lift',position:[0,0.21*rise*rise*(3-2*rise),0],rotation:[0,0,0,1]}]
    return {tick,time:tick/30,dt:1/30,actors:[],bodies,events:[]}
  })
  return {config,frames}
}
