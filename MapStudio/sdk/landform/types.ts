import { z } from 'zod'
import { defaultGradeLimit, loop, nodeSchema, walker, xz, xyz, type XYZ, type XZ, type Op } from '../index.js'

/** Horizontal coordinates are world X,Z in metres. XYZ samples also guide
 * deck height selection. Never project an endpoint to a different storey. */
export const intentSchema=z.strictObject({
  stroke:z.union([z.array(xz).min(2).max(4096),z.array(xyz).min(2).max(4096)]),
  selection:loop.optional(),
  replaceId:nodeSchema.shape.id.optional(),
  width:z.number().positive().max(5000).optional(),
  name:z.string().trim().min(1).max(256).optional(),
  preference:z.enum(['short','gentle','preserve','stroke']).default('stroke'),
})
const positive=z.number().positive()
const cap=z.number().nonnegative()
/** Incline is rise / horizontal run (0.1 = 10%). Costs only rank proposals.
 * Locked items, channels, doorways and selection containment are mandatory. */
export const constraintsSchema=z.strictObject({
  maxGrade:cap.max(1).default(defaultGradeLimit),
  radius:positive.default(walker.radius), height:positive.default(walker.height),
  step:cap.default(walker.step), drop:cap.default(walker.drop),
  allowBridge:z.boolean().default(true),
  maxLengthM:cap.optional(), maxDeviationM:cap.optional(), maxHeightErrorM:cap.optional(),
  maxEarthM3:cap.optional(), maxAreaM2:cap.optional(),
  maxCutM:cap.optional(),maxFillM:cap.optional(),
  avoid:z.array(loop).max(128).default([]),
  soft:z.strictObject({distance:cap,grade:cap,earth:cap,ink:cap}).partial().default({}),
})
export type TerrainIntent=z.input<typeof intentSchema>
export type TerrainConstraints=z.input<typeof constraintsSchema>
export type Rules=z.output<typeof constraintsSchema>
export type Intent=z.output<typeof intentSchema>
export type Alignment={
  points:XZ[], curve:number, kind:'follow'|'grade'|'switchback'|'bridge', limit?:number
}
export type Earthwork={
  cutM3:number,fillM3:number,areaM2:number,cutM:number,fillM:number,
  bounds:[XZ,XZ]|null,pitchM:number
}
export type RouteIssue={reason:string,message:string,at?:XYZ,blocker?:string,kind?:Alignment['kind']}
export type TerrainRoute={
  roadId:string, kind:Alignment['kind'], label:string, badges:string[], ops:Op[],
  points:XYZ[], lengthM:number, maxGrade:number, widthM:number, headroomM:number|null,
  earth:Earthwork, deviationM:number, heightErrorM:number|null,
  forwardErrorM:number, reverseErrorM:number, score:number
}
export type Adjustment={
  message:string, constraints:TerrainConstraints, intent:Partial<TerrainIntent>, preview:TerrainRoute
}
export type RouteResult={candidates:TerrainRoute[],issues:RouteIssue[],adjustments:Adjustment[]}
export class Blocked extends Error {
  constructor(readonly reason:string,message:string,readonly at?:XYZ,readonly blocker?:string){super(message)}
}
