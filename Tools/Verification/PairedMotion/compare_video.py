"""同一作品时钟回放两位原始表演者和示例工程实拍，左侧为骨点示意。"""
import json
import subprocess
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from source_hands import read_world_joints


area = Path(__file__).resolve().parent
root = area.parents[2]
library = root / 'Assets/StreamingAssets/Examples/Motions'
project = json.loads((library.parent / 'MotionPartnerRehearsal.director').read_text('utf-8-sig'))
take = next(t for t in json.loads((library / 'paired.json').read_text('utf-8'))['takes'] if t['name'] == '拉扯 · 牵引与抵住')
fps = project['fps']
length = project['duration']
width, height = 720, 400


def vector(record):
    return np.array([record[axis] for axis in 'xyz'])


def unit(vector):
    return vector / np.linalg.norm(vector)


def pose(slot):
    path = library / (take[slot]['asset'][4:] + '.bvh')
    joints, dt = read_world_joints(path)
    samples = take['first' + slot.upper()] + np.rint(np.arange(length) / fps / dt).astype(int)
    samples = np.minimum(samples, len(joints['Hips']) - 1)
    # BVH 与片场的 Z 轴相反。还原舞台的朝向时以两人起始站位为参照。
    return {joint: points[samples] * take['metersPerUnit'] * [1, 1, -1] for joint, points in joints.items()}


poses = [pose('a'), pose('b')]
origin = poses[0]['Hips'][0].copy()
origin[1] = min(points[0, 1] for actor in poses for joint, points in actor.items() if joint.endswith('ToeBase_tip'))
a, b = (vector(actor['path'][0]['position']) for actor in project['actors'])
source = poses[1]['Hips'][0] - poses[0]['Hips'][0]
target = b - a
yaw = np.arctan2(source[2], source[0]) - np.arctan2(target[2], target[0])
cs, sn = np.cos(yaw), np.sin(yaw)
rotation = np.array([[cs, 0, sn], [0, 1, 0], [-sn, 0, cs]])
camera = project['shots'][0]['keys'][0]
eye = vector(camera['position'])
forward = unit(vector(camera['aim']) - eye)
right = unit(np.cross([0, 1, 0], forward))
up = np.cross(forward, right)
axes = np.array([right, up, forward])


def project_joint(points):
    world = (points - origin) @ rotation.T + a
    view = (world - eye) @ axes.T
    pixels = width * camera['focal'] / 36
    return np.column_stack((width/2 + pixels*view[:,0]/view[:,2], height/2 - pixels*view[:,1]/view[:,2]))


projected = [{joint: project_joint(points) for joint, points in actor.items()} for actor in poses]
chains = [['Hips', 'Spine1', 'Neck1', 'Head', 'Head_tip']]
for side in ('Left', 'Right'):
    chains.append(['Neck1', side+'Arm', side+'ForeArm', side+'Hand', side+'HandIndex1_tip'])
    chains.append(['Hips', side+'UpLeg', side+'Leg', side+'Foot', side+'ToeBase_tip'])
video = cv2.VideoCapture(str(area.parent / 'RealPerformanceExample/同期原速.mp4'))
assert video.get(cv2.CAP_PROP_FRAME_COUNT) == length and video.get(cv2.CAP_PROP_FPS) == fps
font = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 20)
small = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 17)
output = area / '同期源双人和片场-原速.mp4'
command = ['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '1440x486', '-r', str(fps),
           '-i', 'pipe:0', '-an', '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', str(output)]
with subprocess.Popen(command, stdin=subprocess.PIPE) as writer:
    for frame in range(length):
        ok, picture = video.read()
        assert ok and picture.shape[:2] == (height, width)
        image = Image.new('RGB', (2*width,486), '#17202a')
        draw = ImageDraw.Draw(image)
        for x in range(0, width, 60):
            draw.line((x, 40, x, 440), fill='#233140')
        for y in range(40, 440, 50):
            draw.line((0, y, width, y), fill='#233140')
        for actor, color in zip(projected, ('#ffab67', '#90daf1')):
            for chain in chains:
                points = [(round(actor[j][frame,0]), round(actor[j][frame,1])+40) for j in chain]
                draw.line(points, fill=color, width=4)
                for x,y in points:
                    draw.ellipse((x-3,y-3,x+3,y+3), fill=color)
            x,y = actor['RightHandIndex1_tip'][frame]
            draw.ellipse((x-5,y+35,x+5,y+45), outline='white', width=2)
        image.paste(Image.fromarray(cv2.cvtColor(picture, cv2.COLOR_BGR2RGB)), (width,40))
        draw.text((15,6),'转换后的双人动捕骨架  ·  橙为牵引方，蓝为抵住方',font=font,fill='white')
        draw.text((width+15,6),'独立编辑器实拍  ·  Einar 与 Sintel',font=font,fill='white')
        tips = [actor['RightHandIndex1_tip'][frame] for actor in poses]
        distance = 100*np.linalg.norm(tips[0]-tips[1])
        draw.text((15,449),f'作品帧 {frame:02} / {length-1}     {fps} fps 原速     白圈标记两只右手的食指末端，骨点距离 {distance:.1f} 厘米',font=small,fill='#d8e8ef')
        writer.stdin.write(image.tobytes())
    writer.stdin.close()
    assert writer.wait() == 0
video.release()
