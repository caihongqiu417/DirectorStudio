"""合成对战用的音效（拳脚风声、轻重击打、施法、雷、火、冰、风、金、倒地），不使用外部素材。用法：python sfx.py <Fight 目录>"""
import sys, os, wave
import numpy as np
R = 48000; rng = np.random.default_rng(7)
def env(n, attack, decay): t = np.arange(n) / R; return np.minimum(1, t / max(attack, 1e-4)) * np.exp(-t / decay)
def lowpass(x, hz):
    a = np.exp(-2 * np.pi * hz / R); y = np.zeros_like(x); s = 0.0
    for i in range(len(x)): s = a * s + (1 - a) * x[i]; y[i] = s
    return y
def noise(n): return rng.standard_normal(n)
def tone(n, f0, f1): t = np.arange(n) / R; f = f0 * (f1 / f0) ** (t / (n / R)); return np.sin(2 * np.pi * np.cumsum(f) / R)
def save(name, x, gain=.8):
    x = x / max(1e-9, np.abs(x).max()) * gain
    with wave.open(os.path.join(out, name + ".wav"), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(R); w.writeframes((x * 32767).astype(np.int16).tobytes())
out = os.path.join(sys.argv[1], "Sfx"); os.makedirs(out, exist_ok=True)
n = int(.22 * R); save("whoosh", (noise(n) - lowpass(noise(n), 300)) * np.sin(np.pi * np.arange(n) / n) ** 2 * tone(n, 3, 3) ** 0 * .9, .35)
n = int(.2 * R); save("hit_light", lowpass(noise(n), 1800) * env(n, .001, .03) * 1.2 + tone(n, 170, 70) * env(n, .001, .05), .7)
n = int(.5 * R); save("hit_heavy", lowpass(noise(n), 900) * env(n, .001, .06) * 1.3 + tone(n, 110, 38) * env(n, .001, .14) * 1.4 + lowpass(noise(n), 5000) * env(n, .0005, .012) * .8, .95)
n = int(.7 * R); t = np.arange(n) / R; save("cast", (tone(n, 300, 900) + tone(n, 450, 1350) * .6 + noise(n) * .15) * (t / (n / R)) ** 2 * np.minimum(1, (n / R - t) / .05), .4)
n = int(1.1 * R); save("thunder", lowpass(noise(n), 6000) * env(n, .0005, .03) * 1.5 + lowpass(noise(n), 260) * env(n, .02, .35) * 2.2, .95)
n = int(.8 * R); save("fire", lowpass(noise(n), 700) * env(n, .01, .22) * 1.6 + lowpass(noise(n), 3000) * env(n, .03, .3) * .5, .8)
n = int(.7 * R); crack = np.zeros(n)
for k in range(18): i = int(rng.uniform(0, .35) * R); m = int(.03 * R); crack[i:i + m] += tone(m, rng.uniform(2500, 6000), rng.uniform(1500, 3000)) * env(m, .0005, .008)
save("frost", crack + lowpass(noise(n), 2500) * env(n, .002, .05) * .6, .7)
n = int(1.0 * R); t = np.arange(n) / R; save("wind", (noise(n) - lowpass(noise(n), 200)) * lowpass(np.abs(np.sin(2 * np.pi * 3.2 * t)), 30)[:n] * np.sin(np.pi * t / (n / R)), .5)
n = int(.9 * R); save("gold", (tone(n, 880, 880) + tone(n, 1320, 1320) * .6 + tone(n, 1760, 1760) * .35) * env(n, .002, .25) + lowpass(noise(n), 500) * env(n, .001, .08), .6)
n = int(.45 * R); save("fall", lowpass(noise(n), 500) * env(n, .002, .07) * 1.5 + tone(n, 80, 45) * env(n, .002, .1), .8)
print(sorted(os.listdir(out)))
