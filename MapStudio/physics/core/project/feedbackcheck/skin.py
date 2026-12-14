"""Evaluate the actual rehearsal GLB skin using its glTF animation samplers."""
import base64
import json
import struct

import numpy as np


def rotation(q):
    q = np.asarray(q, float)
    x, y, z, w = np.moveaxis(q/np.linalg.norm(q, axis=-1, keepdims=True), -1, 0)
    return np.stack((1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w),
                     2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w),
                     2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)), -1).reshape(q.shape[:-1]+(3, 3))


def slerp(p, q, alpha):
    p = p/np.linalg.norm(p, axis=-1, keepdims=True)
    q = q/np.linalg.norm(q, axis=-1, keepdims=True)
    cosine = (p*q).sum(-1, keepdims=True)
    angle = np.arccos(np.clip(abs(cosine), 0., 1.))
    q = np.where(cosine<0, -q, q)
    # sinc ratio remains defined at a zero angle.
    def weight(t):
        return t*np.sinc(t*angle/np.pi)/np.sinc(angle/np.pi)
    return weight(1-alpha)*p + weight(alpha)*q


class GLB:
    def __init__(self, asset):
        self.raw = base64.b64decode(asset)
        magic, version, total, n, tag = struct.unpack_from('<4sIII4s', self.raw)
        if (magic, version, total, tag) != (b'glTF', 2, len(self.raw), b'JSON'):
            raise ValueError('不是有效的 GLB 2.0')
        self.base = 28+n
        self.doc = json.loads(self.raw[20:20+n])
        self.primitive, = self.doc['meshes'][0]['primitives']
        self.vertices = self.attr('POSITION').astype(float)
        self.faces = self.read(self.primitive['indices']).reshape(-1, 3)

    def read(self, key):
        a = self.doc['accessors'][key]
        v = self.doc['bufferViews'][a['bufferView']]
        dim = {'VEC3':3, 'VEC4':4, 'SCALAR':1, 'MAT4':16}[a['type']]
        kind = np.dtype({5123:'<u2', 5126:'<f4'}[a['componentType']])
        shift = self.base+v.get('byteOffset', 0)+a.get('byteOffset', 0)
        return np.ndarray((a['count'], dim), dtype=kind, buffer=self.raw, offset=shift,
                          strides=(v.get('byteStride', dim*kind.itemsize), kind.itemsize))

    def attr(self, key):
        return self.read(self.primitive['attributes'][key])


class Skin(GLB):
    def __init__(self, data):
        super().__init__(data['actor'])
        skin, = self.doc['skins']
        joints = skin['joints']
        names = np.array([self.doc['nodes'][i]['name'] for i in joints])
        ids, weights = self.attr('JOINTS_0'), self.attr('WEIGHTS_0')
        if not np.all((weights > 0.).sum(1)==1):
            raise ValueError('只支持排练演员的单骨权重')
        self.owner = ids[np.arange(len(ids)), weights.argmax(1)]
        if not (self.owner[self.faces] == self.owner[self.faces[:, :1]]).all():
            raise ValueError('发现跨关节三角面')
        self.names, self.group = np.unique(names[self.owner[self.faces[:, 0]]], return_inverse=True)
        self.by_group = {str(n):np.flatnonzero(self.group==i) for i, n in enumerate(self.names)}
        self.parent = [-1]*len(joints)
        for i, node in enumerate(joints):
            for child in self.doc['nodes'][node].get('children', []):
                j = joints.index(child)
                if j <= i:
                    raise ValueError('骨架次序需要父关节在前')
                self.parent[j] = i
        clip, = self.doc['animations']
        channels = {}
        for part in clip['channels']:
            sampler = clip['samplers'][part['sampler']]
            t = self.read(sampler['input']).ravel()
            if sampler.get('interpolation', 'LINEAR')!='LINEAR' or not np.allclose(t*data['fps'], np.arange(len(data['frames'])), atol=1.e-4):
                raise ValueError('不支持的插值方式或缺帧')
            channels[part['target']['node'], part['target']['path']] = self.read(sampler['output'])
        self.q = np.stack([channels[i,'rotation'] for i in joints], axis=1).astype(float)
        self.p = np.stack([channels[i,'translation'] for i in joints], axis=1).astype(float)
        bind = self.read(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
        bind = bind[self.owner]
        self.local = np.einsum('ijk,ik->ij', bind[:, :3, :3], self.vertices)+bind[:, :3, 3]
        self.origin = np.array([f['joints']['Pelvis'] for f in data['frames']])*[1,0,1]
        self.target = np.array([[f['joints'][n] for n in names] for f in data['frames']])
        self.bones = names.tolist()

    def poses(self, t, steps):
        # Linear local translations, shortest-path local quaternion slerp.
        a = max(0, t-1)
        alpha = np.arange(1, steps+1).reshape(-1, 1, 1)/steps
        p = self.p[a]+alpha*(self.p[t]-self.p[a])
        origin = self.origin[a]+alpha[:, 0]*(self.origin[t]-self.origin[a])
        r = rotation(slerp(self.q[a], self.q[t], alpha))
        for i, j in enumerate(self.parent):
            if j<0:
                p[:, i] += origin
            else:
                p[:, i] = p[:, j]+(r[:, j]@p[:, i, :, None])[:, :, 0]
                r[:, i] = r[:, j] @ r[:, i]
        vertices = np.einsum('snij,nj->sni', r[:, self.owner], self.local)+p[:, self.owner]
        return vertices, p
