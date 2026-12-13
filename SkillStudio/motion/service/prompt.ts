type Side='left'|'right'|'center'
// The offline text encoder is English-only. Translate common *body movement*
// phrases transparently. Callers may show/edit the actual submitted prompt.
function describe(text:string,defaultSide?:Side) {
  const side=/双手|两手|双臂|两臂/.test(text)?'center':/左手|左臂|左掌|左拳/.test(text)?'left':
    /右手|右臂|右掌|右拳/.test(text)?'right':defaultSide??'right'
  const hands=side==='center'?'both hands':'the '+side+' hand'
  const arms=side==='center'?'both arms':'the '+side+' arm'
  const direction=/向左|往左|左侧|左转/.test(text)?'to the left':/向右|往右|右侧|右转/.test(text)?'to the right':
    /往后|向后|后退|退后/.test(text)?'backward':/向前|往前|朝前|前进/.test(text)?'forward':''
  const speed=/缓慢|慢慢|缓缓/.test(text)?'slowly ':/快速|飞快|迅速|急速/.test(text)?'quickly ':''
  const actions:[RegExp,string][]=[
    [/拍手|鼓掌/,'claps hands'],
    [/合十|合掌|合拢|蓄力|聚力|聚气|抱球/,'brings both hands together in front of the chest'],
    [/画圆|划圆|绕圈|画圈|划圈/,'draws a circle with '+hands],
    [/挥手|招手|挥舞|打招呼|摆手|挥动/,'waves with '+hands],
    [/张开|展开|平举|伸展/,'spreads '+arms+' to the side'],
    [/高举|举过|举起|举手|抬手|上举|抬起|举高|高抬|扬起|举到/,'raises '+arms+' overhead'],
    [/交叉|抱胸/,'crosses both arms over the chest'],
    [/放下|垂下/,'lowers '+arms],
    [/指向|指着|手指/,'points '+(direction||'forward')+' with '+hands],
    [/横扫|横挥|横向|横划|横滑|横甩|侧挥|挥臂/,'sweeps '+arms+' across the body'],
    [/砸|拍地|捶地|下压|下劈|下挥/,'swings '+arms+' down toward the ground'],
    [/挥拳|出拳|打拳/,'punches '+(direction||'forward')+' with '+hands],
    [/投掷|扔|抛|丢|投球/,'throws an object '+(direction||'forward')+' with '+hands],
    [/推|出掌|击掌/,'pushes '+(direction||'forward')+' with '+hands],
    [/伸手|伸出|前伸|伸直|施法|释放|发射|甩出/,'extends '+arms+' '+(direction||'forward')],
    [/后空翻/,'does a backflip'],[/前空翻/,'does a front flip'],[/翻滚/,'rolls forward'],
    [/下蹲|蹲下|半蹲|深蹲/,'squats down'],[/跪/,'kneels down'],[/鞠躬|弯腰/,'bends forward'],
    [/起身|站起/,'stands up'],[/坐下/,'sits down'],[/受击|后仰/,'recoils backward'],
    [/转圈|转一圈|旋转|转身|左转|右转|回身/,'turns '+(direction||'around')],
    [/跳舞|舞蹈/,'dances'],[/跳|跃|腾空/,'jumps '+(direction||'up high')],
    [/踢|抬腿/,'kicks '+(direction||'forward')+' with the '+(/左/.test(text)?'left':'right')+' leg'],
    [/跑|冲刺|冲锋/,'runs '+(direction||'forward')],
    [/侧移|闪避|躲闪/,'steps '+(direction||'to the side')],
    [/迈|踏|步/,'takes a step '+(direction||'forward')],
    [/走|后退|前进/,'walks '+(direction||'forward')],
    [/点头/,'nods'],[/摇头/,'shakes the head'],[/望|看/,'looks '+(direction||'around')],
    [/站立|待机|不动/,'stands still'],
  ]
  const found=actions.find(([pattern])=>pattern.test(text))
  if(!found)throw Error('还无法识别这个动作。请尝试「右手画圆」「双手向前推」，或直接输入英文动作。')
  return speed+found[1]
}

export function motionPrompt(text:string, hand?:Side, english?:string) {
  let prompt=english?.trim()||text.trim()
  if(!english?.trim()&&/[\u3400-\u9fff]/.test(prompt)){
    const clauses=prompt.replace(/^(先|首先)/,'').split(/然后|接着|随后|再/).filter(Boolean)
    prompt='a person '+clauses.map(clause=>describe(clause,hand)).join(', then ')
  }
  if(!/^[\x20-\x7e]+$/.test(prompt)||!/[a-z]/i.test(prompt)||prompt.length>280) {
    throw Error('请使用简短的英文动作，最多 280 个字符。')
  }
  return prompt
}
