import {optionsSchema, scoreSchema, type Diagnostic} from './schema.js'
import {timeline, type Take} from './timeline.js'
import {link} from './validate.js'
import {schedule} from './schedule.js'
export * from './schema.js'
export type { Take } from './timeline.js'

/** 两个入口均只接受数据。任何错误都返回空表，不暴露部分执行的结果。 */
export function compileScore(raw:unknown,options:unknown={}):Take {
  const result=scoreSchema.safeParse(raw), opts=optionsSchema.safeParse(options)
  if(!result.success||!opts.success){
    const issues=[...result.error?.issues??[],...opts.error?.issues??[]]
    return timeline(0,issues.slice(0,32).map(i=>({
      severity:'error',code:'schema',message:i.path.join('.')+' '+i.message
    })),[],0)
  }
  const graph=result.data
  const linked=link(graph,opts.data)
  const diagnostics:Diagnostic[]=linked.diagnostics
  if(!diagnostics.some(d=>d.severity==='error')){
    const {events,end}=schedule(graph,opts.data,linked)
    if(!diagnostics.some(d=>d.severity==='error'))return timeline(graph.fps,diagnostics,events,end)
  }
  return timeline(graph.fps,diagnostics,[],0)
}
