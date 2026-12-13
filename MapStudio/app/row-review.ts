import {arrangeOn,compile,nodeSchema,type Instructions,type Proposal,type World} from '../sdk/index.js'

/** Corrections are scoped to a single newly proposed row. Re-run the same
 * placement solver against the confirmed world, never an occupied preview. */
export function editableRow(review:Proposal,instructions:Instructions){
  const {added,modified,removed,fields}=review.diff
  const [action]=instructions.actions
  if(review.mode!=='edit'||instructions.actions.length!==1||action.action!=='arrange'||action.side!=='row'||
    !added.length||modified.length||removed.length||fields.length||added.length!==action.assets.length)return
  const ids=new Set(added)
  const nodes=review.world.nodes.filter(n=>ids.has(n.id)).sort((a,b)=>a.position[0]-b.position[0])
  const parent=nodes[0]?.rest
  if(!parent||nodes.some(n=>n.rest!==parent||n.body.kind!=='prop'))return
  return {parent,nodes}
}

export function repick(world:World,review:Proposal,instructions:Instructions,index:number,id:string,variant:number){
  const row=editableRow(review,instructions)
  if(!row?.nodes[index])throw Error('请重新选择要替换的物件。')
  const site=compile(world),item=site.library.get(id)
  if(!item||!Number.isSafeInteger(variant)||variant<0||variant>=(item.variants?.length??1))throw Error('请重新选择款式。')
  const nodes=row.nodes.map((n,i)=>i===index?nodeSchema.parse({...n,name:item.name,body:{
    kind:'prop',asset:id,solid:item.solid,...(item.variants?{variant}:{})
  }}):n)
  const placed=arrangeOn(site,row.parent,nodes,'row')
  const insert=(list:typeof nodes)=>list.map(node=>({op:'insert' as const,node}))
  return {next:insert(placed),restore:insert(row.nodes),name:item.name}
}
