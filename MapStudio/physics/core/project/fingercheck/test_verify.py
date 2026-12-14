"""Independent codec and rejection tests. These inputs are not Player captures."""
from copy import deepcopy
from io import BytesIO
import unittest
from verify import local_error,topology,Frame,struct,np,gzip,segment_lengths
from skin import Rotation,as_object,quat

def example(t=0):
    payload=bytearray(struct.pack('<i',t))
    for index in range(5):
        payload+=struct.pack('<ii',1,1)+bytes([65+index])+struct.pack('<i',1)
        payload+=np.arange(9,dtype='<f4').tobytes()
    return payload

class CodecAndPose(unittest.TestCase):
    def test_read_sequence(self):
        raw=example()+example(1)
        with gzip.GzipFile(fileobj=BytesIO(gzip.compress(raw))) as f:
            a=Frame(f,0)
            b=Frame(f,1)
            topology(a,b,1,False)
            self.assertFalse(f.read(1))
        with self.assertRaises(ValueError):Frame(BytesIO(raw),1)
        with self.assertRaises(ValueError):Frame(BytesIO(example()[:-1]),0)

    def test_protect_other_hand_and_prop(self):
        a,b=[Frame(BytesIO(example()),0)for _ in range(2)]
        b.raw[b.groups[0][1]-1]^=1
        topology(a,b,0,True)
        with self.assertRaises(ValueError):topology(a,b,1,True)
        with self.assertRaises(ValueError):topology(a,b,0,False)
        b.raw[-1]^=1
        with self.assertRaises(ValueError):topology(a,b,0,True)

    def test_rotations_are_local(self):
        pose=Rotation.from_rotvec([.6,-.1,.3])
        delta=Rotation.from_rotvec([0,.15,0])
        old={'fingers':{'joints':[dict(id=f'{d}.{j}',rotation=as_object(pose),
                 raw=as_object(Rotation.identity()))for d in range(5)for j in range(3)]}}
        new=deepcopy(old)
        target=new['fingers']['joints'][0]
        target['rotation']=as_object(pose*delta)
        self.assertLess(local_error(old,new,{0:[delta]}),1e-8)
        target['rotation']=as_object(delta*pose)
        self.assertGreater(local_error(old,new,{0:[delta]}),.1)
        new['fingers']['joints'][3]['rotation']=as_object(pose*delta)
        with self.assertRaises(ValueError):local_error(old,new,{0:[delta]})

    def test_length_is_not_a_depth(self):
        tri=np.array([[[0,0,0],[2,0,0],[0,2,0]],[[1,-1,-1],[1,-1,1],[1,4,0]]],float)
        length,missing=segment_lengths(tri,{(0,1)})
        self.assertAlmostEqual(length,1000)
        self.assertEqual(missing,0)

if __name__=='__main__':unittest.main()
