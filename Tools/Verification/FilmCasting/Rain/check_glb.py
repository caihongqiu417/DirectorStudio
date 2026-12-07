"""Validate Rain's portable rig, real skin weights, expressions and licensing in the shipped bytes."""
import hashlib
import json
import struct
import sys
from pathlib import Path

import numpy as np

def check(path):
    raw=path.read_bytes()
    length=struct.unpack_from('<I',raw,12)[0]
    data=json.loads(raw[20:20+length])
    binary=memoryview(raw)[28+length:]
    types={5121:'<u1',5123:'<u2',5125:'<u4',5126:'<f4'}
    width={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}
    def values(index):
        a=data['accessors'][index]
        dt=np.dtype(types[a['componentType']])
        c=width[a['type']]
        def buffer(spec,count,ctype,cols):
            v=data['bufferViews'][spec['bufferView']]
            dt=np.dtype(ctype)
            return np.ndarray((count,cols),dtype=dt,buffer=binary,
                              offset=v.get('byteOffset',0)+spec.get('byteOffset',0),
                              strides=(v.get('byteStride',dt.itemsize*cols),dt.itemsize))
        result=buffer(a,a['count'],dt,c) if 'bufferView' in a else np.zeros((a['count'],c),dtype=dt)
        if 'sparse' in a:
            sp=a['sparse'];idx=sp['indices']
            indices=buffer(idx,sp['count'],types[idx['componentType']],1).ravel()
            result=result.copy();result[indices]=buffer(sp['values'],sp['count'],dt,c)
        return result/np.iinfo(dt).max if a.get('normalized') else result

    cfg=json.loads(path.with_suffix('.json').read_text('utf8'))
    sha=hashlib.sha256(raw).hexdigest()
    assert cfg['asset']=='castglb:'+sha
    assert 'Blender Foundation' in data['asset']['copyright']
    assert 'creativecommons.org/licenses/by/4.0/' in data['asset']['extras']['license']
    nodes=data['nodes']
    parent={i:p for p,n in enumerate(nodes) for i in n.get('children',[])}
    def bonepath(i):
        return bonepath(parent[i])+'/'+nodes[i]['name'] if i in parent else nodes[i]['name']
    paths={bonepath(i) for s in data['skins'] for i in s['joints']}
    assert len(cfg['joints'])==21 and all(v['source'] in paths for v in cfg['joints'])
    used=set()
    shape_mm={}
    triangles=vertices=0
    max_error=0.
    for n in nodes:
        if 'mesh' not in n: continue
        assert 'skin' in n,n['name']
        bones=data['skins'][n['skin']]['joints']
        mesh=data['meshes'][n['mesh']]
        assert not any(n.get('weights',mesh.get('weights',[]))),n['name']
        for p in mesh['primitives']:
            attrs=p['attributes']
            co=values(attrs['POSITION'])
            vertices+=len(co)
            triangles+=len(values(p['indices']))//3
            sums=np.zeros(len(co))
            for k in range(2):
                if 'JOINTS_'+str(k) not in attrs: continue
                ids=values(attrs['JOINTS_'+str(k)])
                weights=values(attrs['WEIGHTS_'+str(k)])
                sums+=weights.sum(axis=1)
                for bone in np.unique(ids[weights>1e-6]):
                    used.add(nodes[bones[int(bone)]]['name'])
            max_error=max(max_error,float(abs(sums-1).max()))
            for name,t in zip(mesh.get('extras',{}).get('targetNames',[]),p.get('targets',[])):
                if 'POSITION' in t:
                    delta=values(t['POSITION'])
                    shape_mm[name]=max(shape_mm.get(name,0.),round(float(np.linalg.norm(delta,axis=1).max()*1000),2))
    assert max_error<1e-4
    for side in ['Left','Right']:
        for digit in ['Thumb','Index','Middle','Ring','Little']:
            assert all(side+digit+str(j) in used for j in [1,2,3])
    assert min(shape_mm.values())>10 and len(shape_mm)==4
    assert {a['name'] for a in data['animations']}=={'Stand'}
    assert all('bufferView' in im for im in data['images'])
    return dict(bytes=len(raw),sha256=sha,meshes=len(data['meshes']),triangles=triangles,primitiveVertices=vertices,
                skinJoints=len(data['skins'][0]['joints']),weightedJoints=len(used),mappedJoints=len(cfg['joints']),
                images=len(data['images']),materials=len(data['materials']),maxWeightSumError=max_error,
                maxShapeDisplacementMm=shape_mm)

if __name__=='__main__':
    print(json.dumps(check(Path(sys.argv[1])),ensure_ascii=False,indent=2))
