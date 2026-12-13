import {describePorts, type Diagnostic, type Score, type ScoreNode, type ScoreOptions} from './schema.js'

export function link(graph:Score,options:ScoreOptions){
  const nodes=new Map<string,ScoreNode>()
  const edges=new Map<string,Map<string,string[]>>()
  const diagnostics:Diagnostic[]=[]
  const dependencies=new Map<string,string[]>()
  const ports=new Map<string,Set<string>>()
  function error(code:string,message:string,node?:string,edge?:number){
    diagnostics.push({severity:'error',code,message,node,edge})
  }
  const actorIds=new Set(options.actors?.map(a=>a.id))
  if(actorIds.size!==(options.actors?.length??0))error('actor','演员编号重复')
  const tracks=new Set<number>()
  for(const track of options.tracks??[]){
    if(!actorIds.has(track.id)||tracks.has(track.id))error('track','走位找不到演员或演员重复')
    tracks.add(track.id)
    if(track.keys.some((k,i)=>i>0&&track.keys[i-1].frame>=k.frame))error('track','走位帧必须严格递增')
  }
  for(const event of options.inputs??[])if(event.target&&actorIds.size&&!actorIds.has(event.target))
    error('actor','找不到输入事件的目标 '+event.target)
  for(const n of graph.nodes){
    if(nodes.has(n.id))error('duplicate','节点编号重复',n.id)
    nodes.set(n.id,n)
    edges.set(n.id,new Map())
    dependencies.set(n.id,n.op==='subgraph'?[n.entry]:[])
    const pins=describePorts(n)
    if(new Set(pins.map(p=>p.key)).size!==pins.length)error('duplicatePort','端口名重复或占用了内置端口',n.id)
    ports.set(n.id,new Set(pins.filter(p=>p.direction==='out').map(p=>p.key)))
    if(n.op==='wait'&&n.routes&&new Set(n.routes.map(r=>r.value)).size!==n.routes.length)
      error('route','同一个值只能设置一个出口',n.id)
    if(n.op==='cue'){
      if(Object.keys(n.params??{}).length>64)error('params','参数过多',n.id)
      for(const pin of n.pins??[]){
        const v=n.params?.[pin.key]
        if(typeof v!==pin.type||!Object.hasOwn(n.params??{},pin.key)||
          (typeof v==='number'&&(v<(pin.min??-Infinity)||v>(pin.max??Infinity)))||
          (pin.type!=='number'&&(pin.min!==undefined||pin.max!==undefined)))
          error('param','请检查参数 '+pin.label+' 的类型和范围',n.id)
      }
    }
    if(n.op==='zone'){
      if((n.radius!==undefined)===(n.outline!==undefined))error('shape','圆形半径与轮廓必须选择一种',n.id)
      if(!actorIds.size)error('actors','范围需要演员快照',n.id)
      if(n.center==='aim'&&!options.aim)error('aim','请提供落点',n.id)
    }
    const who='subject' in n?n.subject:'filter' in n?n.filter:'center' in n?n.center:undefined
    if(typeof who==='number'&&actorIds.size&&!actorIds.has(who))error('actor','节点引用了不存在的演员',n.id)
  }
  if(!nodes.has(graph.entry))error('entry','找不到起点',graph.entry)
  for(const n of nodes.values())if(n.op==='subgraph'&&!nodes.has(n.entry))
    error('subgraph','找不到子图入口',n.id)
  graph.edges.forEach((e,i)=>{
    if(!nodes.has(e.from)||!nodes.has(e.to))error('reference','连线端点不存在',e.from,i)
    else if(!ports.get(e.from)!.has(e.port))error('port','不存在的出口 '+e.port,e.from,i)
    else{
      const output=edges.get(e.from)!
      if(!output.has(e.port))output.set(e.port,[])
      output.get(e.port)!.push(e.to)
      dependencies.get(e.from)!.push(e.to)
    }
  })
  const visited=new Set<string>(),path=new Set<string>()
  function visit(id:string){
    if(path.has(id)){error('cycle','不能循环连接，请使用有次数上限的重复',id);return}
    if(visited.has(id))return
    visited.add(id)
    path.add(id)
    for(const child of dependencies.get(id)??[])visit(child)
    path.delete(id)
  }
  visit(graph.entry)
  for(const id of nodes.keys())if(!visited.has(id))
    diagnostics.push({severity:'warning',code:'unused',message:'还没有接到起点',node:id})
  for(const id of nodes.keys())if(!visited.has(id))visit(id)
  return {nodes,edges,diagnostics}
}
