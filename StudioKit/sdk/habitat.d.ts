import type * as runtime from '../play.mjs'
import type {Camera,Object3D,Scene} from 'three'

type Point={x:number,y:number,z:number}
type Material='grass'|'stone'|'snow'|'sand'|'soil'|'mud'|'ice'|'water'|'wood'
type Response='gust'|'snow'|'ice'|'wet'|'dry'|'dust'|'wave'|'leaves'|'melt'
export type Rule={
  when:'step'|'sprint'|'land'|'cast'|'hit'|'enter'
  on:'any'|Material
  skillId?:string
  effect:Response
  radius:number
  duration:number
  strength:number
}
export type Settings={
  weather?:'auto'|'clear'|'rain'|'snow'|'fog'|'wind'
  surface?:'auto'|Exclude<Material,'wood'|'water'>
  speed?:number
  angle?:number
  volume?:number
  procedural?:boolean
  rules?:Rule[]
  spawn?:{x:number,z:number,yaw:number,worldId:string}|null
}
export interface Stage {
  THREE:typeof import('three')
  scene:Scene
  camera:Camera
  canvas?:HTMLCanvasElement
  surface:(x:number,z:number,previousY?:number)=>{height:number,normal?:Point,material:string,
    water?:number|null,vegetation?:number,friction?:number,ceiling?:number}
  ground:(x:number,z:number,previousY?:number)=>number
  move?:(x:number,z:number,dx:number,dz:number,previousY:number,options:{wade:number,drop:number})=>Point
  sight?:(x:number,z:number,dx:number,dz:number,previousY:number)=>Point
  waterAt?:(x:number,z:number)=>number|null
  obstacles?:Array<{x:number,z:number,low:number,high:number,yaw:number,half:{x:number,z:number}}>
  treeIds?:Set<string>
  vegetationIds?:Set<string>
  wind?:number
}
type Motion=ReturnType<ReturnType<typeof runtime.createLocomotion>['step']>
type Runtime=Pick<typeof runtime,'createResponses'|'createWind'|'createLocomotion'|'createGroundprint'|
  'createField'|'createFoley'|'createCanopy'|'createStance'|'interactionSettings'>
type Pose={actor:{root:Object3D},point:Point&{id:string},action:string}
type Strike=Point&{type:'cast'|'hit',skillId?:string,radius?:number,power?:number}
export interface Habitat {
  readonly config:Settings
  surface:ReturnType<typeof runtime.createResponses>['surface']
  windAt:(x:number,y:number,z:number)=>Point
  beforePose():void
  move(dt:number,player:Point,input:{x:number,z:number,speed:number,jump?:boolean}):Motion
  step(dt:number,poses:Pose[],events?:Strike[],motion?:Motion):{
    frame:number,travel:number,site:ReturnType<Habitat['surface']>,wind:Point,zones:number,
    created:Array<{effect:Response}>,marks:number,prints:number,motion:Motion,wet:number,particles:number
  }
  draw(dt:number):void
  reset(position?:Point):void
  configure(settings:Settings,position?:Point):void
  unlock():Promise<unknown>
  pause(enabled:boolean):void
  dispose():void
}
export function createHabitat(stage:Stage,sdk:Runtime,settings?:Settings):Habitat
export function createPanel(host:{
  skills?:{id:string,name?:string}[]
  read:()=>Settings
  preview:(config:Settings)=>void
  place:()=>NonNullable<Settings['spawn']>
  leave:()=>void
}):{open():void,close():void,dispose():void}
