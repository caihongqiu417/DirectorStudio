import {planPattern,patternSample,makeId,type Compiled,type PatternPiece,type PatternInput,type PatternPlan,
  type Item,type Stroke,type Session} from '../sdk/index.js'
import {visibleVariant} from '../sdk/visible-variant.js'
import {current,head} from './drafts.js'

export function patternItem(item:Item,variant?:number):PatternPiece{
  return {name:item.name,body:{kind:'prop',asset:item.id,solid:item.solid,variant}}
}

const searchKey=(s:string)=>s.normalize('NFKC').replace(/[\s·]+/g,'').toLowerCase()
const style=(n:number)=>'第 '+(n+1)+' 款'
export function pieceLabel(p:PatternPiece){
  const v=p.body.kind==='prop'?p.body.variant:undefined
  return p.name+(v===undefined?'':' · '+style(v))
}
type Choice={p:PatternPiece,label:string,caption:string,title:string}

/** The whole row is one reversible proposal. While tuning, keep both the
 * stations' IDs and the source snapshot. Never collide against an earlier
 * preview of the very same pieces. */
export class PatternDraft{
  readonly base:ReturnType<typeof head>
  readonly closed:boolean
  input:PatternInput
  token?:string
  plan?:PatternPlan
  slot:number|undefined=0
  query=''
  text=''
  prompt=false
  usedText=false
  // Keep untried input across compare, camera changes and a failed render.
  amount?:string
  get pendingCount(){return this.amount!==undefined&&Number(this.amount)!==this.input.count}
  get countAllowed(){
    const n=Number(this.amount)
    return Number.isInteger(n)&&n>=this.min&&n<=128
  }
  constructor(session:Session,readonly site:Compiled,readonly stroke:Stroke,request:string){
    this.base=head(session)
    this.closed=stroke.tool==='loop'
    this.input={id:makeId('pattern'),stroke,pieces:[],count:this.closed?8:5,
      facing:this.closed?'inward':'forward',scale:1,variation:0,seed:site.world.seed}
    this.text=request
  }
  get title(){return this.closed?'沿圈摆':'摆一排'}
  get min(){return Math.max(this.closed?3:2,this.input.pieces.length)}
  // The source is the confirmed snapshot, never the row currently on screen.
  // Search aliases before deduplication so a newer copy with a different
  // name cannot hide the particular design the player is looking for.
  private findSamples(term:string,limit:number){
    const seen=new Set<string>(),samples:PatternPiece[]=[]
    for(let i=this.site.objects.length-1;i>=0;i--){
      const n=this.site.objects[i]
      if(n.sample!==undefined||n.body.kind==='path'||n.body.kind==='scatter'||n.body.kind==='patch'||n.rotation[0]||n.rotation[2])continue
      const item=n.body.kind==='prop'?this.site.library.get(n.body.asset):undefined
      const variant=item&&(item.variants||item.source==='procedural')?visibleVariant(n,item):undefined
      const suffix=variant===undefined?'':style(variant)
      if(term&&![n.name+suffix,(item?.name??'')+suffix,item?.category,'场景里'].some(s=>s&&searchKey(s).includes(term)))continue
      const body=variant===undefined?n.body:{...n.body,variant}
      const yaw=(n.rotation[1]%360+360)%360
      const key=JSON.stringify([body,n.scale,n.tint,yaw])
      if(seen.has(key))continue
      seen.add(key)
      const p=patternSample(n)
      if(p.body.kind==='prop'&&variant!==undefined)p.body.variant=variant
      samples.push(p)
      if(samples.length>=limit)break
    }
    return samples
  }
  get samples(){return this.findSamples(searchKey(this.query),Infinity)}
  palette(shapes:readonly PatternPiece[],page:number){
    const term=searchKey(this.query),size=8,end=(page+1)*size
    const names=new Map<string,number>()
    const samples=this.findSamples(term,end+1).map((p):Choice=>{
      const index=(names.get(p.name)??0)+1
      names.set(p.name,index)
      const yaw=Number((p.yaw??0).toFixed(1))+'°'
      const title=pieceLabel(p)+' · 原朝向 '+yaw
      const variant=p.body.kind==='prop'?p.body.variant:undefined
      const details=variant===undefined?'样品 '+index+' '+yaw:(variant+1)+'款 '+yaw
      return {p,label:'取样'+(index===1?p.name:title+' · 样品 '+index),title:'场景里 · '+title,
        caption:index===1?'同款 · '+p.name:details}
    })
    // Keep a mix of categories and scene pieces on the unfiltered shelf.
    // The ordinary button already places the first static assembly.
    const ranks=new Map<string,number>(),library:(Choice&{rank:number})[]=[]
    const add=(p:PatternPiece,source:string,rank:number)=>{
      const name=pieceLabel(p)
      if(term&&!searchKey(name).includes(term)&&!searchKey(source).includes(term))return
      const v=p.body.kind==='prop'?p.body.variant:undefined
      library.push({p,rank,label:'沿线摆'+name,caption:v===undefined?p.name:style(v),title:source+' · '+name})
    }
    for(const item of this.site.library.values()){
      const rank=ranks.get(item.category)??0
      ranks.set(item.category,rank+1)
      add(patternItem(item),item.category,rank)
      if(term&&item.variants)for(let i=1;i<item.variants.length;i++)add(patternItem(item,i),item.category,rank)
    }
    for(const [rank,p] of shapes.entries())add(p,'形状',rank)
    library.sort((a,b)=>a.rank-b.rank)
    const options:Choice[]=[]
    let a=0,b=0
    while(options.length<=end&&(a<samples.length||b<library.length)){
      if(a<samples.length)options.push(samples[a++])
      for(let i=0;i<(term?1:3)&&b<library.length;i++)options.push(library[b++])
    }
    return {visible:options.slice(page*size,end),more:options.length>end}
  }
  live(session:Session,stroke?:Stroke){
    return current(this.base,session)&&this.token===session.preview?.id&&(!!this.token||this.stroke===stroke)
  }
  next(piece:PatternPiece){
    const pieces=this.input.pieces.slice()
    pieces[this.slot??0]=piece
    return {pieces,count:Math.max(pieces.length,this.input.count)}
  }
  propose(change:Partial<PatternInput>){
    if(this.pendingCount&&(!this.countAllowed||change.count!==Number(this.amount)))
      throw Error('请先试摆刚填的数量，或恢复原来的数量。')
    const input={...this.input,...change}
    const plan=planPattern(this.site,input)
    return {input,plan,title:this.title+' · '+plan.nodes.length+' 件'}
  }
  accept(input:PatternInput,plan:PatternPlan,token:string){
    this.input=input
    this.plan=plan
    this.amount=undefined
    this.token=token
    this.slot=undefined
    this.query=''
    this.prompt=false
  }
}
