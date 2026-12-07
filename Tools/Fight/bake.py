"""把选定的动捕段落切成招式：去抖、降到 60 帧、地面归零、统一骨名，写出 BVH 和招式目录。
用法：python bake.py <动捕素材目录> <输出目录>
素材目录下需有 cmu-raw/*.bvh 和 inhac/src/*/dataset。"""
import sys, os, json, glob
import numpy as np
import bvhio

FPS = 60
CMU = "CMU Graphics Lab Motion Capture Database，%s。https://mocap.cs.cmu.edu/ 。NSF EIA-0196217。可随产品分发，不得单独转卖动作数据。"
INHAC = "Shen, Yang, Ho, Shum (2020) Interaction-Based Human Activity Comparison, IEEE TVCG，数据集 %s。GPLv3。https://github.com/hubertshum/InHAC-Interaction-Based-Human-Activity-Comparison"

# (编号, 中文名, 类别, 来源, 起秒, 止秒, 发力肢体, 额外字段)
SINGLE = [
    ("stance_ready", "戒备架势", "stance", "77_03", 3.2, 7.6, "", dict(loop=True)),
    ("kick_round_r", "右高扫腿", "attack", "135_07", 0.25, 1.80, "rfoot", dict(height="high", power=1.2)),
    ("kick_round_l", "左高扫腿", "attack", "135_07", 2.95, 4.50, "lfoot", dict(height="high", power=1.2)),
    ("kick_side_r", "右侧踹", "attack", "135_11", 2.15, 3.75, "rfoot", dict(height="mid", power=1.3)),
    ("kick_front_r", "右前蹬", "attack", "135_04", 2.55, 3.85, "rfoot", dict(height="mid", power=1.0)),
    ("punch_lunge_r", "上步冲拳", "attack", "135_09", 1.95, 3.05, "rhand", dict(height="mid", power=1.0)),
    ("kick_jump", "助跑飞踢", "attack", "90_05", 0.85, 3.30, "lfoot", dict(height="high", power=1.6)),
    ("kick_spin", "腾空旋踢", "attack", "88_06", 0.0, 1.45, "rfoot", dict(height="high", power=1.6)),
    ("block_knife", "手刀格挡", "block", "135_10", 1.70, 2.65, "rhand", {}),
    ("block_low", "下段格挡", "block", "135_05", 0.60, 1.55, "lhand", {}),
    ("dodge_duck", "下潜闪躲", "dodge", "77_09", 1.70, 4.40, "", {}),
    ("dodge_back", "大步后撤", "dodge", "76_11", 0.80, 3.30, "", {}),
    ("fall_back", "仰面倒地", "fall", "90_18", 0.55, 2.70, "", {}),
    ("fall_front", "扑倒", "fall", "90_16", 2.30, 5.20, "", {}),
    ("getup", "起身回架势", "getup", "77_16", 1.30, 4.70, "", {}),
    ("stumble", "踉跄", "react", "91_59", 0.15, 2.45, "", {}),
    ("stumble_walk", "踉跄前冲", "react", "104_13", 1.80, 4.20, "", {}),
    ("run_leap", "冲刺跃进", "move", "49_04", 0.0, 2.05, "", {}),
    ("jog_stop", "急停", "move", "104_10", 0.0, 2.70, "", {}),
    ("sword_a", "剑·横斩", "attack", "02_08", 1.30, 3.10, "rhand", dict(weapon=True, height="mid")),
    ("sword_b", "剑·回斩", "attack", "02_08", 3.00, 4.90, "rhand", dict(weapon=True, height="mid")),
    ("sword_c", "剑·劈斩", "attack", "02_09", 4.80, 7.60, "rhand", dict(weapon=True, height="high", power=1.4)),
    ("sword_d", "剑·连斩", "attack", "02_07", 14.5, 18.0, "rhand", dict(weapon=True, height="mid", power=1.3)),
]
# 连招：整段连续录制的拳击和套路，一口气多次出手。(编号, 中文名, 来源, 起秒, 止秒, 额外字段)
COMBOS = [
    ("combo_box_a", "拳击三连", "13_17", 1.45, 3.75, dict(height="high")),
    ("combo_box_b", "拳击五连", "13_17", 19.55, 22.30, dict(height="high", power=1.1)),
    ("combo_box_c", "重拳连打", "14_01", 23.30, 25.90, dict(height="high", power=1.2)),
    ("combo_chain", "连环冲拳", "143_23", 0.15, 3.05, dict(height="mid")),
    ("combo_kata_a", "踢打连击", "135_01", 28.10, 32.20, dict(height="mid", power=1.2)),
    ("combo_kata_b", "肘踢连环", "135_02", 36.00, 37.95, dict(height="mid", power=1.2)),
    ("combo_kata_c", "进步连击", "135_02", 9.20, 11.30, dict(height="mid")),
]
# (编号, 中文名, 结果, 类别目录, 文件号, 攻方肢体)
PAIRS = [
    ("punch_l", "左直拳", "hit", "2C/A3.1 Left Punch + Hit", "66", "lhand"),
    ("punch_r", "右直拳", "hit", "2C/A3.2 Right Punch + Hit", "68", "rhand"),
    ("kick_l", "左踢", "hit", "2C/A4.1 Left Kick + Hit", "86", "lfoot"),
    ("kick_r", "右踢", "hit", "2C/A4.2 Right Kick + Hit", "91", "rfoot"),
    ("kick_r2", "右侧踢", "hit", "2C/A4.2 Right Kick + Hit", "90", "rfoot"),
    ("punch_l_dodge", "左直拳被闪", "dodge", "2C/A1.1 Left Punch + Avoid", "8", "lhand"),
    ("punch_r_dodge", "右直拳被闪", "dodge", "2C/A1.2 Right Punch + Avoid", "24", "rhand"),
    ("kick_l_dodge", "左踢被闪", "dodge", "2C/A2.1 Left Kick + Avoid", "35", "lfoot"),
    ("kick_r_dodge", "右踢被闪", "dodge", "2C/A2.2 Right Kick + Avoid", "48", "rfoot"),
    ("combo_clash", "对拼连击", "clash", "2PB/D1.2 A&B attack at the same time with combo punches", "24", "rhand"),
    ("combo_clash2", "对拼换拳", "clash", "2PB/D1.2 A&B attack at the same time with combo punches", "20", "lhand"),
    ("counter", "闪身反击", "counter", "2PB/D2.2 A attacks, B avoids and counter-attacks", "32", "rhand"),
]
# (编号, 中文名, 类别, 目录, 文件号, 谁, 起秒, 止秒, 额外字段)
INHAC_SINGLE = [
    ("stance_guard", "拳架", "stance", "2C/A1.1 Left Punch + Avoid", "11", "C0", 0.58, 1.28, dict(loop=True)),
]
UAL_CREDIT = "Quaternius，Universal Animation Library，动作 %s。CC0。https://quaternius.com/"
# 手调的通用动画库（24 帧）。(编号, 中文名, 类别, [动作或(动作,起帧,止帧)…], 发力肢体, 额外字段)
UAL = [
    ("cast_simple", "单手施法", "attack", ["Spell_Simple_Enter", ("Spell_Simple_Idle_Loop", 0, 16), "Spell_Simple_Shoot", "Spell_Simple_Exit"], "rhand", dict(contact=1.33, windup=.5, height="mid", cast=True)),
    ("cast_double", "双手施法", "attack", ["Spell_Double_Enter", ("Spell_Double_Idle_Loop", 0, 18), "Spell_Double_Shoot_Loop", "Spell_Double_Shoot_Loop", "Spell_Double_Exit"], "rhand", dict(contact=1.5, windup=.6, height="mid", cast=True, power=1.2)),
    ("blade_draw", "拔剑斩", "attack", ["Sword_Attack"], "rhand", dict(weapon=True, height="mid", power=1.2)),
    ("blade_cut", "立斩", "attack", ["Sword_Attack_Standing"], "rhand", dict(weapon=True, height="high", power=1.1)),
    ("jab", "刺拳", "attack", ["Punch_Jab"], "lhand", dict(height="high", power=.8)),
    ("cross", "摆拳", "attack", ["Punch_Cross"], "rhand", dict(height="high", power=1.1)),
    ("snap_kick", "弹踢", "attack", ["Kick"], "rfoot", dict(height="mid", power=1.1)),
    ("combo_one_two", "拳拳踢", "attack", ["Punch_Jab", "Punch_Cross", "Kick"], "lhand", dict(height="high", power=1.1, combo=True, contact=.208, windup=0, recover=2.6,
        hits=[dict(t=.208, limb="lhand"), dict(t=1.125, limb="rhand"), dict(t=2.29, limb="rfoot")])),
    ("ual_dodge_l", "左闪", "dodge", ["Dodge_Left"], "", {}),
    ("ual_dodge_r", "右闪", "dodge", ["Dodge_Right"], "", {}),
    ("ual_roll", "翻滚", "dodge", ["Roll"], "", {}),
    ("ual_backflip", "后空翻", "dodge", ["BackFlip"], "", {}),
    ("ual_hit_head", "头部受击", "react", ["Hit_Head"], "", {}),
    ("ual_hit_chest", "胸口受击", "react", ["Hit_Chest"], "", {}),
    ("ual_hit_stomach", "腹部受击", "react", ["Hit_Stomach"], "", {}),
    ("ual_hit_shoulder", "肩部受击", "react", ["Hit_Shoulder_R"], "", {}),
    ("ual_down_a", "被击倒", "fall", ["Death01"], "", {}),
    ("ual_down_b", "被击飞", "fall", ["Death02"], "", {}),
    ("stance_blade", "持剑架势", "stance", ["Sword_Idle"], "", dict(loop=True)),
]
UAL_RENAME = {"pelvis": "Hips", "spine_01": "Spine", "spine_03": "Chest", "neck_01": "Neck", "clavicle_l": "LeftShoulder", "upperarm_l": "LeftArm", "lowerarm_l": "LeftForeArm",
              "hand_l": "LeftHand", "clavicle_r": "RightShoulder", "upperarm_r": "RightArm", "lowerarm_r": "RightForeArm", "hand_r": "RightHand", "thigh_l": "LeftUpLeg",
              "calf_l": "LeftLeg", "foot_l": "LeftFoot", "ball_l": "LeftToeBase", "thigh_r": "RightUpLeg", "calf_r": "RightLeg", "foot_r": "RightFoot", "ball_r": "RightToeBase"}


