import math,struct,pathlib
def rgbe(rgb):
    if max(rgb)==0:return bytes(4)
    _,e=math.frexp(max(rgb));return bytes([int(c*2**(8-e)) for c in rgb]+[128+e])
p=pathlib.Path("Evidence/Environment/Sampling")
W,H=128,64
for name,shift,lit in [("窄灯带",0,1),("窄灯带平移",16,1),("全黑",0,0)]:
    out=bytearray(f"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y {H} +X {W}\n".encode())
    for y in reversed(range(H)):
        row=[rgbe((150,115,85) if 19<=((x-shift)%W)<21 and 39<=y<45 else (.004,.004,.004)) if lit else bytes(4) for x in range(W)]
        out.extend((2,2,0,W))
        for ch in range(4):
            for k in range(0,W,64):out.extend(bytes([64])+bytes(c[ch] for c in row[k:k+64]))
    (p/(name+".hdr")).write_bytes(out)
