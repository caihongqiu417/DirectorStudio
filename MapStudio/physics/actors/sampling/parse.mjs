// Both formats become a parent-first rig and dense, unmodified channel rows.
// A node offset is expressed in its parent's frame, in metres.
import {mul} from '../math.mjs'

const decimal = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i
function number(token, where, channel) {
  const value=Number(token)
  if (!Number.isFinite(value) || !decimal.test(token))
    throw Error(where+(channel ? ' '+channel : '')+' invalid number '+token)
  return value
}
function values(tokens, count, where, channels) {
  if (tokens?.length !== count) throw Error(where+' expected '+count+' values, got '+(tokens?.length ?? 0))
  return tokens.map((t,i) => number(t,where,channels?.[i]))
}
function lines(text, format) {
  if (typeof text !== 'string' || !text.trim()) throw TypeError(format+' expected nonempty text')
  return text.split(/\r\n?|\n/).map(s => s.split('#',1)[0].trim()).filter(Boolean)
}

// Accept the precision of the exported project clocks without rounding film rates.
// The caller can instead use the literal header or supply an exact source rate.
function nominalHz(dt, token) {
  const rate=1/dt, whole=Math.round(rate)
  const precision=token.split('.')[1]?.replace(/0+$/,'').length
  return precision && !/e/i.test(token) && Math.abs(1/whole-dt) <= 10**-precision &&
    Math.abs(rate-whole) <= whole*0.00021 ? whole : rate
}

export function bvh(text, scale) {
  const rows=lines(text,'BVH')
  const split=rows.findIndex(s => /^motion$/i.test(s))
  if (split<1) throw Error('BVH missing MOTION')
  const tokens=rows.slice(0,split).join(' ').toLowerCase().match(/[{}]|[^\s{}]+/g)
  const nodes=[], names=new Set()
  let cursor=0, width=0
  function need(key) {
    if (tokens[cursor++]!==key) throw Error('BVH token '+cursor+' expected '+key)
  }
  function offset(name) {
    need('offset')
    const result=values(tokens.slice(cursor,cursor+3),3,'BVH '+name+' OFFSET')
    cursor+=3
    return mul(result,scale)
  }
  function joint(parent) {
    const name=tokens[cursor++]
    if (!name || /[{}]/.test(name) || names.has(name)) throw Error('BVH missing or duplicate joint '+name)
    if (nodes.length>=512) throw Error('BVH more than 512 joints')
    names.add(name)
    need('{')
    const node={name,parent,offset:offset(name),channels:[],start:width}
    const index=nodes.push(node)-1
    need('channels')
    const count=number(tokens[cursor++],'BVH '+name+' CHANNELS')
    if (!Number.isInteger(count) || count<0 || count>6) throw Error('BVH '+name+' channel count')
    for (let i=0;i<count;i++) {
      const ch=tokens[cursor++]
      if (!/^[xyz](rotation|position)$/.test(ch) || node.channels.includes(ch))
        throw Error('BVH '+name+' invalid or duplicate channel '+ch)
      node.channels.push(ch)
    }
    width+=count
    while (tokens[cursor]==='joint') {
      cursor++
      joint(index)
    }
    if (tokens[cursor]==='end') {
      cursor++
      need('site')
      need('{')
      offset(name+' End Site')
      need('}')
    }
    need('}')
  }
  need('hierarchy')
  need('root')
  joint(-1)
  if (cursor!==tokens.length || !width) throw Error('BVH invalid hierarchy or empty channels')
  const count=Number(rows[split+1]?.match(/^frames\s*:\s*(\d+)$/i)?.[1])
  const token=rows[split+2]?.match(/^frame\s+time\s*:\s*(\S+)$/i)?.[1]
  const dt=number(token,'BVH Frame Time')
  if (!(dt>0 && Number.isFinite(1/dt))) throw Error('BVH Frame Time must be positive')
  if (!(count>0) || count!==rows.length-split-3) throw Error('BVH frame count mismatch')
  const channels=nodes.flatMap(node=>node.channels.map(ch=>node.name+'.'+ch))
  const frames=rows.slice(split+3).map((line,i)=>values(line.split(/\s+/),width,'BVH frame '+i+' channels',channels))
  return {nodes,frames,scale,hz:nominalHz(dt,token),fileHz:1/dt,firstNumber:0}
}

function fields(rows, where) {
  const out=Object.create(null)
  for (const [key,...args] of rows) {
    if (key.startsWith('(')) continue // optional continuation lines of angular limits
    if (out[key]) throw Error('ASF '+where+' duplicate '+key)
    out[key]=args
  }
  return out
}