def y_up(b):
    """Blender 导出的 BVH 是 Z 向上。把骨长、位移和旋转都换到 Y 向上。"""
    C = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], dtype=float)
    rot, pos = bvhio.local_transforms(b); out = b.copy()
    out.offsets = [C @ o for o in b.offsets]; out.ends = [None if e is None else C @ e for e in b.ends]
    for j, (s0, s1) in enumerate(b.slices()):
        names = b.channels[j]; rots = [c for c in names if c[1:].lower() == "rotation"]
        if rots:
            m = np.einsum("ij,fjk,lk->fil", C, rot[:, j], C)
            ang = bvhio.euler_from_matrix(m, "".join(c[0].upper() for c in rots))
            for k, c in enumerate(rots): out.data[:, s0 + names.index(c)] = ang[:, k]
        ps = [c for c in names if c[1:].lower() == "position"]
        if ps:
            # Blender 把静止偏移也写进了位移通道。减掉它，通道里只留相对静止姿势的位移，骨架才是原来的大小。
            moved = (pos[:, j] - b.offsets[j]) @ C.T
            for c in ps: out.data[:, s0 + names.index(c)] = moved[:, "XYZ".index(c[0].upper())]
    return out


RENAME = {"LeftShoulder1": "LeftShoulder", "HEad": "Head", "RightToes": "RightToeBase", "LeftToes": "LeftToeBase"}


