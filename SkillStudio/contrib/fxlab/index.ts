import * as T from 'three'
import type {Frame,Skill,Point} from '../../sdk/model.js'
import {Brush} from './brush.js'

import {charge,region,flight,impact,status,rangeCue} from './performance.js'

export interface ArtLayer {
  skill:Skill
  time:number
  center:Point
  yaw:number
  hand:Point
  frame:Frame
  aim:Point
  direction?:number
  /** Opt in only for hosts without a Windup renderer. */
  includeRange?:boolean
}
class Performance {
  readonly root=new T.Group()
  private charge=new Brush('charge')
  private body=new Brush('body')
  private tail=new Brush('trail')
  private impact=new Brush('impact')
  private status=new Brush('status')
  private parts=[this.charge,this.body,this.tail,this.impact,this.status]
  constructor(){
    this.root.name='FxLab/Cast'
    this.root.add(...this.parts.map(b=>b.mesh))
  }
  sample(layer:ArtLayer){
    const {skill:s,time:t,frame}=layer,dt=t-s.release
    this.root.visible=t>=0
    for(const b of this.parts)b.begin()
    if(t>=0){
      if(layer.includeRange)rangeCue(layer,this.charge)
      if(s.charge&&dt<.16)charge(layer,this.charge)
      const local=s.pattern==='field'||s.pattern==='sweep'
      if(local)region(layer,this.body,this.tail)
      else {
        for(const shot of frame.shots)flight(layer,shot,this.tail,this.body)
        for(const shot of frame.tails??[])flight(layer,shot,this.tail)
      }
      if(s.impact)impact(layer,this.impact,local)
      if(s.status)status(layer,this.status)
    }
    for(const b of this.parts)b.end(s,t)
  }
  dispose(){
    for(const b of this.parts)b.dispose()
    this.root.removeFromParent()
  }
}

/** Inputs are world-space snapshots. Time is local to each cast, in seconds. */
export class ArtLayers {
  readonly root=new T.Group()
  private casts:Performance[]=[]
  constructor(scene:T.Scene){
    this.root.name='SkillStudio/FxLab'
    scene.add(this.root)
    this.root.visible=false
  }
  update(layers:ArtLayer[]){
    this.root.visible=layers.length>0
    for(let i=0;i<layers.length;i++){
      if(!this.casts[i]){
        const cast=new Performance()
        this.casts.push(cast)
        this.root.add(cast.root)
      }
      this.casts[i].sample(layers[i])
    }
    for(let i=layers.length;i<this.casts.length;i++)this.casts[i].root.visible=false
  }
  get pickables(){
    return this.root.visible?this.casts.filter(c=>c.root.visible).flatMap(c=>c.root.children.filter(m=>m.visible)):[]
  }
  dispose(){
    for(const c of this.casts)c.dispose()
    this.casts=[]
    this.root.removeFromParent()
  }
}
