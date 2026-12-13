/** 米、秒、弧度。右手坐标系，Y 向上。角色位置取两脚之间的地面点。 */
export interface Point { x:number; y:number; z:number }
export interface CameraKey {at:number;eye:Point;focus:Point}
export interface Entity { id:number; team:number; pos:Point; velocity:Point; radius:number; height:number; immune:boolean }
export interface Form {
  symmetry:'pair'|'radial'|'spiral'
  blade:'feather'|'petal'|'plate'|'spike'
  core:'sphere'|'facet'|'empty'
  count:number; layers:number; width:number; curve:number; sweep:number; spin:number; flutter:number
}
export interface Skill {
  /** chain 是起势后可以接下一段动作的秒数，实际值限制在出手和收势之间。 */
  melee?:{kind:'basic'|'heavy'|'rising'|'empowered'|'sweep';chain:number}
  /** Performance only. Neither multiplier changes reach, targeting or authored seconds. */
  expression?:{amplitude:number;weight:number;shade:'light'|'ink';step?:'auto'|'stay'|'left'|'right';stride?:number}
  zone?:Point
  spin?:number;propScale?:number;showRange?:boolean
  id:string; name:string
  /** 未设置时空手，沿用 path 指定的飞行轨迹。 */
  prop?:'none'|'staff'|'fan'|'blade'
  pattern?:'flight'|'sweep'|'field'
  cameraKeys?:CameraKey[]
  look?:{charge?:string;trail?:string;impact?:string;burst?:'bloom'|'wave'|'spiral'|'shards'}
  link?:{next:string;when:'contact'|'finish'|'miss'|'active'|'release';wait:number;passive:boolean}
  action:'cast'|'gather'|'sweep'|'leap'
  animation?:{source:string;index:number;start:number;end:number;speed:number}
  hand:'left'|'right'|'center'
  power:number
  release:number
  recovery:number
  target:'enemy'|'ally'|'self'|'ground'
  sort:'nearest'|'farthest'|'cluster'
  range:number
  count:number
  interval:number
  path:'line'|'arc'|'home'|'return'|'orbit'
  bend:number
  lift:number
  speed:number
  radius:number
  area:number
  effect:'freeze'|'slow'|'root'|'silence'|'haste'|'none'
  duration:number; stacks:number
  shape:'wing'|'crystal'|'orb'|'ring'|'custom'
  form?:Form
  color:string; accent:string
  size:number; trail:number; density:number; glow:number
  charge:boolean; body:boolean; tail:boolean; impact:boolean; status:boolean
  sound:'glass'|'wind'|'pulse'|'off'
  volume:number; camera:'still'|'push'|'shake'
  cooldown:number; mark:string
}
export interface Shot {
  id:number; target:number; pos:Point; trail:Point[]; progress:number
}
export interface Contact { shot:number; target:number; pos:Point; time:number; immune:boolean; secondary?:boolean }
export interface Status { target:number; effect:Skill['effect']; stacks:number; active:boolean; start:number; end:number }
export interface Frame {
  shots:Shot[]; tails?:Shot[]; contacts:Contact[]; statuses:Status[]
  motion?:{target:number;pos:Point;velocity:Point;distance:number}[]
}