def mat_to_quat(m):
    f = m.shape[0]; q = np.zeros((f, 4))
    t = m[:, 0, 0] + m[:, 1, 1] + m[:, 2, 2]
    q[:, 3] = np.sqrt(np.maximum(0, 1 + t)) / 2
    q[:, 0] = np.sqrt(np.maximum(0, 1 + m[:, 0, 0] - m[:, 1, 1] - m[:, 2, 2])) / 2 * np.sign(m[:, 2, 1] - m[:, 1, 2] + 1e-12)
    q[:, 1] = np.sqrt(np.maximum(0, 1 - m[:, 0, 0] + m[:, 1, 1] - m[:, 2, 2])) / 2 * np.sign(m[:, 0, 2] - m[:, 2, 0] + 1e-12)
    q[:, 2] = np.sqrt(np.maximum(0, 1 - m[:, 0, 0] - m[:, 1, 1] + m[:, 2, 2])) / 2 * np.sign(m[:, 1, 0] - m[:, 0, 1] + 1e-12)
    for i in range(1, f):
        if np.dot(q[i], q[i - 1]) < 0: q[i] = -q[i]
    return q


def quat_to_mat(q):
    q = q / np.linalg.norm(q, axis=1, keepdims=True); x, y, z, w = q.T; m = np.zeros((len(q), 3, 3))
    m[:, 0, 0] = 1 - 2 * (y * y + z * z); m[:, 0, 1] = 2 * (x * y - z * w); m[:, 0, 2] = 2 * (x * z + y * w)
    m[:, 1, 0] = 2 * (x * y + z * w); m[:, 1, 1] = 1 - 2 * (x * x + z * z); m[:, 1, 2] = 2 * (y * z - x * w)
    m[:, 2, 0] = 2 * (x * z - y * w); m[:, 2, 1] = 2 * (y * z + x * w); m[:, 2, 2] = 1 - 2 * (x * x + y * y)
    return m


