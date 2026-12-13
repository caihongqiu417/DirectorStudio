import {z} from 'zod'
export type Board={kind:'hex'|'square',metres:number,rows:string[]}
export type Point=[number,number]
export type GridRules=Record<string,{name:string,color:string,cost:number,role?:string,
  // 指定单轴通道时，只有共享此方向的两侧可进出
  horizontal?:boolean,clear?:number,owner?:string}>
export const boardSchema=z.strictObject({
 kind:z.enum(['hex','square']),metres:z.number().min(2).max(12),
 rows:z.array(z.string().min(1).max(36)).min(1).max(28)
}).refine(b=>b.rows.every(r=>r.length===b.rows[0].length),'每行格数必须相等')
export function validate(input:unknown,rules:GridRules){
 const b=boardSchema.parse(input)
 for(const r of b.rows)for(const key of r){
  if(!Object.hasOwn(rules,key))throw Error('没有这种地块 '+key)
 }
 return b
}
export const gridSize=(b:Board)=>b.rows[0].length*b.rows.length
export const xy=(b:Board,i:number):Point=>[i%b.rows[0].length,Math.floor(i/b.rows[0].length)]
export function index(b:Board,x:number,y:number){
 return b.rows[y]?.[x]!==undefined? y*b.rows[0].length+x:-1
}
export function tile(b:Board,i:number){const [x,y]=xy(b,i);return b.rows[y]?.[x]}
export function point(b:Board,i:number):Point{
 const [x,y]=xy(b,i), hex=b.kind==='hex'
 return [x-(b.rows[0].length-1)/2+(hex?(y%2-.5)/2:0),(y-(b.rows.length-1)/2)*(hex?Math.sqrt(3)/2:1)]
}
export function corners(b:Board):Point[]{
 const n=b.kind==='hex'?6:4,r=.5/Math.cos(Math.PI/n)
 return Array.from({length:n},(_,k)=>[Math.cos((2*k+1)*Math.PI/n)*r,Math.sin((2*k+1)*Math.PI/n)*r])
}
// 依次从右边开始，方向 k 对应顶点 k-1 到 k 的共边
export function adjacent(b:Board,i:number){
 const [x,y]=xy(b,i),d=y%2
 const list=b.kind==='hex'?[[1,0],[d,1],[d-1,1],[-1,0],[d-1,-1],[d,-1]]:[[1,0],[0,1],[-1,0],[0,-1]]
 return list.map(([u,v])=>index(b,x+u,y+v))
}
export function stamp(b:Board,at:Iterable<number>,brush:string[],skip=' '):Board{
 const rows=b.rows.map(r=>[...r])
 for(const i of at){
  if(i<0||i>=gridSize(b))continue
  const [x,y]=xy(b,i)
  brush.forEach((r,j)=>[...r].forEach((c,k)=>{
    const v=y+j-Math.floor(brush.length/2),u=x+k-Math.floor(r.length/2)
    if(c!==skip&&index(b,u,v)>=0)rows[v][u]=c
  }))
 }
 return {...b,rows:rows.map(r=>r.join(''))}
}
export function blankLike(b:Board,key:string){return {...b,rows:b.rows.map(r=>key.repeat(r.length))}}
// 对拖过的长线按格心距离填补。方格的对角线也会补上一个共边格
export function segment(b:Board,a:number,z:number){
 if(a<0||z<0)return []
 const out=[a],[x,y]=point(b,z)
 const dist=(v:number)=>{const [q,r]=point(b,v);return (x-q)**2+(y-r)**2}
 let u=a
 while(u!==z){
  const next=adjacent(b,u).filter(v=>v>=0&&dist(v)<dist(u)).sort((v,w)=>dist(v)-dist(w))[0]
  if(next===undefined)break
  out.push(next);u=next
 }
 return out
}
export type Profile={width:number,points:number,side?:string} // 队宽（米）、可用行动点
export function neighbours(b:Board,rules:GridRules,i:number,width:number,side?:string){
 const a=rules[tile(b,i)]
 if(!a?.cost||(a.owner&&a.owner!==side)||(a.clear??1)*b.metres<width)return []
 return adjacent(b,i).filter(j=>{
  if(j<0)return false
  const v=rules[tile(b,j)]
  return v.cost>0&&(!v.owner||v.owner===side)&&(v.clear??1)*b.metres>=width&&(!(a.horizontal||v.horizontal)||xy(b,i)[1]===xy(b,j)[1])
 })
}
// 正权图的双向移动取端点成本均值，避免换向时遗漏起点地形
export function reach(b:Board,rules:GridRules,source:number,goal:number,p:Profile){
 const n=gridSize(b),dist=Array<number>(n).fill(Infinity),prev=Array<number>(n).fill(-1)
 const start=rules[tile(b,source)],todo=new Set<number>()
 const side=p.side??start?.role
 if(source>=0&&start?.cost&&(!start.owner||start.owner===side)&&(start.clear??1)*b.metres>=p.width){dist[source]=0;todo.add(source)}
 while(todo.size){
  let u=-1
  for(const v of todo)if(u<0||dist[v]<dist[u])u=v
  todo.delete(u)
  for(const v of neighbours(b,rules,u,p.width,side)){
   const d=dist[u]+(rules[tile(b,u)].cost+rules[tile(b,v)].cost)/2
   if(d<dist[v]){dist[v]=d;prev[v]=u;todo.add(v)}
  }
 }
 const path:number[]=[],cost=dist[goal]??Infinity
 if(Number.isFinite(cost))for(let v=goal;v!==-1;v=prev[v])path.unshift(v)
 const range=dist.flatMap((d,i)=>Number.isFinite(d)&&d<=p.points?[i]:[])
 const resources=range.filter(i=>rules[tile(b,i)].role==='resource')
 return {dist,cost,path,range,resources,metres:Math.max(0,path.length-1)*b.metres}
}
export function endpoints(b:Board,rules:GridRules){
 const ids=Array.from({length:gridSize(b)},(_,i)=>i)
 return ['start','goal'].map(role=>ids.find(i=>rules[tile(b,i)].role===role)??-1)
}
