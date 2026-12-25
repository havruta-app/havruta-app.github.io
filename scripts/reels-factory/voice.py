"""Hebrew narration for the reels: Chatterbox Multilingual v3 (Resemble AI, MIT) with its published Hebrew voice.
Every line is said from hand-checked vowel marks (voice-lines.json), then a Hebrew speech recognizer (ivrit.ai Whisper)
listens to it. A take that is not understood is said again, and the clearest take wins.

  python voice.py OUT_DIR [shard/shards] [--redo=01-3,02-1]     setup: see README.md (HAVRUTA_TTS = the models' folder)
"""
import json, os, re, sys, unicodedata
from pathlib import Path
HERE, OUT, T = Path(__file__).parent, Path(sys.argv[1]), Path(os.environ["HAVRUTA_TTS"])
if (T / "cs").exists(): sys.path.insert(0, str(T / "cs"))
import librosa, numpy as np, soundfile as sf, torch
from faster_whisper import WhisperModel
import chatterbox.models.tokenizers.tokenizer as TK, chatterbox.mtl_tts as M

torch.set_num_threads(int(os.environ.get("THREADS", 4)))
TK.add_hebrew_diacritics = lambda s: s   # the marks are already in the text
_l, _t = M.load_safetensors, torch.load
M.load_safetensors = lambda p, *a, **k: _l(str(p).replace("t3_mtl23ls_v2", "t3_mtl23ls_v3"), *a, **k)
def _load(p, *a, **k):
    d = _t(p, *a, **k)
    return {**{x: v for x, v in d.items() if x.startswith("tokenizer.")}, **_l(str(T / "m/cbx/s3gen_v3.safetensors"))} if str(p).endswith("s3gen.pt") else d
torch.load = _load
tts = M.ChatterboxMultilingualTTS.from_local(T / "m/cbx", "cpu"); tts.prepare_conditionals(str(T / "m/he_m1.flac"), exaggeration=0.5)
ear = WhisperModel(str(T / "m/ivrit"), device="cpu", compute_type="int8", cpu_threads=int(os.environ.get("THREADS", 4)))

NUM = {"2009": "אלפיים ותשע", "95": "תשעים וחמש", "17": "שבע עשרה", "100": "מאה", "וואטסאפ": "ווטסאפ"}
def skeleton(s):
    """Letters as heard: no marks, no silent-letter spelling differences (מוודל = מודל, חברותה = חברותא)."""
    s = re.sub("[\u0591-\u05c7]", "", unicodedata.normalize("NFD", s))
    for a, b in NUM.items(): s = s.replace(a, b)
    s = re.sub(r"[^\w\s]", "", s); s = re.sub(r"[אהוי]", "", s).translate(str.maketrans("ךםןףץקטשׂ", "כמנפצכתשש"))
    return re.sub(r"\s+", "", s)
def dist(a, b):
    p = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        q = [i]
        for j, y in enumerate(b, 1): q.append(min(p[j] + 1, q[-1] + 1, p[j - 1] + (x != y)))
        p = q
    return p[-1] / max(1, len(a))
def listen(x):
    seg = list(ear.transcribe(librosa.resample(x, orig_sr=tts.sr, target_sr=16000), language="he", beam_size=5, word_timestamps=True)[0])
    return " ".join(s.text.strip() for s in seg), [w for s in seg for w in s.words]
def clean(x, words):
    """Cut silence and anything after the last word, with soft ends, never into speech."""
    e = librosa.feature.rms(y=x, frame_length=960, hop_length=240)[0]; loud = np.where(e > max(e) * 0.03)[0]
    a, b = max(0, loud[0] * 240 - 1200), min(len(x), loud[-1] * 240 + 3600)
    if words: b = min(b, int((words[-1].end + 0.45) * tts.sr))
    x = x[a:b].copy(); f = 480; x[:f] *= np.linspace(0, 1, f); x[-f * 3:] *= np.linspace(1, 0, f * 3)
    return x, a / tts.sr

# Every reel ends with the same words. The recognizer cannot tell "ba-BIYO" from "ba-BAYO" (no vowels in Hebrew text),
# so this one recording was checked by its vowel formants and is joined to the end of each closing line.
END, end_wav = unicodedata.normalize("NFD", "הַקִּישּׁוּר בַּבַּאיְוֹ."), sf.read(HERE / "link-in-bio.wav", dtype="float32")[0]
level = lambda x: np.sqrt(np.mean(x[np.abs(x) > 0.02] ** 2))

lines = json.loads(Path(os.environ.get("VOICE_LINES", HERE / "voice-lines.json")).read_text()); OUT.mkdir(parents=True, exist_ok=True)
i, n = map(int, (sys.argv[2] if len(sys.argv) > 2 and "/" in sys.argv[2] else "0/1").split("/"))
redo = next((a[7:].split(",") for a in sys.argv if a.startswith("--redo=")), [])
for k, (key, text) in enumerate(lines.items()):
    if redo and key not in redo or not redo and (k % n != i or (OUT / f"{key}.wav").exists()): continue
    closing = text.endswith(END); text = text.removesuffix(END).strip()
    best = None; want = skeleton(text); words = len(text.split())
    for take in range(6 if redo else 4):
        torch.manual_seed(1000 + 37 * take + (500 if redo else 0) + k)
        x = tts.generate(text, language_id="he", cfg_weight=0.5, exaggeration=0.5, temperature=0.65).squeeze().numpy()
        heard, w = listen(x); y, off = clean(x, w); err = dist(want, skeleton(heard)); pace = words / (len(y) / tts.sr)
        conf = float(np.mean([z.probability for z in w])) if w else 0
        gap = max([b.start - a.end for a, b in zip(w, w[1:])], default=0)
        score = err + 0.25 * (1 - conf) + max(0, 1.2 - pace) * 0.3 + max(0, pace - 3.6) * 0.3 + max(0, gap - 0.9) * 0.3
        if best is None or score < best[0]:
            best = (score, take)
            sf.write(OUT / f"{key}.wav", y, tts.sr)
            (OUT / f"{key}.json").write_text(json.dumps({"text": text, "heard": heard, "err": round(err, 3), "conf": round(conf, 2), "pace": round(pace, 2), "dur": round(len(y) / tts.sr, 3),
                "words": [[z.word.strip(), round(z.start - off, 2), round(z.end - off, 2)] for z in w]}, ensure_ascii=False))
        if score < 0.05 or err < 0.02 and conf > 0.88 and gap < 1.0 and pace < 3.8: break
    if closing:
        y, j = sf.read(OUT / f"{key}.wav", dtype="float32")[0], json.loads((OUT / f"{key}.json").read_text()); at = len(y) / tts.sr + 0.16
        y = np.concatenate([y, np.zeros(int(0.16 * tts.sr), np.float32), end_wav * level(y) / level(end_wav)]); sf.write(OUT / f"{key}.wav", y, tts.sr)
        j.update(text=f"{text} {END}", dur=round(len(y) / tts.sr, 3), words=j["words"] + [["הקישור", round(at + 0.05, 2), round(at + 0.58, 2)], ["בביו.", round(at + 0.6, 2), round(at + 1.2, 2)]])
        (OUT / f"{key}.json").write_text(json.dumps(j, ensure_ascii=False))
    j = json.loads((OUT / f"{key}.json").read_text()); print(key, j["err"], j["conf"], j["pace"], j["dur"], "takes", take + 1, "|", j["heard"], flush=True)