def gauss(x, sigma):
    if sigma <= 0: return x
    r = max(1, int(np.ceil(sigma * 3))); k = np.exp(-.5 * (np.arange(-r, r + 1) / sigma) ** 2); k /= k.sum()
    pad = np.concatenate([np.repeat(x[:1], r, axis=0), x, np.repeat(x[-1:], r, axis=0)])
    return np.stack([np.convolve(pad[:, c], k, mode="valid") for c in range(x.shape[1])], axis=1)


def clean(b, a, e, sigma, floor):
    """取 [a,e] 帧，平滑旋转与髋位移，降到 60 帧，返回新的 Bvh。"""
    step = max(1, int(round(1 / FPS / b.frame_time)))
    lo = max(0, a - 12); hi = min(b.frames, e + 13)
    part = b.copy(); part.data = b.data[lo:hi].copy()
    rot, pos = bvhio.local_transforms(part); out = part.copy()
    for j, (s, t) in enumerate(part.slices()):
        names = part.channels[j]; rots = [c for c in names if c[1:].lower() == "rotation"]
        if rots:
            q = gauss(mat_to_quat(rot[:, j]), sigma); m = quat_to_mat(q)
            ang = bvhio.euler_from_matrix(m, "".join(c[0].upper() for c in rots))
            for k, c in enumerate(rots): out.data[:, s + names.index(c)] = ang[:, k]
        for c in names:
            if c[1:].lower() == "position":
                col = s + names.index(c)
                if j == 0: out.data[:, col] = gauss(part.data[:, col:col + 1], sigma)[:, 0] - (floor if c[0].upper() == "Y" else 0)
    out.data = out.data[a - lo:e - lo + 1:step]; out.frame_time = b.frame_time * step
    out.names = [RENAME.get(n, n) for n in out.names]
    return out


def floor_and_stand(clips):
    """多条同场录制的素材共用一个地面。返回地面高度和站立髋高（源单位，已减地面）。"""
    lows = []; stand = []
    for b in clips:
        wr, wp = bvhio.forward(b); ends = bvhio.end_positions(b, wr, wp)
        feet = [bvhio.role(b, k) for k in ("lfoot", "rfoot", "ltoe", "rtoe")]
        low = np.min([wp[:, j, 1] for j in feet if j >= 0] + [ends[j][:, 1] for j in feet if j in ends], axis=0)
        lows.append(low)
        lt, lk, lf = (bvhio.role(b, k) for k in ("lthigh", "lknee", "lfoot"))
        leg = np.linalg.norm(b.offsets[lk]) + np.linalg.norm(b.offsets[lf])
        stand.append((leg, wp[:, lf, 1]))
    floor = float(np.percentile(np.concatenate(lows), 3))
    ankle = float(np.percentile(np.concatenate([s[1] for s in stand]), 8)) - floor
    return floor, stand[0][0] + ankle, ankle


def annotate(b, limb):
    """发力肢体相对髋的速度峰和随后的最远伸展，作为接触时刻的初值。"""
    if not limb: return None
    wr, wp = bvhio.forward(b); j = bvhio.role(b, limb); dt = b.frame_time
    chest = bvhio.role(b, "chest"); rel = wp[:, j] - wp[:, chest]
    v = np.linalg.norm(np.gradient(rel, dt, axis=0), axis=1); v = gauss(v[:, None], 1.2)[:, 0]
    lo = 2; hi = len(v) - 3; peak = lo + int(v[lo:hi].argmax())
    reach = np.linalg.norm(rel, axis=1); end = min(len(v) - 1, peak + int(.22 / dt))
    contact = peak + int(reach[peak:end + 1].argmax())
    # 预备终点：峰前速度降到峰值两成处
    w = peak
    while w > 0 and v[w] > v[peak] * .2: w -= 1
    r = contact
    while r < len(v) - 1 and v[r] > v[peak] * .25: r += 1
    return dict(windup=round(w * dt, 3), contact=round(contact * dt, 3), recover=round(min(len(v) - 1, r + int(.1 / dt)) * dt, 3), peakSpeed=round(float(v[peak]), 1))


