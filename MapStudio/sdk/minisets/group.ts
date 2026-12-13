import {hash} from '../geometry.js'
import type {Node} from '../model.js'

const owned=/^小组 · .+ #set_[0-9a-f]{16}$/u
export const isMiniGroup=(group:string)=>owned.test(group)

/** The ordinary duplicate command can copy a subset, or implicitly include
 * supported children. Decide membership only after the complete set is known.
 * Stable stamped IDs reproduce the group token on a repeated intent preview. */
export function regroupCopies(source:readonly Node[],copies:Iterable<Node>){
  const groups=new Map<string,Node[]>()
  for(const n of copies){
    if(!isMiniGroup(n.group))continue
    const members=groups.get(n.group)??[]
    members.push(n)
    groups.set(n.group,members)
  }
  if(!groups.size)return
  const occupied=new Set(source.map(n=>n.group))
  const digits=(s:string)=>hash(s).toString(16).padStart(8,'0')
  for(const [label,members] of groups){
    if(members.length===1){
      members[0].group=''
      continue
    }
    const stem=label.slice(0,-16),first=members[0].id
    let group='',attempt=0
    do{
      group=stem+digits(first)+digits(label+':'+first+':'+attempt++)
    }while(occupied.has(group))
    occupied.add(group)
    for(const member of members)member.group=group
  }
}
