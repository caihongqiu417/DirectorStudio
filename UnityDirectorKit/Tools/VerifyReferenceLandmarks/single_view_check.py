"""A synthetic pinhole drawing, one marked 2 m ground edge and a directly editable box. Python + NumPy."""
from pathlib import Path
import json
import numpy as np


def normal(v):
    return np.asarray(v) / np.linalg.norm(v)


def intersection(a, b, c, d):
    homogeneous = lambda v: np.r_[v, 1.]
    v = np.cross(np.cross(homogeneous(a), homogeneous(b)), np.cross(homogeneous(c), homogeneous(d)))
    return v[:2] / v[2]


camera = np.array([4., 3.2, -7.])
ahead = normal(np.array([0., .8, 3.]) - camera)
right = normal(np.cross([0., 1., 0.], ahead))
up = normal(np.cross(ahead, right))
basis = np.array([right, up, ahead])
principal = np.array([640., 360.])  # This calculation uses upward image y.


def project(point):
    x, y, z = basis @ (point - camera)
    return principal + 930. * np.array([x, y]) / z


# Four marked lines in two perpendicular ground directions. These happen to be ground edges
# in this fixture; in practice they may be on any surfaces parallel to those directions.
segments = np.array([
    [[-3.,0.,1.], [3.,0.,1.]], [[-3.,0.,5.], [3.,0.,5.]],
    [[-3.,0.,0.], [-3.,0.,6.]], [[3.,0.,0.], [3.,0.,6.]],
])
corners = np.array([[0.,0.,2.], [3.,0.,2.], [0.,0.,4.], [0.,2.4,2.]])
scale_segment = np.array([[-2.,0.,1.5], [0.,0.,1.5]])


def estimate(lines, ruler, box):
    vx = intersection(*lines[0], *lines[1])
    vz = intersection(*lines[2], *lines[3])
    f=np.sqrt(-np.dot(vx-principal, vz-principal))
    def ray(uv):
        return normal(np.r_[uv-principal, f])
    # Director marks the direction of the X/Z arrows and which half is the ground.
    ex,ez=-ray(vx),ray(vz)
    n=normal(np.cross(ez,ex))
    def ground_at_unit_camera_height(uv):
        r=ray(uv)
        return -r/np.dot(r,n)
    a,b=map(ground_at_unit_camera_height,ruler)
    camera_height=2./np.linalg.norm(b-a)
    P,Q,R=[camera_height*ground_at_unit_camera_height(uv) for uv in box[:3]]
    # Top vertex lies on the vertical through its known base P.
    ht=np.linalg.lstsq(np.column_stack((ray(box[3]),-n)),P,rcond=None)[0][1]
    return dict(focalPixels=float(f),cameraHeightMeters=float(camera_height),
                widthMeters=float(np.linalg.norm(Q-P)),depthMeters=float(np.linalg.norm(R-P)),
                heightMeters=float(ht),horizonEndpointsXYUpPixels=[vx.tolist(),vz.tolist()])


lines=np.array([[project(a),project(b)] for a,b in segments])
ruler=np.array([project(p) for p in scale_segment])
box=np.array([project(p) for p in corners])
exact=estimate(lines,ruler,box)
assert np.allclose([exact["focalPixels"],exact["cameraHeightMeters"],exact["widthMeters"],
                    exact["depthMeters"],exact["heightMeters"]],[930.,3.2,3.,2.,2.4])
# Repeated deterministic input perturbations, shown as sensitivity of this particular drawing.
rng=np.random.default_rng(18)
noisy=[estimate(lines+rng.uniform(-1.5,1.5,lines.shape),ruler+rng.uniform(-1.5,1.5,ruler.shape),
                box+rng.uniform(-1.5,1.5,box.shape)) for _ in range(500)]
bands={k:np.quantile([s[k] for s in noisy],[.05,.95]).tolist() for k in exact if k!="horizonEndpointsXYUpPixels"}
output = {
    "conditions": "Synthetic 1280x720, square pixels, known image centre, undistorted pinhole. "
                  "X/Z direction signs and shared ground are known. All observations include the depth edge.",
    "groundRulerMeters": 2.,
    "exact": exact,
    "withIndependentUniformEndpointErrorPx": 1.5,
    "trials": 500,
    "sample5thAnd95thPercentiles": bands,
}
# A drawn horizon and a scale segment fit multiple lenses. The sign uses the image half below ground's horizon.
h0,h1=exact["horizonEndpointsXYUpPixels"]
l=np.cross(np.r_[h0,1.],np.r_[h1,1.])
def using_horizontal_line(f):
    n=normal([l[0]*f,l[1]*f,np.dot(l[:2],principal)+l[2]])
    def ground(uv):
        ray=normal(np.r_[uv-principal,f])
        return -ray/np.dot(n,ray)
    start, end = map(ground, ruler)
    camera_height = 2. / np.linalg.norm(end - start)
    front, back = [camera_height * ground(pixel) for pixel in (box[0], box[2])]
    return {"assumedFocalPixels": f, "groundRulerMeters": float(np.linalg.norm(camera_height * (end - start))),
            "cameraHeightMeters": camera_height, "boxDepthMeters": float(np.linalg.norm(back - front))}
output["sameHorizonAndRuler"]=[using_horizontal_line(f) for f in (600.,930.,1500.)]
Path(__file__).with_name("single_view_result.json").write_text(json.dumps(output,indent=2)+"\n",encoding="utf8")
print(json.dumps(output,indent=2))
