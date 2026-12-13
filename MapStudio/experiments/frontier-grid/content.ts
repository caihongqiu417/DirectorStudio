import type {Board} from './grid.js'

// 作品和笔刷只提供数据。造型的尺寸、配色、分件在独立的模型库中定义。
export const title='岬湾 · 三渡之约'
export const story='为换取北麓的星砂和南岸的麦种，两座城合建了中桥。风季将至，若桥面断开，货队得走北面的石隘或南侧旧栈桥。'
export const coast=[
'      ff^^          ^    ',
'    fy^^^ff^^     f^^^f  ',
'  .yf^*ff.^^^^^f.f*^^^f  ',
's ff..:...^^^....yyf^^f  ',
'  y..t######+#######:ff  ',
'  ..%#f.f..: ^f..y.t.y.. ',
'  .y.#.yfff: :.f.f.#.%f. ',
' .fy.#.%fy.   yf.*.#.yy s',
' .f.A#######=#######B.f. ',
'  .yy#.*.f.  yy.f..#.ff. ',
's .f.#.yf..  :fy.f.#..y  ',
'  ^f.t###f.  .%f.##t.%.. ',
'  ^^f...#y.  *f..#.y..f  ',
'   ^^fy.####=#####yf.f   ',
'   ^f*f.%.y  ..ff^^f     ',
'    ^^ff..    f^^^f   s  ',
'      y        ^f        '
].map(row=>row.replaceAll(' ','_'))
export const strokes=[
 {name:'两岸成形',from:'.:fyt*%AB#^+',to:'.',keep:':'},
 {name:'抬起山脊',from:'^+:',keep:'^:',to:'^'},
 {name:'种下林带',from:'fy'},
 {name:'建城与采集',from:'t*%AB'},
 {name:'铺驿道',from:'#'},
 {name:'开隘架桥',from:'+=s'}
]
export const brushes=[
 {name:'针叶林带',rows:['_f_','fff','_f_']},
 {name:'麦田村落',rows:['.y.','%t#','.%y']},
 {name:'山间矿区',rows:['^^f','^*.','f#.']}
]
export function example(geometry:Board['kind']='hex',metres=6):Board{
 return {kind:geometry,metres,rows:[...coast]}
}
export const colors={
 sea:0x13517a,shoal:0x1d949f,foam:0x9fe6dc,cliff:0x726955,sand:0xeabe7e,
 meadow:0xa6c456,grass:0x81ac4b,forest:0x548f57,grove:0xcdad47,cloud:0xfff1ca,
 stone:0x708398,slate:0x3d5367,ice:0xedf9ff,wall:0xffebbc,wood:0x72432f,
 copper:0xc76235,road:0xeabe71,wheat:0xffbb32,teal:0x0d819b,scarlet:0xe53723,
}
