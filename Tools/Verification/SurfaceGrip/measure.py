"""Use the baked visible skin and unchanged prop. Python 3.13 with libigl 2.6.3."""
from pathlib import Path
import sys
import json, numpy as np
import igl
from igl.copyleft.cgal import intersect_other

root=Path(sys.argv[1]).resolve() if __name__=="__main__" else Path.cwd()
def vec(data):return np.array([[v['x'],v['y'],v['z']] for v in data],dtype='d')
def prepare(p):
    v=vec(p['positions']);f=np.array(p['indices'],dtype=np.int64).reshape(-1,3)
    # Seam duplicates may be separate material/UV vertices. Only topology is welded at 1 micrometre.
    _,index,remap=np.unique(np.rint(v*1e6).astype(np.int64),return_index=True,return_inverse=True,axis=0)
    v=v[index];f=remap[f].astype(np.int64);edges=np.concatenate([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]);undirected,counts=np.unique(np.sort(edges,axis=1),axis=0,return_counts=True)
    closed=bool(np.all(counts==2));vol=np.sum(np.einsum('ij,ij->i',v[f[:,0]],np.cross(v[f[:,1]],v[f[:,2]])))/6
    if vol<0:f=f[:,::-1].copy()
    return (v,f,{'name':p['node'],'closed':closed,'boundaryEdges':int((counts==1).sum()),'nonManifoldEdges':int((counts>2).sum()),'triangles':len(f),'volumeCm3':abs(vol)*1e6 if closed else None})

def shapes(parts):
    result=[]
    for p in parts:
        v,f,meta=prepare(p);n,labels=igl.facet_components(f)
        if n==1:result.append((v,f,meta));continue
        for k in range(n):
            fi=f[np.asarray(labels).reshape(-1)==k]
            used,local=np.unique(fi.reshape(-1),return_inverse=True)
            sub={'positions':[dict(zip('xyz',x)) for x in v[used]],'indices':local,'node':p['node']+' / '+str(k+1)}
            result.append(prepare(sub))
    return result

def quadrature(tri,step):
    edge=np.linalg.norm(tri-np.roll(tri,1,axis=1),axis=-1).max(axis=1)
    n=np.maximum(1,np.ceil(edge/step).astype(int));areas=np.linalg.norm(np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0]),axis=1)*.5
    pts=[];weights=[];faces=[];bary=[]
    for num in np.unique(n):
        group=np.flatnonzero(n==num);uv=[]
        for i in range(num):
            for j in range(num-i):
                uv.append([(i+1/3)/num,(j+1/3)/num])
                if i+j<num-1:uv.append([(i+2/3)/num,(j+2/3)/num])
        uv=np.array(uv);ba=np.stack((1-uv.sum(axis=1),uv[:,0],uv[:,1]),axis=1)
        pts.append(np.einsum('ab,nbd->nad',ba,tri[group]).reshape(-1,3));bary.append(np.tile(ba,(len(group),1)))
        weights.append(np.repeat(areas[group]/num**2,num**2));faces.append(np.repeat(group,num**2))
    return np.concatenate(pts),np.concatenate(weights),np.concatenate(faces),np.concatenate(bary)

digits=['拇指','食指','中指','无名指','小指']
def metres(data):
    scale=data.get('scale',dict(x=1,y=1,z=1))
    for part in data['prop']+[p for h in data['hands'] for p in h['parts']]:
        for v in part['positions']:
            for axis in 'xyz':v[axis]*=scale[axis]
    return data
