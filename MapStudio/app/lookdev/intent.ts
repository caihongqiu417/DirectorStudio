import { clamp, type Sky } from '../../sdk/index.js'

// Estimate a lighting suggestion once, from a small, unpremultiplied sRGB
// reference. No view-dependent auto-exposure when the player turns around.
function imageLight(rgba:Uint8ClampedArray):Partial<Sky> {
  if(rgba.length%4)throw Error('参考图需要完整的 RGBA 像素。')
  const histogram=new Float64Array(256),redBlue=new Float64Array(256)
  let mass=0
  for(let i=0;i<rgba.length;i+=4){
    const r=rgba[i],g=rgba[i+1],b=rgba[i+2],weight=rgba[i+3]
    const y=Math.round(.2126*r+.7152*g+.0722*b)
    histogram[y]+=weight
    redBlue[y]+=weight*(r-b)
    mass+=weight
  }
  if(!mass)throw Error('参考图没有可见像素，请换一张图。')
  function percentile(fraction:number){
    let sum=0
    for(let i=0;i<256;i++)if((sum+=histogram[i])>=mass*fraction)return i
    return 255
  }
  const low=percentile(.1),mid=percentile(.5),high=percentile(.9)
  // Keep black borders and tiny specular points out of the colour estimate.
  // Give the lit group more say than pigments in the deepest shadows.
  let chroma=0,weight=0
  for(let y=low;y<=high;y++){
    const gain=y>=mid?2:1
    chroma+=gain*redBlue[y]
    weight+=gain*histogram[y]
  }
  // Bounded artistic controls. The reference is display-referred, so neither
  // the EV estimate nor the interdecile range is a physical light reading.
  const result:Partial<Sky>={
    exposure:clamp(((low+2*mid+high)/4-128)/96,-1,1),
    warmth:clamp(chroma/(weight*96),-1,1)
  }
  // A swatch carries no reliable information about atmospheric contrast.
  if(high-low>=16){
    const contrast=(high-low)/255
    result.sun=.65+.8*contrast
    result.haze=.48-.4*contrast
  }
  return result
}

type Dial=Exclude<keyof Sky,'season'|'azimuth'>
const dials:Dial[]=['hour','exposure','warmth','sun','haze','cloud','wind','wet']
const dusk=/夕阳|落日|日落|黄昏|傍晚|晚霞/
const shade=/树下|树荫|树阴|林下|阴影|背阴|暗部|阴面|阴处|阴暗处/
const highlight=/高光|亮部|天空|太阳|过曝|洗白|发白/

/** Local, composable light controls. The caller owns Session.propose and the
 * choice to accept or discard. Text refines the image, locks keep original
 * project values. Only return changed sky fields, never image data. */