def strikes(b):
    """连招里的每一次出手：四肢末端相对胸口的速度峰，取其后伸得最远的一刻。"""
    wr, wp = bvhio.forward(b); dt = b.frame_time; chest = bvhio.role(b, "chest"); head = bvhio.role(b, "head")
    height = np.percentile(wp[:, head, 1], 90); found = []
    for limb, floor_speed in (("rhand", 3.0), ("lhand", 3.0), ("rfoot", 3.6), ("lfoot", 3.6)):
        j = bvhio.role(b, limb); rel = wp[:, j] - wp[:, chest]
        v = gauss(np.linalg.norm(np.gradient(rel, dt, axis=0), axis=1)[:, None], 1.2)[:, 0] / height
        reach = np.linalg.norm(rel, axis=1); i = 2
        while i < len(v) - 2:
            if v[i] > floor_speed and v[i] >= v[i - 1] and v[i] >= v[i + 1]:
                # 脚要离地才算踢
                if "foot" in limb and wp[i, j, 1] < height * .22: i += 1; continue
                end = min(len(v) - 1, i + int(.2 / dt)); c = i + int(reach[i:end + 1].argmax())
                found.append((round(c * dt, 3), limb, float(v[i]))); i = end
            else: i += 1
    found.sort(); kept = []
    for t, limb, speed in found:
        if kept and t - kept[-1][0] < .2:
            if speed > kept[-1][2]: kept[-1] = (t, limb, speed)
            continue
        kept.append((t, limb, speed))
    return [dict(t=t, limb=limb) for t, limb, _ in kept if t > .12][:7]