def section(role,dot):
    if role==0:return '掌面' if dot>.30 else '手背' if dot<-.30 else '掌侧'
    return digits[(role-1)//3]+'·'+['近节','中节','远节'][(role-1)%3]
def measure(hand,shells,step):
    visible=[p for p in hand['parts'] if 'skin' in p['material'].lower()]
    if not visible and len(hand['parts'])==1 and '默认材质' in hand['parts'][0]['material']:visible=hand['parts']
    p,=visible;v=vec(p['positions']);f=np.array(p['indices']).reshape(-1,3)
    points,weights,face,ba=quadrature(v[f],step);rn=np.array(p['skinRole'])[f];n=vec(p['normals']);pn=vec([hand['palmNormal']])[0];dots=n@pn
    # Assign each area sample to its dominant interpolated anatomical role. The hand side uses skin normals.
    region=((rn[face][:,None,:]==np.arange(16)[None,:,None])*ba[:,None,:]).sum(axis=2).argmax(axis=1)
    norm=(dots[f[face]]*ba).sum(axis=1);names=np.array([section(k,d) for k,d in zip(region,norm)])
    faceRole=np.array([section(int(np.bincount(row).argmax()),dot) for row,dot in zip(rn,dots[f].mean(axis=1))])
    depth=np.zeros(len(points));nearOpen=np.zeros(len(points),dtype=bool);hits=set();openHits=set();parts=[]
    for obj,tri,meta in shells:
        pairs=intersect_other(v,f,obj,tri,True)[0];cross=set(int(i) for i in pairs[:,0]);current=hits if meta['closed'] else openHits;current.update(cross)
        if meta['closed']:
            # Largest depth into an individual solid is a lower bound on depth into overlap of solids.
            inside=np.nonzero(np.logical_and(points>obj.min(axis=0)-1e-8,points<obj.max(axis=0)+1e-8).all(axis=1))[0]
            if len(inside):
                inward=inside[np.abs(igl.fast_winding_number(obj,tri,points[inside]))>.5]
                if len(inward):depth[inward]=np.maximum(depth[inward],np.sqrt(np.maximum(0,igl.point_mesh_squared_distance(points[inward],obj,tri)[0])))
        else:
            near=np.nonzero(np.logical_and(points>obj.min(axis=0)-.001,points<obj.max(axis=0)+.001).all(axis=1))[0]
            if len(near):nearOpen[near[igl.point_mesh_squared_distance(points[near],obj,tri)[0]<=.001**2]]=True
        parts.append({'component':meta['name'],'closed':meta['closed'],'actualIntersectingSkinFaces':len(cross)})
    out={}
    for s in np.unique(names):
        select=names==s;deep=select&(depth>1e-5)
        out[s]={'insideAreaCm2':round(1e4*weights[deep].sum(),4),'deepestSampleMm':round(1000*depth[select].max(),3),'closedCrossingTriangles':sum(faceRole[i]==s for i in hits),'openCrossingTriangles':sum(faceRole[i]==s for i in openHits)}
    hasSolid=any(x[2]['closed'] for x in shells)
    return {'actor':hand['actor'],'side':hand['side'],'includedMaterial':p['material'],'skinTriangles':len(f),'samples':len(points),'closedCrossingTriangles':len(hits),'openCrossingTriangles':len(openHits),'insideAreaCm2':round(1e4*weights[depth>1e-5].sum(),4) if hasSolid else None,'deepestSampleMm':round(1e3*depth.max(),3) if hasSolid else None,'openNear1mmCm2':round(1e4*weights[nearOpen].sum(),4),'regions':out,'components':parts}

if __name__=='__main__':
    report={'source':'Unity SkinnedMeshRenderer.BakeMesh after final contact evaluation. Units are metres. Actual UV seam welding for topology only. Open sheets report intersection, not signed depth.','frames':[]}
    for frame in (63,76,82):
        data=metres(json.loads((root/f'mesh-{frame}.json').read_text('utf-8-sig')));shells=shapes(data['prop'])
        result={'frame':frame,'owner':data['owner'],'hands':[measure(h,shells,.0015) for h in data['hands']]}
        report['frames'].append(result);report['components']=[p[2] for p in shells]
        for h in result['hands']:print(frame,h['actor'],h['insideAreaCm2'],h['deepestSampleMm'],h['closedCrossingTriangles'],h['openCrossingTriangles'],flush=True)
    (root/'07表皮实测.json').write_text(json.dumps(report,ensure_ascii=False,indent=2,default=lambda x:x.item()),'utf-8')
    if (root/'08单手罗盘蒙皮.json').exists():
        data=metres(json.loads((root/'08单手罗盘蒙皮.json').read_text('utf-8-sig')));shells=shapes(data['prop'])
        h=measure(data['hands'][0],shells,.0015);(root/'08单手罗盘表皮实测.json').write_text(json.dumps(h,ensure_ascii=False,indent=2,default=lambda x:x.item()),'utf-8')
        print('08 one hand compass',h['insideAreaCm2'],h['deepestSampleMm'],h['closedCrossingTriangles'])
    comparison={}
    for fixture in ['单人罗盘','单人杯柄','外部VRM杯柄','单腕无指杯柄']:
        comparison[fixture]={}
        for case in ['原点贴腕','新表面原手','握型45']:
            data=metres(json.loads((root/(fixture+'-'+case+'.json')).read_text('utf-8-sig')));shells=shapes(data['prop']);h=measure(data['hands'][0],shells,.0015)
            comparison[fixture][case]={'mesh':h,'shells':[s[2] for s in shells]}
            print(fixture,case,h['insideAreaCm2'],h['openNear1mmCm2'],h['closedCrossingTriangles'],h['openCrossingTriangles'],flush=True)
    (root/'08旧挂点与实面表皮对比.json').write_text(json.dumps(comparison,ensure_ascii=False,indent=2,default=lambda x:x.item()),'utf-8')