export function mood(sky:Sky,text:string,pixels?:Uint8ClampedArray):Partial<Sky>{
  const next={...sky,...(pixels?imageLight(pixels):{})}
  const fixed=new Set<Dial>()
  let protect=false,readable=false
  const clauses=text.normalize('NFKC').replace(/[ \t]+/g,'').split(/[,、。!;\n]|但是?|不过|同时|并且|而且/)
  for(const part of clauses){
    if(!part)continue
    const keep=/不动|不变|不改|不调|保留|维持|保持|照旧|不要|(?<!特)别|勿|不让|避免|保护/.test(part)
    const seeDetail=/看清|看得清|看见|清楚|可辨|细节|提亮|亮(点|一|些)|清晰/.test(part)
    if(shade.test(part)&&(keep?/暗(?!部)|黑/.test(part):seeDetail)){
      readable=true
      continue
    }
    if(keep){
      if(dusk.test(part)||highlight.test(part))protect=true
      if(dusk.test(part)||/时段|时间|时刻/.test(part))fixed.add('hour')
      if(dusk.test(part)||/色温|冷|暖|色调/.test(part))fixed.add('warmth')
      if(/风/.test(part))fixed.add('wind')
      if(/云/.test(part))fixed.add('cloud')
      if(/雾/.test(part))fixed.add('haze')
      if(/湿|干/.test(part))fixed.add('wet')
      if(/主光|阳光|日照/.test(part))fixed.add('sun')
      if(/亮度|曝光/.test(part))fixed.add('exposure')
      continue
    }

    const step=/稍|略|微微/.test(part)?.5:/明显|大幅|很|特别/.test(part)?1.6:1
    // Hours are local scene time, EV is a log2 gain. Other controls are
    // dimensionless factors following skySchema, including wind and wetness.
    if(dusk.test(part))next.hour=17.35
    else if(/清晨|早晨|晨光|黎明|日出|朝阳/.test(part))next.hour=6.7
    else if(/正午|中午/.test(part))next.hour=12
    else if(/深夜|夜晚|夜里|夜色/.test(part))next.hour=22
    if(/晴|少云|云散/.test(part))next.cloud=.1
    else if(/阴天|阴沉|乌云|雨天/.test(part))next.cloud=.86
    else if(/多云/.test(part))next.cloud=.58
    if(/雨后|湿润|湿漉|潮湿|雨天/.test(part))next.wet=.78
    if(/干燥|晒干/.test(part))next.wet=0
    if(/无风|停风|风停|静风/.test(part))next.wind=0
    else if(/微风|轻风/.test(part))next.wind=.16
    else if(/狂风|大风|强风/.test(part))next.wind=.9
    else if(/风[速力势]?[更再]?(大|强|猛|快|加|增)|增强风/.test(part))next.wind+=.25*step
    else if(/风[速力势]?[更再]?(小|弱|轻|缓|慢|减)|减弱风/.test(part))next.wind-=.25*step
    if(/无雾|去雾|雾散|清透|通透/.test(part))next.haze=0
    else if(/薄雾|轻雾|淡雾/.test(part))next.haze=.32
    else if(/大雾|浓雾|雾蒙蒙/.test(part))next.haze=.8
    else if(/雾气?[更再]?(大|浓|多|重|厚)|加.*雾/.test(part))next.haze+=.2*step
    else if(/雾气?[更再]?(小|淡|少|薄|轻)|减.*雾/.test(part))next.haze-=.2*step
    if(/暖|金色|金黄/.test(part))next.warmth+=.32*step
    else if(/冷|偏蓝|清凉/.test(part))next.warmth-=.32*step
    if(/主光|日照|阳光|光比/.test(part)){
      if(/强|大|硬|足/.test(part))next.sun+=.25*step
      else if(/弱|小|柔|软/.test(part))next.sun-=.25*step
    }
    const ev=part.match(/曝光(设为|调到)?([+-]?\d+(?:\.\d+)?)/)
    if(ev)next.exposure=(ev[1]?0:next.exposure)+Number(ev[2])
    else if(/提亮|明亮|亮(一|些|点|度提高)|增加曝光|曝光提高/.test(part))next.exposure+=.36*step
    else if(/压暗|昏暗|暗(一|些|点)|降低曝光|曝光降低/.test(part))next.exposure-=.36*step
  }

  // Raising exposure also raises the key. Cancel its extra EV to lift the
  // indirect contribution without multiplying the sunlit side a second time.
  if(readable)next.exposure=Math.max(next.exposure,sky.exposure+.32)
  next.exposure=fixed.has('exposure')?sky.exposure:clamp(next.exposure,-4,4)
  if(protect||readable)next.sun=Math.min(next.sun,sky.sun*2**Math.min(0,sky.exposure-next.exposure))
  next.warmth=clamp(next.warmth,-1,1)
  next.sun=clamp(next.sun,0,5)
  for(const key of ['haze','cloud','wind','wet'] as const)next[key]=clamp(next[key])
  const patch:Partial<Sky>={}
  for(const key of dials){
    if(fixed.has(key)||next[key]===sky[key])continue
    const value=Math.round(next[key]*10000)/10000
    if(value!==sky[key])patch[key]=value
  }
  if(!Object.keys(patch).length)throw Error('没有可预览的变化。试试调整风、明暗、冷暖、雾气或换一张参考图。')
  return patch
}
