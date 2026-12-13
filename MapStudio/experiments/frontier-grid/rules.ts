import type {GridRules} from './grid.js'
// 每跨一格按两端行动点的均值结算。clear 是通道净宽与中心距的比
export const rules:GridRules={
 s:{name:'帆船',color:'#ede8c9',cost:0},
 _: {name:'水面',color:'#247b9c',cost:0},
 '.':{name:'草甸',color:'#a3ba63',cost:2},
 ':':{name:'高台',color:'#bc994d',cost:3},
 f:{name:'松林',color:'#347965',cost:4},
 y:{name:'秋林',color:'#dd8836',cost:3},
 '^':{name:'雪峰',color:'#a0b4c9',cost:0},
 '#':{name:'驿道',color:'#f3da92',cost:1},
 '=':{name:'横桥',color:'#a8613a',cost:1,horizontal:true,clear:.26},
 L:{name:'赤方控桥',color:'#ff6843',cost:1,horizontal:true,clear:.26,owner:'start'},
 R:{name:'青方控桥',color:'#2db8d9',cost:1,horizontal:true,clear:.26,owner:'goal'},
 '+':{name:'山隘',color:'#80989d',cost:2,horizontal:true,clear:.22},
 '*':{name:'星砂矿',color:'#53e5ea',cost:2,role:'resource'},
 '%':{name:'麦场',color:'#ffc840',cost:2,role:'resource'},
 t:{name:'村镇',color:'#ef9069',cost:1},
 A:{name:'赤城',color:'#f14b38',cost:1,role:'start'},
 B:{name:'青城',color:'#31a4d4',cost:1,role:'goal'}
}
export const defaultProfile={width:1.2,points:19}
