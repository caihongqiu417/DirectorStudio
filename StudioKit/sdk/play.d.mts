import type {Skill, Point} from './skill/sdk/model.js'

export type JSONInput = string | object | ArrayBuffer | Uint8Array | Blob
export interface PlayOptions {
  skill?: JSONInput
  npc?: JSONInput
  physics?: JSONInput
  timeline?: JSONInput
  wasm?: URL | string | ArrayBuffer | Uint8Array | Blob
  canMove?: (from:Point,to:Point,id:string)=>boolean | Point
  canHit?: (from:Point,to:Point,id:string|null)=>boolean
}
export interface PlayActor extends Point {
  id: string
  height?: number
  radius?: number
  immune?: boolean
  team?: number
}
export interface PlayShot extends Point {
  id:string
  skillId:string
  trail:Point[]
  tail:boolean
  progress:number
  color:string
  accent:string
  radius:number
  size:number
}
export interface PlayHit extends Point {
  id:string
  skillId:string
  shot:number
  time:number
  color:string
  accent:string
  impulse:number
  effect:Skill['effect']
  effectDuration:number
  secondary:boolean
}
export interface PlayInput {
  player: Point & {id?:string}
  targets: PlayActor[]
  direction?: {x:number;z:number;y?:number}
  cast?: string | null
}
export type PlayCondition='start'|'release'|'contact'|'miss'|'active'|'finish'
export type PlayOutcome=PlayCondition|'hit'|{hit:boolean;active?:boolean}
export interface PlayTrigger {
  skillId:string
  serial:number
  when:PlayCondition
  time:number
}
export interface PlayLink {
  id:string
  delay:number
  when:PlayCondition
  passive:boolean
}
export interface PlayFrame {
  player:PlayInput['player']
  targets:Array<PlayActor & {vx?:number;vz?:number;blocked?:boolean}>
  shots:PlayShot[]
  hits:PlayHit[]
  triggers:PlayTrigger[]
  cooldown:number
  castId:string|null
  elapsed:number
  duration:number
}
export interface PlayRuntime {
  cast: Array<{id:string;name:string}>
  skills:Array<Skill & {reach:number;effectDuration:number}>
  physics:{mass:number;damping:number;label:string}
  nextSkill(id:string,outcome:PlayOutcome):PlayLink|null
  step(dt:number,input:PlayInput):PlayFrame
  reset():void
  dispose():void
}
export declare function createPlayRuntime(options?:PlayOptions):Promise<PlayRuntime>
export {createLocomotion} from './physics/actors/locomotion/index.mjs'
export {createStance} from './physics/actors/stance/index.mjs'
export {createWind} from './physics/environment/wind/index.mjs'
export {createField} from './physics/environment/field/index.mjs'
export {createFoley} from './physics/environment/foley/index.mjs'
export {createGroundprint} from './physics/environment/groundprint/index.mjs'
export {createCanopy} from './physics/environment/canopy/index.mjs'
export {createResponses,interactionSettings,contactMaterial} from './physics/environment/response/index.mjs'
