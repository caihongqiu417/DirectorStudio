/**
 * Source of truth for both the authoring SDK and the exchange schema.
 * Metres, right handed, Y up. Pairs are always X/Z. Angles are degrees.
 * A node's origin is its footprint centre, not its bounding-box centre.
 */
import { z } from 'zod'

const str = z.string().max(256)
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,96}$/).refine(v => !['constructor','prototype','__proto__'].includes(v))
const scalar = z.number().min(-100000).max(100000)
const size = z.number().min(0.005).max(5000)
const unit = z.number().min(0).max(1)
const color = z.string().regex(/^#[\da-fA-F]{6}$/)
export const xz = z.tuple([scalar, scalar])
export const xyz = z.tuple([scalar, scalar, scalar])
export type XZ = z.infer<typeof xz>
export type XYZ = z.infer<typeof xyz>
export const path = z.array(xz).min(2).max(1024)
export const loop = z.array(xz).min(3).max(1024)
export const surfaceIds = [
  'meadow','soil','dirt','rock','slate','gravel','sand','moss','paving','stone','ashlar',
  'plaster','vermillion','wood','board','roof','terracotta','brick','metal','rust',
  'cement','asphalt','tile','bark','brickwork','concrete','mud','bronze','glass','canvas',
] as const
export const surface = z.enum(surfaceIds)
export type Surface = z.infer<typeof surface>

export const terrainSchema = z.strictObject({
  // Files without this field keep their original height field on reload.
  profile: z.enum(['legacy','weathered']).default('legacy'),
  // Historical placements are relative to the wall-only grading surface.
  // Never move them implicitly when reading an older project.
  gradeEntries:z.boolean().optional(),
  span: z.number().min(12).max(4096).default(120),
  form: z.enum(['plane','hills','valley','ridge','island','shore','basin','dunes']).default('plane'),
  relief: z.number().min(0).max(500).default(0),
  frequency: z.number().min(0.1).max(12).default(1),
  bearing: scalar.default(0),
  water: scalar.nullable().default(null),
  ground: surface.default('meadow'),
  steep: surface.default('rock'),
  high: surface.default('soil'),
  cover: unit.default(0),
})
export const skySchema = z.strictObject({
  hour: z.number().min(0).max(24).default(16.7),
  azimuth: scalar.default(52),
  haze: unit.default(0.28),
  cloud: unit.default(0.25),
  wind: unit.default(0.3),
  wet: unit.default(0),
  exposure: z.number().min(-4).max(4).default(0),
  warmth: z.number().min(-1).max(1).default(0),
  season: z.enum(['spring','summer','autumn','winter']).default('summer'),
  sun: z.number().min(0).max(5).default(1),
})
export type Terrain = z.infer<typeof terrainSchema>
export type Sky = z.infer<typeof skySchema>

export const buildingSchema = z.strictObject({
  kind: z.literal('building'),
  entry:z.enum(['closed','front','through']).default('closed'),
  width: size.default(7), depth: size.default(6),
  floors: z.number().int().min(1).max(80).default(1),
  floorHeight: z.number().min(1.8).max(18).default(3.1),
  roof: z.enum(['hip','gable','swept','flat','spire','terrace','open']).default('gable'),
  frame: z.enum(['timber','arch','beam','glass','colonnade','ruin','portal']).default('timber'),
  porch: z.number().min(0).max(5).default(0.35),
  wall: surface.default('plaster'), trim: surface.default('wood'),
  tiles: surface.default('roof'),
  glow: unit.default(0.6),
  detail: unit.default(0.6),
  stepped: unit.default(0),
})
/** Rise/run used only when an author opts into road grading. */
export const defaultGradeLimit=.18
export const pathSchema = z.strictObject({
  kind: z.literal('path'),
  // Local control points. The same evaluated curve drives the mesh and attachments.
  points: path, width: size.default(3.2),
  // Optional final control point driven by a building. Persist its resolved
  // local coordinates as well, so mesh consumers need no constraint solver.
  door:z.strictObject({building:id,side:z.enum(['front','back'])}).optional(),
  use: z.enum(['road','bridge','river','fence','wall','stairs','rail']).default('road'),
  surface: surface.default('paving'), height: scalar.default(0),
  curve: unit.default(0.65),
  border: z.boolean().default(true),
  // Rise divided by horizontal run. An absent limit follows the source
  // terrain exactly, including all legacy projects and manual height offsets.
  gradeLimit: z.number().min(.02).max(1).optional(),
})
export const objectSchema = z.strictObject({
  kind: z.literal('prop'), asset: id, height: size.optional(),
  solid: z.boolean().default(true),
  variant: z.number().int().nonnegative().optional(),
})
// Local density mask. abundance is a retention fraction, clump controls
// the scale of the broad patches in metres. Absent on legacy scatters.
export const plantDefaults=Object.freeze({abundance:.82,clump:3})
export const groveSchema=z.strictObject({
  abundance:unit.default(plantDefaults.abundance),clump:z.number().min(.25).max(80).default(plantDefaults.clump),
})
export const scatterSchema = z.strictObject({
  kind: z.literal('scatter'), area: loop, assets: z.array(id).min(1).max(16),
  // A deliberate pick in the catalogue fixes one complete static variant.
  // Omission keeps the original per-sample selection and spacing.
  variant:z.number().int().nonnegative().optional(),
  // Density is a target per hundred square metres before exclusions.
  density: z.number().min(0.001).max(4000).default(3),
  spacing: z.number().min(0.05).max(50).default(1.8),
  minScale: z.number().min(0.02).max(40).default(0.65),
  maxScale: z.number().min(0.02).max(40).default(1.3),
  maxSlope: z.number().min(0).max(90).default(46),
  avoidRoads: z.boolean().default(true),
  seed: z.number().int().default(1),
  grove:groveSchema.optional(),
  excluded: z.array(z.number().int().nonnegative()).max(50000).default([]),
})
export const patchSchema = z.strictObject({
  kind: z.literal('patch'), area: loop,
  mode: z.enum(['raise','level','paint','clear','water','protect']).default('raise'),
  surface: surface.default('soil'), amount: scalar.default(1),
  fade: z.number().min(0).max(1000).default(1.8),
})
export const shapeSchema = z.strictObject({
  kind: z.literal('shape'), shape: z.enum(['box','cylinder','sphere','extrusion','cone','arch','ring']).default('box'),
  // Opt-in horizontal box tops. Omission preserves existing obstacle semantics.
  walkable:z.boolean().optional(),
  width: size.default(2), depth: size.default(2), height: size.default(2), area: loop.optional(),
  surface: surface.default('stone'),
})
export const lightSchema = z.strictObject({
  kind: z.literal('light'), type: z.enum(['point','spot']).default('point'),
  power: z.number().min(0).max(200000).default(55), distance: size.default(12),
  color: color.default('#ffbd73'), cone: z.number().min(2).max(175).default(60),
})
export const bodySchema = z.discriminatedUnion('kind',[
  buildingSchema, pathSchema, objectSchema, scatterSchema, patchSchema, shapeSchema, lightSchema,
])
export type Body = z.infer<typeof bodySchema>
export type BodyInput = z.input<typeof bodySchema>
export type Building = z.infer<typeof buildingSchema>
export type Route = z.infer<typeof pathSchema>
export type Scatter = z.infer<typeof scatterSchema>
export type Patch = z.infer<typeof patchSchema>
export type Prop = z.infer<typeof objectSchema>
export type Shape = z.infer<typeof shapeSchema>
export type Light = z.infer<typeof lightSchema>

export const nodeSchema = z.strictObject({
  id, name: str.min(1), group: str.default(''), note: str.default(''),
  body: bodySchema, locked: z.boolean().default(false), visible: z.boolean().default(true),
  position: xyz.default([0,0,0]), rotation: xyz.default([0,0,0]),
  scale: z.tuple([size,size,size]).default([1,1,1]),
  // If anchored, position is a world-axis offset from the evaluated point along the path.
  anchor: z.strictObject({ path: id, t: unit, side: scalar, face: z.boolean().default(true) }).optional(),
  // A supported prop stores position in the parent's nominal, unscaled
  // metre frame and yaw relative to it. Its own dimensions stay independent.
  rest:id.optional(),
  snap: z.enum(['surface','absolute']).default('surface'),
  tint: color.default('#ffffff'),
})
export type Node = z.infer<typeof nodeSchema>
export type NewNode = z.input<typeof nodeSchema>

const blobKey = z.string().regex(/^[a-f0-9]{64}$/)
/** Static model in its centred, unit-height frame. X and Z are full spans.
 * The support plane is Y=0, the top Y=1. Hardware may extend below zero.
 * Store ratios so changing the height never needs to rescale these fields. */
export const propBoundsSchema=z.strictObject({
  width:z.number().nonnegative().max(2e6),
  depth:z.number().nonnegative().max(2e6),
  low:z.number().min(-2e6).lt(1),
}).refine(b=>b.width+b.depth>0,'模型底面尺寸无效。')
export type PropBounds=z.infer<typeof propBoundsSchema>
// Axis-aligned, exposed rectangles in the same unit-height frame as PropBounds.
export const restSurfaceSchema=z.strictObject({center:xyz,width:z.number().positive(),depth:z.number().positive()})
export type RestSurface=z.infer<typeof restSurfaceSchema>
export const assetSchema = z.strictObject({
  id, name: str.min(1), hash: blobKey, height: size, radius: size, source: str, license: str,
  bounds:propBoundsSchema.optional(),
  // Verified through-opening centred on X, from Y=0 through the full Z span.
  // Both clear dimensions are divided by model height, as in propBounds.
  portal:z.strictObject({width:z.number().positive().lt(2e6),height:z.number().positive().lt(1)}).optional(),
  tops:z.array(restSurfaceSchema).max(128).optional(),
  tags: z.array(str).max(32).default([]),
}).refine(a=>!a.portal||!!a.bounds&&a.portal.width<a.bounds.width,
  {path:['portal'],message:'门洞需要已测量的模型边界，净宽必须小于模型面宽。'})
export type Asset = z.infer<typeof assetSchema>
export const viewSchema = z.strictObject({
  eye: xyz, target: xyz, fov: z.number().min(10).max(120), aspect: size,
  ortho: size.optional(),
})
export type View = z.infer<typeof viewSchema>

export const boardSchema = z.strictObject({
  id, name: str, hash: blobKey, width: z.number().int().positive(), height: z.number().int().positive(),
  role: z.enum(['style','plan','view','asset']), angle: str.default(''), camera: viewSchema.optional(),
  // Two landmarks solve the plan's rotation, scale and translation in X/Z.
  pins: z.array(z.strictObject({ uv:xz, at:xz })).max(2).default([]),
})
export type Board = z.infer<typeof boardSchema>
export const worldSchema = z.strictObject({
  format: z.literal('zaojing/world@1').default('zaojing/world@1'),
  id, title: str.min(1).default('未命名场景'), story: z.string().max(2048).default(''),
  seed: z.number().int().min(0).max(0xffffffff).default(347),
  terrain: terrainSchema.default(terrainSchema.parse({})),
  sky: skySchema.default(skySchema.parse({})),
  nodes: z.array(nodeSchema).max(50000).default([]),
  assets: z.array(assetSchema).max(2000).default([]),
  boards: z.array(boardSchema).max(128).default([]),
  cameras: z.array(z.strictObject({ name:str, view:viewSchema })).max(128).default([]),
})
export type World = z.infer<typeof worldSchema>
export type WorldHeader = Pick<World,'title'|'story'|'seed'|'cameras'>

export function blank(title = '未命名场景', seed = 347, id = makeId('map')): World {
  return worldSchema.parse({ id, title, seed, terrain:{profile:'weathered',gradeEntries:true} })
}

export function makeId(prefix: string): string {
  return prefix + '_' + globalThis.crypto.randomUUID().replaceAll('-', '').slice(0,16)
}
