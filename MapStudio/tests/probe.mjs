const base='http://127.0.0.1:47960'
const text={type:'string'}, num={type:'number'}
const object=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
const tools=['land','sky','path','build','place','row','scatter','brush','shape','light','edit','remove','redraw','duplicate','lock','unlock']
const tool={type:'string',enum:tools}
const schema=object({purpose:text,steps:{type:'array',minItems:1,maxItems:14,items:object({tool,brief:text})}})
const system=`你是场景设计师。根据用户需求将任务拆成若干步，每步只针对一个对象或一组相似物体。用下面的工具，按类型确定工具。只返回 JSON：purpose 一句话，steps 各含 tool、brief（自然语言，保留所有数字、对象名、外观和方位等用户细节）。
land 地形与地面材料；sky 天气、光照、时间和季节（合为一步）；path 道路、桥、河流、墙和围栏；build 建筑；place 道具或单棵树；row 沿指定道路成行布置；scatter 成片放置植物或物件；brush 局部抬升或刷材质；shape 几何体；light 添加灯；edit 修改已有物件；remove 删除；redraw 沿笔画重排路径；duplicate 复制；lock 锁物件；unlock 解锁。严禁重复，严格遵照用户指令。
例如用户“山顶两座亭子，四周种花”，steps 应包含 land、build、scatter。用户“改成清晨的雨天”只用 sky。用户“调大路灯”用 edit。`
const ask=async (prompt,s=system,g=schema)=>{
 const t=performance.now()
 const res=await fetch(base+'/api/chat',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({messages:[{role:'system',content:s},{role:'user',content:prompt}],schema:g,limit:650})})
 console.log(Math.round(performance.now()-t),prompt,JSON.stringify(await res.json()))
}
const group=['land','sky','path','build','place','scatter','brush','shape','light','edit','remove','redraw','duplicate','lock','unlock']
const s2=`将用户指令分类。输出需要使用的工具名称数组，每种最多一次。最少工具原则，禁止臆想未要求的操作。
land 全局地形（山谷、岛屿、平地）；sky 天气、雾、光线、时间或季节；path 新建道路、桥、河流、墙和围栏；build 建筑；place 道具或单棵树；scatter 密植、大片散布、森林；brush 局部地形抬升或刷材质；shape 几何体；light 添加点光源；edit 修改已有物件；remove 删除指定物件；redraw 重绘已有路径；duplicate 复制物件；lock 用户要求锁定；unlock 用户要求解锁。
示例
在平原加一座塔，门口一排桌子 → {"tools":["land","build","place"]}
夜色更暗，天起雾了 → {"tools":["sky"]}
把森林刷成金色 → {"tools":["edit"]}
沿线建古桥，桥下是河流 → {"tools":["path"]}
圈里种桃花林，错落有致 → {"tools":["scatter"]}
山顶有里外两层宫殿，环山长城，茂密竹林，初春 → {"tools":["land","sky","path","build","scatter"]}
`
const g2=object({tools:{type:'array',items:{type:'string',enum:group},minItems:1,maxItems:9}})
for(const p of process.argv.slice(2))await ask(p,s2,g2)