def main():
    src, out = sys.argv[1], sys.argv[2]; os.makedirs(os.path.join(out, "Moves"), exist_ok=True)
    inhac = glob.glob(os.path.join(src, "inhac", "src", "*", "dataset"))[0]; moves = []; cache = {}
    for mid, name, kind, source, t0, t1, limb, extra in SINGLE:
        if source not in cache:
            b = bvhio.read(os.path.join(src, "cmu-raw", source + ".bvh")); b.data = b.data[2:]  # 去掉开头的 T 字帧
            cache[source] = (b,) + floor_and_stand([b])
        b, floor, stand, ankle = cache[source]
        a = int(round(t0 / b.frame_time)); e = min(b.frames - 1, int(round(t1 / b.frame_time)))
        c = clean(b, a, e, 1.6 if b.frame_time < .012 else .8, floor); bvhio.write(c, os.path.join(out, "Moves", mid + ".bvh"))
        item = dict(id=mid, name=name, kind=kind, limb=limb, duration=round((c.frames - 1) * c.frame_time, 3), standHip=round(stand, 3), ankle=round(ankle, 3),
                    credit=CMU % ("被试/段落 " + source))
        item.update(annotate(c, limb) or {}); item.update(extra); moves.append(item); print(mid, item.get("windup"), item.get("contact"), item["duration"])
    for mid, name, source, t0, t1, extra in COMBOS:
        if source not in cache:
            b = bvhio.read(os.path.join(src, "cmu-raw", source + ".bvh")); b.data = b.data[2:]
            cache[source] = (b,) + floor_and_stand([b])
        b, floor, stand, ankle = cache[source]
        a = int(round(t0 / b.frame_time)); e = min(b.frames - 1, int(round(t1 / b.frame_time)))
        c = clean(b, a, e, 1.4, floor); bvhio.write(c, os.path.join(out, "Moves", mid + ".bvh"))
        hits = strikes(c)
        if not hits: print(mid, "没有找到出手"); continue
        item = dict(id=mid, name=name, kind="attack", limb=hits[0]["limb"], duration=round((c.frames - 1) * c.frame_time, 3), standHip=round(stand, 3), ankle=round(ankle, 3),
                    windup=round(max(0, hits[0]["t"] - .22), 3), contact=hits[0]["t"], recover=hits[-1]["t"] + .3, hits=hits, combo=True, credit=CMU % ("被试/段落 " + source))
        item.update(extra); moves.append(item); print(mid, [(h["t"], h["limb"]) for h in hits], item["duration"])
    ual = os.path.join(src, "..", "ual", "bvh")
    for mid, name, kind, parts, limb, extra in (UAL if os.path.isdir(ual) else []):
        clip = None
        for part in parts:
            action, a, e = (part, 0, None) if isinstance(part, str) else part
            b = y_up(bvhio.read(os.path.join(ual, action + ".bvh")))
            b.data = b.data[a:(e if e is not None else b.frames)]
            if clip is None: clip = b
            else: clip.data = np.concatenate([clip.data, b.data[1:]])
        clip.names = [UAL_RENAME.get(n, n) for n in clip.names]
        floor, stand, ankle = floor_and_stand([clip]); floor = min(floor, 0.0) if abs(floor) < stand * .08 else floor
        yrow = clip.slices()[0][0] + [c[0].upper() for c in clip.channels[0] if c[1:].lower() == "position"].index("Y")
        clip.data[:, yrow] -= floor
        bvhio.write(clip, os.path.join(out, "Moves", mid + ".bvh"))
        item = dict(id=mid, name=name, kind="attack" if kind == "combo" else kind, limb=limb, duration=round((clip.frames - 1) * clip.frame_time, 3), standHip=round(stand, 3), ankle=round(ankle, 3),
                    credit=UAL_CREDIT % " + ".join(p if isinstance(p, str) else p[0] for p in parts))
        if kind == "combo":
            hits = strikes(clip)
            if hits: item.update(limb=hits[0]["limb"], windup=round(max(0, hits[0]["t"] - .2), 3), contact=hits[0]["t"], recover=hits[-1]["t"] + .3, hits=hits, combo=True)
        elif kind == "attack": item.update(annotate(clip, limb) or {})
        item.update(extra); moves.append(item); print(mid, item.get("windup"), item.get("contact"), item["duration"], item.get("hits") and [(h["t"], h["limb"]) for h in item["hits"]])
    for mid, name, result, folder, number, limb in PAIRS:
        pair = []
        for who in ("C0", "C1"):
            b = bvhio.read(os.path.join(inhac, folder, number + "_" + who + ".bvh")); b.offsets[0] = np.zeros(3); pair.append(b)
        floor, stand, ankle = floor_and_stand(pair)
        ids = (mid, mid + "_recv")
        for b, pid in zip(pair, ids):
            c = clean(b, 0, b.frames - 1, .7, floor); bvhio.write(c, os.path.join(out, "Moves", pid + ".bvh"))
        a = bvhio.read(os.path.join(out, "Moves", ids[0] + ".bvh"))
        item = dict(id=mid, name=name, kind="attack", limb=limb, duration=round((a.frames - 1) * a.frame_time, 3), standHip=round(stand, 3), ankle=round(ankle, 3),
                    pair=ids[1], result=result, height="high" if "Punch" in folder or "punch" in folder else "mid", credit=INHAC % (folder + " " + number))
        item.update(annotate(a, limb) or {}); moves.append(item)
        moves.append(dict(id=ids[1], name=name + "·对手", kind="react" if result == "hit" else "dodge" if result == "dodge" else "attack", limb="",
                          duration=item["duration"], standHip=round(stand, 3), ankle=round(ankle, 3), pairOf=mid, credit=item["credit"]))
        print(mid, item.get("windup"), item.get("contact"), item["duration"])
    for mid, name, kind, folder, number, who, t0, t1, extra in INHAC_SINGLE:
        b = bvhio.read(os.path.join(inhac, folder, number + "_" + who + ".bvh")); b.offsets[0] = np.zeros(3)
        floor, stand, ankle = floor_and_stand([b]); a = int(round(t0 / b.frame_time)); e = min(b.frames - 1, int(round(t1 / b.frame_time)))
        c = clean(b, a, e, 1.2, floor); bvhio.write(c, os.path.join(out, "Moves", mid + ".bvh"))
        item = dict(id=mid, name=name, kind=kind, limb="", duration=round((c.frames - 1) * c.frame_time, 3), standHip=round(stand, 3), ankle=round(ankle, 3), credit=INHAC % (folder + " " + number))
        item.update(extra); moves.append(item)
    json.dump(dict(fps=FPS, moves=moves), open(os.path.join(out, "moves.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(len(moves), "moves")


if __name__ == "__main__": main()
