// The Harbor rigs use Y-up metres in bind space. Their imported skin includes
// shin weights at the outsole, so flexing a knee can move a planted heel.
// Run once on each loaded source, before cloning actors that share its geometry.
export function bindSoles(model){
  const mesh=model.getObjectByName('Boots')
  if(!mesh?.isSkinnedMesh)return
  const {position,skinWeight,skinIndex}=mesh.geometry.attributes
  const bones=mesh.skeleton.bones
  const left=bones.findIndex(b=>b.name==='footL'),right=bones.findIndex(b=>b.name==='footR')
  if(left<0||right<0)return
  const feet=new Map([[left,Infinity],[right,Infinity]])
  const sides=[]
  for(let i=0;i<position.count;i++){
    let k=0
    for(let j=1;j<4;j++)if(skinWeight.getComponent(i,j)>skinWeight.getComponent(i,k))k=j
    const side=bones[skinIndex.getComponent(i,k)].name.at(-1)
    if(side!=='L'&&side!=='R')continue
    const foot=sides[i]=side==='L'?left:right
    feet.set(foot,Math.min(feet.get(foot),position.getY(i)))
  }
  // Keep 35 mm rigid. Blend back to the original upper over the next 55 mm.
  for(const [i,foot] of sides.entries()){
    if(foot===undefined)continue
    const t=(position.getY(i)-feet.get(foot)-.035)/.055
    if(t>=1)continue
    if(t<=0){
      skinIndex.setXYZW(i,foot,0,0,0)
      skinWeight.setXYZW(i,1,0,0,0)
      continue
    }
    const blend=t*t*(3-2*t)
    const weights=new Map([[foot,1-blend]])
    for(let j=0;j<4;j++){
      const bone=skinIndex.getComponent(i,j)
      weights.set(bone,(weights.get(bone)||0)+blend*skinWeight.getComponent(i,j))
    }
    const kept=[...weights].sort((a,b)=>b[1]-a[1]).slice(0,4)
    const sum=kept.reduce((a,b)=>a+b[1],0)
    for(let j=0;j<4;j++){
      const [bone,w]=kept[j]||[0,0]
      skinIndex.setComponent(i,j,bone)
      skinWeight.setComponent(i,j,w/sum)
    }
  }
  skinIndex.needsUpdate=skinWeight.needsUpdate=true
}
