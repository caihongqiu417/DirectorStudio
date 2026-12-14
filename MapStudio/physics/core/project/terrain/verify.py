"""Independent reconstruction of expected vertices from the SDK and glTF 2.0."""
from pathlib import Path
import hashlib, json, sys, zipfile, re, os

os.environ.update(OPENBLAS_NUM_THREADS='1', OMP_NUM_THREADS='1', MKL_NUM_THREADS='1')
import numpy as np
from scipy.spatial.transform import Rotation

read = lambda f: json.loads(f.read_bytes())
sha = lambda f: hashlib.sha256(f.read_bytes()).hexdigest()


def require(cond, reason):
    if not cond:
        raise ValueError(reason)


class Model:
    def __init__(self, archive, obj):
        self.id = obj['id']
        key = obj['asset'].split(':')[1]
        data = archive.read('Models/'+key+'.glb')
        require(hashlib.sha256(data).hexdigest() == key, 'Model digest')
        end = 20+int.from_bytes(data[12:16], 'little')
        self.g = json.loads(data[20:end])
        self.b = memoryview(data)[end+8:]
        p = self.g['meshes'][0]['primitives'][0]
        attr = p['attributes']
        self.v = self.array(attr['POSITION'])
        self.faces = self.array(p['indices']).reshape(-1, 3)
        self.color = (self.array(attr['COLOR_0']) if 'COLOR_0' in attr else
                      self.g['materials'][0]['pbrMetallicRoughness']['baseColorFactor'][:3])
        self.joints = self.array(attr['JOINTS_0'])[:,0] if 'JOINTS_0' in attr else None

    def array(self, i):
        a = self.g['accessors'][i]
        view = self.g['bufferViews'][a['bufferView']]
        dtype = {5126:'<f4',5123:'<u2',5125:'<u4'}[a['componentType']]
        return np.frombuffer(self.b, dtype, offset=view['byteOffset'],
            count=view['byteLength']//np.dtype(dtype).itemsize).reshape(a['count'], -1)

    def skin(self, plan):
        # Independent matrix hierarchy and inverse bind check. No Unity transforms as input.
        g = self.g
        n = plan['duration']
        anim = g['animations'][0]
        joints = g['skins'][0]['joints']
        bind = self.array(g['skins'][0]['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1)
        local = np.tile(np.eye(4), (n,len(joints),1,1))
        for c in anim['channels']:
            t = c['target']
            i, name = t['node'], t['path']
            s = anim['samplers'][c['sampler']]
            require(np.allclose(self.array(s['input'])[:,0], np.arange(n)/plan['fps']), 'Sample time')
            a = self.array(s['output'])
            if name == 'translation':
                local[:,i,:3,3] = a
            elif name == 'rotation':
                local[:,i,:3,:3] = Rotation.from_quat(a).as_matrix()
            else:
                raise ValueError('Unexpected animation channel')
        for i in joints:
            require(g['nodes'][i]['name'] == plan['names'][i], 'Joint order')
            for child in g['nodes'][i].get('children',[]):
                local[:,child] = local[:,i] @ local[:,child]
        local[:,:,:3,3] += np.asarray(plan['joints']).reshape(n,-1,3)[:,0:1,:]*[1,0,1]
        result = np.zeros((n,len(self.v),3))
        for i in joints:
            ids = self.joints == i
            m = (local[:,i] @ bind[i])[:,:3]
            result[:,ids] = self.v[ids] @ m[:,:,:3].transpose(0,2,1) + m[:,None,:,3]
        return result


class Shot:
    def __init__(self, out, label):
        require(re.fullmatch(r'\d+-(before|after)', label), 'Shot label')
        run = read(out/'run.json')
        base = out.parent/run['build']
        self.label = label
        meta = next(item for item in run['reports'] if item['label'] == label)
        entry = next(item for item in read(base/'report.json') if item['label'] == label)
        for suffix, key in [('.plan.json','plan'),('.directorpack','pack'),('.surface.bin','surface')]:
            require(sha(base/(label+suffix)) == entry[key], 'Changed input')
        grade = out.parents[2]/'grade'
        source = (grade.parent/entry.get('file','grade/portui/run-BkltDR/'+label+'.take.json')).resolve(strict=True)
        require(source.is_relative_to(grade) and sha(source)==entry['digest'], 'Editor input changed')
        pack = out/(label+'.directorpack')
        raw = out/(label+'.bin')
        require(sha(pack)==meta['saved'] and sha(raw)==meta['geometry'], 'Playback data digest')
        self.plan = p = read(base/(label+'.plan.json'))
        a = read(out/(label+'.json'))
        self.frames = n = p['duration']
        self.fps = p['fps']
        require(a['frames'] == n == a['backwards'] and not a['returnMM'], 'Scrub mismatch')
        for flag in ['reopened','undo','redo','invalidated','restored']:
            require(a[flag] and meta[flag], flag)
        require(a['waterMM']<.1 and a['clothMM']<.1 and a['boneMM']<.01,'Surface/rig mismatch')
        xyz = np.fromfile(raw,'<f4').reshape(n,-1,3)
        require(np.isfinite(xyz).all(), 'Invalid vertices')
        start = len(p['names'])
        self.bones = xyz[:,:start]
        self.models = {}
        with zipfile.ZipFile(pack) as archive:
            self.doc = doc = json.loads(archive.read('project.director'))
            require(doc['fps']==self.fps and doc['duration']==n, 'Duration')
            for obj, part in zip(doc['actors']+doc['props'], a['parts'], strict=True):
                model = Model(archive,obj)
                size = len(model.v)
                require(part['id']==model.id and part['count']==size, 'Part identity')
                model.actual = xyz[:,start:start+size]
                indices = np.asarray(part['triangles']).reshape(-1,3)
                require(np.array_equal(np.sort(indices,axis=1), np.sort(model.faces,axis=1)), 'Triangle order')
                self.models[model.id] = model
                start += size
        require(start==xyz.shape[1], 'Vertex count')
        self.reference = np.fromfile(base/(label+'.surface.bin'),'<f4').reshape(-1,3)
        self.surfaces = {i['id']:i['kind'] for i in p['panels']}

    def verify(self):
        p = self.plan
        errors = {}
        maximum = lambda x: float(np.linalg.norm(x,axis=-1).max()*1000)
        bones = maximum(self.bones-np.asarray(p['joints']).reshape(self.bones.shape))
        rig = self.models[p['actor']]
        skin = maximum(rig.actual-rig.skin(p))
        require(bones<.01 and skin<.02, (bones,skin))
        motion = {}
        horizontal = {}
        for track in p['tracks']:
            key = track['id']
            if key in self.surfaces:
                continue
            model = self.models[key]
            poses = track['frames']
            scale,pos,rot = [np.asarray([r[k] for r in poses]) for k in ('scale','position','rotation')]
            expected = (model.v*scale[:,None,:]) @ Rotation.from_quat(rot).as_matrix().transpose(0,2,1)+pos[:,None,:]
            errors[key] = maximum(model.actual-expected)
            require(errors[key] < .03, (key,errors[key]))
            if len(poses)>1:
                centers = model.actual.astype(float).mean(axis=1)
                motion[key] = round(float(np.linalg.norm(centers[-1]-centers[0]))*1000,3)
                horizontal[key] = round(float(np.linalg.norm((centers[-1]-centers[0])[[0,2]]))*1000,3)
        start = 0
        for i in p['panels']:
            k = i['id']
            m = self.models[k].actual
            end = start+i['count']*self.frames
            errors[k] = maximum(m-self.reference[start:end].reshape(m.shape))
            require(errors[k]<.1, (k,errors[k]))
            start = end
        require(start == len(self.reference), 'Unexpected content after last panel')
        ground = self.doc['stage']
        floor = ground.get('terrain',{})
        require(ground['set']=='Terrain' and floor['relief']==floor['ridge']==0 and
                floor['baseY'] < min(m.actual[:,:,1].min() for m in self.models.values()), 'Stage floor intersects scene')
        return dict(label=self.label,frames=self.frames,bonesMM=bones,skinMM=skin,bodyAndMeshMM=errors,travelMM=motion,horizontalMM=horizontal)


def verify(out):
    reports, cameras = [], {}
    for entry in read(out/'run.json')['reports']:
        s = Shot(out,entry['label'])
        group = s.label.split('-')[0]
        view = s.doc['shots']
        require(cameras.setdefault(group,view)==view, 'Camera mismatch')
        reports.append(s.verify())
    return reports


if __name__ == '__main__':
    print(json.dumps(verify(Path(sys.argv[1])),ensure_ascii=False,indent=2))
