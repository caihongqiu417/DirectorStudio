import assert from 'node:assert/strict'
import test from 'node:test'
import {parseSlots, type SlotRole} from './index.js'

const settings:[string,...[SlotRole,string][]][]=[
  ['普攻用普攻，技能用上挑击飞，大招用重击接横扫',
    ['basic','普攻'],['skill','上挑击飞'],['ultimate','重击接横扫']],
  ['把大招换成穿身再回到原地',['ultimate','穿身再回到原地']],
  ['请把 普通技能 改为 上挑，落地再接强化普攻。',['skill','上挑，落地再接强化普攻']],
  ['普攻用突进，命中后加盾，落空后回身，再把大招改成星环',
    ['basic','突进，命中后加盾，落空后回身'],['ultimate','星环']],
  [' 普通攻击：蓝图 A；小技能：蓝图 B\n终极技能：蓝图 C！',
    ['basic','蓝图 A'],['skill','蓝图 B'],['ultimate','蓝图 C']],
  ['平Ａ用一朵花，技能用重击，大招用普攻',['basic','一朵花'],['skill','重击'],['ultimate','普攻']],
  ['帮我把大招改用「云，技能用 A」',['ultimate','「云，技能用 A」']],
  ['普攻改用这张蓝图，普通技能也用这张蓝图',['basic','这张蓝图'],['skill','这张蓝图']],
  ['技能用左手放三枚紫色灵珠，间隔 0.3 秒，命中再定身两秒',['skill','左手放三枚紫色灵珠，间隔 0.3 秒，命中再定身两秒']],
  ['把普攻绑定到第一段',['basic','第一段']],
  ['给角色配一套：普攻用飞行，技能用聚气，大招用回身',['basic','飞行'],['skill','聚气'],['ultimate','回身']],
  ['只把大招换成穿身，其他都别动',['ultimate','穿身']],
  ['把横扫设为普攻',['basic','横扫']],
  ['用刚刚画的圆当大招',['ultimate','刚刚画的圆']],
  ['技能使用后跳，大招用前冲再后撤',['skill','后跳'],['ultimate','前冲再后撤']],
  ['大招用普攻接上挑，落地后再普攻',['ultimate','普攻接上挑，落地后再普攻']],
  ['技能用蓄力，技能用转圈',['skill','蓄力'],['skill','转圈']],
  ['普攻用战士的回身，大招用法师的蓝图',['basic','战士的回身'],['ultimate','法师的蓝图']],
]
const combos:[string,...SlotRole[]][]=[
  ['先普攻，再技能，然后接大招','basic','skill','ultimate'],
  ['普攻技能普攻大招','basic','skill','basic','ultimate'],
  ['大招接普攻','ultimate','basic'],
  ['先用普通攻击，再放普通技能，最后开终极技能！','basic','skill','ultimate'],
  ['连招：平a → 小技能 → 普Ａ → 大招','basic','skill','basic','ultimate'],
  ['普通技能接大招再接普通技能','skill','ultimate','skill'],
  ['大招接大招','ultimate','ultimate'],
  ['先 普攻 然后 技能 最后 大招','basic','skill','ultimate'],
  ['技能+普攻+大招','skill','basic','ultimate'],
  ['先普攻两下再接大招','basic','basic','ultimate'],
  ['两次普攻接技能','basic','basic','skill'],
]
const ordinary=[
  '', '普通技能', '大招', '接普攻', '再接普攻', '先普攻', '不要大招接普攻', '大招接普攻吗？',
  '普攻接重击，再接普攻', '技能穿插普攻', '普攻后接上挑击飞', '我想做一个蓄力的大招',
  '突进到对手身边，普攻，接上挑击飞，落地再接强化普攻', '让这个技能再快一点',
  '我想要一个重击蓄力的技能，蓄力的时候显示技能范围，蓄力完击飞一点范围内其他英雄。',
  '这个击飞太多了', '蓄力时间太长了', '我想要一个类似亚瑟的转圈圈的技能',
  '想要速度更快', '转圈时候剑更大点', '第一段改为强化普攻', '把大招的范围改成两米',
  '普攻用起来太慢了', '技能用完后角色回到原地', '技能用来加速', '技能用时太长',
  '大招的颜色换成黄色', '把技能改成红色', '技能用蓝色，拖尾用金色', '大招换成什么好',
  '把普攻换成', '普攻用，技能用上挑', '技能用横扫，大招用', '先普攻，再技能，然后接',
  '先普攻，再技能，等一秒再接大招', '技能用上挑，普攻不要改，大招改成横扫',
  '普攻命中以后才接大招', '普攻后同时放技能和大招', '把技能换成上挑吗', '不要把大招换成穿身',
  '普攻用不了', '把大招换成穿身，接着呢？', '技能用这个颜色', '大招改成半秒出手',
  '普攻用上挑，技能', '普攻接技能接回到原地', '普通技能用完了还能接普攻吗',
  '先普攻，再放第二个技能', '普攻接技能但别放大招', '大招用横扫，先普攻再技能',
  '两下普攻', '普通攻击两次', '大招使用后会回到原地', '技能使用时生成三个星环',
  '把第一个技能换成星环', '普攻要命中才接大招', '技能的范围再小一些',
]
for(const [text,...items] of settings)test(text,()=>{
  assert.deepEqual(parseSlots(text),{type:'set',items:items.map(([role,description])=>({role,text:description}))})
})
for(const [text,...roles] of combos)test(text,()=>{
  assert.deepEqual(parseSlots(text),{type:'combo',roles})
})
for(const text of ordinary)test('交回原入口 '+text,()=>assert.equal(parseSlots(text),undefined))
