from pathlib import Path
import ctypes as c, math, struct, subprocess, json
root=Path(__file__).resolve().parent.parent
lib=c.CDLL(str(root/'Assets/Plugins/x86_64/DirectorFilm.dll'))
lib.FilmOpen.argtypes=[c.c_wchar_p,c.c_int,c.c_int,c.c_int,c.POINTER(c.c_void_p)]
lib.FilmFrame.argtypes=[c.c_void_p,c.c_char_p,c.c_int,c.c_char_p,c.c_int,c.c_longlong]
lib.FilmClose.argtypes=[c.c_void_p]
def check(code):
    if code<0:raise RuntimeError(hex(code&0xffffffff))
path=root/'Evidence/encoder-test.mp4'
handle=c.c_void_p()
check(lib.FilmOpen(str(path),320,180,24,c.byref(handle)))
for i in range(24):
    rgb=(bytes((220,10,10))*320*90)+(bytes((10,10,220))*320*90)
    audio=b''.join(struct.pack('<hh',*(2*[round(9000*math.sin(2*math.pi*440*(i*2000+j)/48000))])) for j in range(2000))
    check(lib.FilmFrame(handle,rgb,i,audio,len(audio),i*2000))
check(lib.FilmClose(handle))
cmd=['ffprobe','-v','error','-show_streams','-of','json',str(path)]
streams=json.loads(subprocess.check_output(cmd))['streams']
assert streams[0]['nb_frames']=='24' and streams[0]['codec_name']=='h264' and streams[1]['codec_name']=='aac'
p=subprocess.check_output(['ffmpeg','-v','error','-i',str(path),'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','-'])
assert p[2]>p[0]+100 and p[-3]>p[-1]+100, (p[:3],p[-3:])
print('24 frames, 48 kHz AAC, blue above red')
