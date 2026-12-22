"""audio.py timeline.json voiced.wav clean.wav : places the narration and soft, synthesized interface sounds (no music)."""
import json, sys
import numpy as np, soundfile as sf, scipy.signal as ss
SR = 48000; T = json.load(open(sys.argv[1])); N = int(T["dur"] * SR); rng = np.random.default_rng(3)
t = lambda d: np.arange(int(d * SR)) / SR
def click(): x = t(.05); return .5 * np.sin(2 * np.pi * 1900 * x) * np.exp(-x * 150) + .3 * np.sin(2 * np.pi * 850 * x) * np.exp(-x * 110)
def pop(): x = t(.13); return .55 * np.sin(2 * np.pi * (420 * x + 1500 * x ** 2)) * np.exp(-x * 34)
def whoosh():
    x = t(.34); n = ss.sosfilt(ss.butter(2, [350, 2600], "band", fs=SR, output="sos"), rng.normal(0, 1, len(x))); return .28 * n * np.sin(np.pi * x / x[-1]) ** 2
def chime():
    x = t(1.4); return sum(a * np.sin(2 * np.pi * f * np.maximum(0, x - d)) * np.exp(-np.maximum(0, x - d) * 4) * (x >= d) for f, a, d in ((659, .22, 0), (880, .2, .09), (1319, .14, .18)))
snd = {"click": click(), "pop": pop(), "whoosh": whoosh(), "chime": chime()}
fx = np.zeros(N + SR * 2)
for at, k in T["sfx"]: i = int(at * SR); s = snd[k]; fx[i:i + len(s)] += s
fx = fx[:N]
v = np.zeros(N + SR * 5)
for l in T["said"]:
    x, sr = sf.read(l["wav"]); x = ss.resample_poly(x, SR, sr); x = ss.sosfilt(ss.butter(2, 70, "high", fs=SR, output="sos"), x)
    x = x / (np.sqrt(np.mean(x[np.abs(x) > .02] ** 2)) + 1e-9) * .12   # every line equally loud
    i = int(l["t"] * SR); v[i:i + len(x)] += x
v = v[:N]
env = ss.sosfiltfilt(ss.butter(1, 6, fs=SR, output="sos"), np.abs(v)); duck = 1 - .55 * np.clip(env / .05, 0, 1)
stereo = lambda x: np.stack([x, x], 1).astype(np.float32)
sf.write(sys.argv[2], stereo(np.tanh((v + fx * .05 * duck / .25) * 1.0)), SR)
sf.write(sys.argv[3], stereo(fx * .45), SR)