function skeleton(text) {
  const sections=new Map()
  let section
  for (const line of lines(text,'ASF')) {
    const row=line.toLowerCase().split(/\s+/)
    if (row[0].startsWith(':')) {
      section=row[0].slice(1)
      if (sections.has(section)) throw Error('ASF duplicate :'+section)
      sections.set(section,[])
    } else sections.get(section)?.push(row)
  }
  for (const key of ['units','root','bonedata','hierarchy'])
    if (!sections.get(key)?.length) throw Error('ASF missing :'+key)
  const units=fields(sections.get('units'),'units'), root=fields(sections.get('root'),'root')
  const [length]=values(units.length,1,'ASF units length')
  if (length<=0 || units.angle?.join('')!=='deg') throw Error('ASF expected positive length and angle deg')
  if (root.order?.join(' ')!=='tx ty tz rx ry rz' || root.axis?.join('')!=='xyz')
    throw Error('ASF expected CMU root order TX TY TZ RX RY RZ and axis XYZ')
  const defs=new Map(), ids=new Set(), scale=.0254/length
  defs.set('root',{name:'root',parent:-1,offset:mul(values(root.position,3,'ASF root position'),scale),
    axis:values(root.orientation,3,'ASF root orientation'),channels:root.order,delta:[0,0,0]})
  let block
  for (const row of sections.get('bonedata')) {
    if (row[0]==='begin' && !block) { block=[]; continue }
    if (!block || row[0]==='begin') throw Error('ASF bonedata invalid begin/end')
    if (row[0]!=='end') { block.push(row); continue }
    const f=fields(block,'bonedata'), name=f.name?.[0], where='ASF '+name
    block=undefined
    if (!name || f.name.length!==1 || defs.has(name)) throw Error('ASF missing or duplicate bone '+name)
    if (f.id) {
      const [id]=values(f.id,1,where+' id')
      if (!Number.isSafeInteger(id) || ids.has(id)) throw Error(where+' invalid or duplicate id '+id)
      ids.add(id)
    }
    if (f.axis?.length!==4 || f.axis[3]!=='xyz') throw Error(where+' expected axis XYZ')
    const axis=values(f.axis.slice(0,3),3,where+' axis')
    const direction=values(f.direction,3,where+' direction')
    const [size]=values(f.length,1,where+' length')
    if (size<0 || (size>0 && Math.abs(Math.hypot(...direction)-1)>0.001))
      throw Error(where+' invalid length or direction')
    const channels=f.dof ?? []
    if (f.dof?.length===0 || channels.some(c=>!/^r[xyz]$/.test(c)) || new Set(channels).size!==channels.length)
      throw Error(where+' invalid or duplicate dof')
    defs.set(name,{name,axis,channels,delta:mul(direction,size*scale)})
  }
  if (block || defs.size===1) throw Error('ASF incomplete bonedata')
  // A segment starts at the tip of its parent. Resolve out-of-order declarations.
  const tree=sections.get('hierarchy')
  if (tree[0][0]!=='begin' || tree.at(-1)[0]!=='end') throw Error('ASF hierarchy begin/end')
  const links=new Map()
  for (const [parent,...children] of tree.slice(1,-1)) {
    if (!defs.has(parent) || !children.length) throw Error('ASF invalid parent '+parent)
    for (const child of children) {
      if (!defs.has(child) || child==='root' || links.has(child)) throw Error('ASF invalid or duplicate child '+child)
      links.set(child,parent)
    }
  }
  const nodes=[defs.get('root')], index=new Map([['root',0]])
  while (links.size) {
    const before=links.size
    for (const [child,parent] of links) {
      if (!index.has(parent)) continue
      const node=defs.get(child)
      node.parent=index.get(parent)
      node.offset=nodes[node.parent].delta
      index.set(child,nodes.push(node)-1)
      links.delete(child)
    }
    if (before===links.size) throw Error('ASF hierarchy cycle or disconnected bone '+links.keys().next().value)
  }
  if (nodes.length!==defs.size) throw Error('ASF hierarchy missing bones')
  return {nodes,defs,scale}
}

export function acclaim(asf, amc, hz) {
  const {nodes,defs,scale}=skeleton(asf)
  let width=0
  for (const node of nodes) {
    node.start=width
    width+=node.channels.length
  }
  const frames=[], seen=new Set()
  let firstNumber, id, frame, degrees=false
  function finish() {
    if (!frame) return
    const missing=nodes.find(n=>n.channels.length && !seen.has(n.name))
    if (missing) throw Error('AMC frame '+id+' missing '+missing.name)
    frames.push(frame)
    seen.clear()
  }
  for (const line of lines(amc,'AMC')) {
    if (!frame && /^:fully-specified$/i.test(line)) continue
    if (!frame && /^:degrees$/i.test(line)) { degrees=true; continue }
    if (!degrees) throw Error('AMC expected :DEGREES')
    if (/^\d+$/.test(line)) {
      finish()
      firstNumber ??= +line
      id=+line
      if (!Number.isSafeInteger(id) || id!==firstNumber+frames.length)
        throw Error('AMC frame '+line+' expected '+(firstNumber+frames.length))
      frame=new Float64Array(width)
      continue
    }
    if (!frame) throw Error('AMC expected frame number')
    const [name,...args]=line.toLowerCase().split(/\s+/)
    const node=defs.get(name), where='AMC frame '+id+' '+name
    if (!node?.channels.length || seen.has(name)) throw Error(where+' unknown or duplicate channel row')
    frame.set(values(args,node.channels.length,where,node.channels),node.start)
    seen.add(name)
  }
  finish()
  if (!frames.length) throw Error('AMC no frames')
  return {nodes,frames,scale,hz,fileHz:hz,firstNumber}
}
