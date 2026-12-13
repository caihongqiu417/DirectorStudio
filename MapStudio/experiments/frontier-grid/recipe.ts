// 与玩法规则分开。这里决定每格放什么，可按地表、道路、散布和独立物件分别修改
type Item={model:string,x?:number,z?:number,y?:number,yaw?:number,s?:number,scale?:[number,number,number],solid?:boolean}
type Scatter={models:string[],n:number,r:number,min:number,max:number,footprint?:number}
export type Recipe={ground?:string,lift?:number,road?:boolean,across?:boolean,props?:Item[],scatter?:Scatter,shore?:Item}
const meadow:Recipe={ground:'meadow',scatter:{models:['tuft'],n:2,r:.3,min:.61,max:1.17}}
export const recipes:Record<string,Recipe>={
 _: {},
 '.':meadow,
 ':':{ground:'ochre',lift:.115,scatter:{models:['boulder','tuft'],n:3,r:.27,min:.69,max:1.25}},
 f:{ground:'woods',lift:.048,scatter:{models:['pine0','pine1'],n:7,r:.331,min:.58,max:1.2}},
 y:{ground:'fall',lift:.026,scatter:{models:['tree0','tree1'],n:5,r:.276,min:.69,max:1.15}},
 '^':{ground:'rock',lift:.149,scatter:{models:['peak0','peak1','peak2'],n:1,r:0,min:.84,max:1.49,footprint:.94}},
 '#':{ground:'moss',road:true,shore:{model:'marker',z:-.246,s:1.24}},
 '=':{across:true,props:[{model:'bridge'}]},
 L:{across:true,props:[{model:'bridge'},{model:'pennant0',x:-.23,z:-.145,y:.18,s:1.33}]},
 R:{across:true,props:[{model:'bridge'},{model:'pennant1',x:.23,z:-.145,y:.18,s:1.33}]},
 '+':{ground:'moss',road:true,across:true,props:[
   {model:'boulder',z:-.312,scale:[2.3,2.9,1.38]},{model:'boulder',z:.312,scale:[2,1.65,1.38]},
   {model:'marker',x:-.246,z:-.17,s:1.47}]},
 '*':{ground:'ochre',props:[{model:'mine',solid:true}]},
 '%':{ground:'fall',props:[{model:'field',z:.06,yaw:-10},{model:'mill',x:-.16,z:-.125,y:.071,yaw:-10,s:1.22,solid:true}]},
 t:{ground:'meadow',road:true,props:[
   {model:'house0',x:-.235,z:-.213,yaw:12,s:1.13,solid:true},
   {model:'house1',x:.25,z:-.208,yaw:-43,solid:true},
   {model:'house1',x:.2,z:.249,yaw:14,s:.85,solid:true},{model:'tree1',x:-.26,z:.21,s:.71}]},
 A:{ground:'meadow',road:true,props:[{model:'fort0',s:1.16,solid:true}]},
 B:{ground:'meadow',road:true,props:[{model:'fort1',s:1.16,solid:true}]},
 s:{props:[{model:'boat',yaw:-25,scale:[1.65,1.25,.8],y:-.175}]}
}
