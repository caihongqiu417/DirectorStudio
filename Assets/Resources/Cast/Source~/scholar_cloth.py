"""Original archive keeper outfit, fitted in the morphed character's rest pose (metres)."""
# Common textile UVs follow rows. Full circles end on a duplicated UV seam.
shoulder=bonehead['upperarm01.L'][2];waist=bonehead['spine03'][2];hips=bonehead['upperleg01.L'][2]
def smooth_ring(lo,hi,count,profile,pleats=0):
    rows=[]
    for k in range(count):
        t=k/(count-1);z=lo+(hi-lo)*t;rx,ry,shift=profile(t);row=[]
        for j in range(97):
            a=j*2*math.pi/96;fold=pleats*(1-t)**.7*(.62*math.cos(16*a+.1)+.38*math.cos(25*a))
            row.append(((rx+fold)*math.cos(a),(ry+fold)*math.sin(a)+shift,z))
        rows.append(row)
    return rows
def decorated_edge(name,rows,index,mat,torso=False):
    a,b=(rows[0],rows[1]) if index==0 else (rows[-1],rows[-2]);border=[]
    for t in [0,.42]:
        ring=[]
        for p,q in zip(a,b):
            v=(1-t)*np.array(p)+t*np.array(q);v[:2]*=1.015;ring.append(v)
        border.append(ring)
    accessory(name,border,mat,torso)
# Long pleated skirt. The narrow warm band at its hem is picked up in the curved edge of the shoulder cape.
skirt=smooth_ring(hips*.37,waist+.018,24,lambda t:(.281-.112*t,.211-.073*t,-.002-.004*t),.012)
accessory('ArchiveSkirt',skirt,robe);decorated_edge('EmbroideredHem',skirt,0,strap)
# High-collared fitted overjacket. Angular direction samples the actual underlying garment at each height.
def garment_radii(z,a,rx,ry):
    xx,yy=math.cos(a),math.sin(a);rad=1/math.sqrt((xx/rx)**2+(yy/ry)**2)
    sel=cv[(np.abs(cv[:,2]-z)<.025)&(np.abs(cv[:,0])<rx*1.11)]
    if len(sel):
        angle=np.arctan2(sel[:,1]+.004,sel[:,0]);diff=np.abs(np.arctan2(np.sin(angle-a),np.cos(angle-a)))
        near=sel[diff<.16]
        if len(near) and abs(math.cos(a))<.55:
            rad=max(rad,min(rad+.019,np.percentile(np.linalg.norm(near[:,:2]-[0,-.004],axis=1),90)+.005))
    return rad
levels=[(waist-.03,.170,.130),(waist,.166,.135),(waist+.055,.158,.130),
        (shoulder-.14,.171,.148),(shoulder-.08,.179,.153),(shoulder-.025,.172,.148),
        (shoulder+.015,.175,.135),(shoulder+.048,.151,.108),(shoulder+.079,.062,.065)]
jacket=[]
for z,rx,ry in levels:
    ring=[]
    for j in range(97):
        a=j*2*math.pi/96;r=garment_radii(z,a,rx,ry)
        ring.append((r*math.cos(a),-.004+r*math.sin(a),z))
    jacket.append(ring)
accessory('WrapJacket',jacket,lining,torso=True);decorated_edge('JacketEdge',jacket,0,strap,torso=True)
collar=smooth_ring(shoulder+.069,shoulder+.112,7,lambda t:(.069-.006*t,.074-.009*t,-.012))
accessory('StandingCollar',collar,lining,torso=True);decorated_edge('CollarPiping',collar,-1,strap,torso=True)
# Raised overlapping lapel from the right collar to the left waist follows the jacket's actual cross sections.
lapel=[]
for k in range(35):
    t=k/34;z=shoulder+.062-(shoulder+.062-waist+.018)*t;x=.049*(1-t)-.158*t
    rx,ry=np.interp(z,[q[0] for q in levels],[q[1] for q in levels]),np.interp(z,[q[0] for q in levels],[q[2] for q in levels]);row=[]
    for j in range(7):
        xx=x+(j/6-.5)*.036;theta=-math.acos(float(np.clip(xx/rx,-1,1)));r=garment_radii(z,theta,rx,ry)
        row.append((xx,-.013+r*math.sin(theta),z+(j/6-.5)*.018))
    lapel.append(row)
accessory('SilkLapel',lapel,strap,torso=True)
sash=smooth_ring(waist-.048,waist+.018,7,lambda t:(.188,.149,-.004))
accessory('FoldedSash',sash,strap)
# Jade and brass ear drops are bound to the head, not to sleeve or chest vertices.
brass=surface('Scholar_BurnishedBrass',None,rough=.4,metal=.72)
jade=surface('Scholar_GreenJade',None,rough=.31,metal=.12)
def bead(name,center,dimensions,mat,anchor='head'):
    vv=[]; uv=[];ff=[];segments=14;rings=9
    for iz in range(rings+1):
        phi=-math.pi/2+iz*math.pi/rings
        for j in range(segments+1):
            theta=2*math.pi*j/segments
            vv.append(np.array(center)+np.array(dimensions)*[math.cos(phi)*math.cos(theta),math.cos(phi)*math.sin(theta),math.sin(phi)])
            uv.append((j/segments,iz/rings))
    for i in range(rings):
        for j in range(segments):
            a=i*(segments+1)+j;ff.append([a,a+1,a+segments+2,a+segments+1])
    w=np.zeros((len(vv),len(bones)),dtype=float);w[:,idx[anchor]]=1
    obj(name,np.array(vv),ff,np.array(uv),ff,w,mat)
for side in [-1,1]:
    ear=(.074*side,-.025,bonehead['eye.L'][2]-.035)
    for label,offset,dim,m in [('Stud',0,(.007,.006,.007),brass),('Link',-.013,(.0023,.0023,.009),brass),('Drop',-.031,(.0055,.005,.013),jade)]:
        bead(('L' if side>0 else 'R')+label,(ear[0],ear[1],ear[2]+offset),dim,m)
bead('BrassClasp',(.015,-.142,shoulder+.004),(.016,.005,.012),brass,'spine01')
bead('ClaspJade',(.015,-.149,shoulder+.004),(.009,.003,.007),jade,'spine01')

