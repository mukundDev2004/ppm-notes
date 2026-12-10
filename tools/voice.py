"""Narrate every block of data/notes.json with Kokoro, in a male and a female voice (PITCH < 1 lowers the pitch).

Run with Orbit's voice venv (kokoro-onnx, numpy, PyAV):
    ~/Projects/orbit/voice/.venv/bin/python -I tools/voice.py [--voices male,female] [--only u3s1]

Pitch: synthesise at speed / PITCH (faster), then reinterpret the samples at rate * PITCH, which lowers
the pitch by 10% and restores the original pace. Clips are resampled to 24 kHz mono AAC (.m4a), cached by
a hash of voice + text, and listed in audio/manifest.js. Runs entirely on this PC.
"""
import argparse
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODELS = Path("~/.local/share/orbit/models").expanduser()
VOICES = {"male": ("bm_george", "en-gb"), "female": ("bf_emma", "en-gb")}
PITCH = 1.0
SPEED = 1.0
OUT_RATE = 24000
BITRATE = 40000


def encode(samples, rate, path):
    import av
    import numpy as np
    pcm = (np.clip(samples, -1, 1) * 32767).astype("int16").reshape(1, -1)
    frame = av.AudioFrame.from_ndarray(pcm, format="s16", layout="mono")
    frame.sample_rate = rate
    resampler = av.AudioResampler(format="fltp", layout="mono", rate=OUT_RATE)
    parts = [f.to_ndarray().reshape(-1) for f in resampler.resample(frame) + resampler.resample(None)]
    data = np.concatenate(parts).astype("float32")
    size = 1024
    data = np.pad(data, (0, (-len(data)) % size + size))
    container = av.open(str(path), "w", format="mp4")
    stream = container.add_stream("aac", rate=OUT_RATE)
    stream.bit_rate = BITRATE
    stream.layout = "mono"
    for k in range(0, len(data), size):
        f = av.AudioFrame.from_ndarray(data[k:k + size].reshape(1, -1), format="fltp", layout="mono")
        f.sample_rate = OUT_RATE
        f.pts = k
        for packet in stream.encode(f):
            container.mux(packet)
    for packet in stream.encode(None):
        container.mux(packet)
    container.close()


def trim(x, level=0.012, pad=1000):
    import numpy as np
    loud = np.flatnonzero(np.abs(x) > level)
    return x if loud.size == 0 else x[max(0, loud[0] - pad): loud[-1] + pad]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--voices", default="male,female")
    ap.add_argument("--only", default="", help="block id prefix, e.g. u3s1")
    args = ap.parse_args()
    import numpy as np
    from kokoro_onnx import Kokoro

    data = json.loads((ROOT / "data" / "notes.json").read_text(encoding="utf-8"))
    blocks = [b for u in data["units"] for s in u["sections"] for b in s["blocks"] if b["id"].startswith(args.only)]
    manifest_path = ROOT / "audio" / "manifest.json"
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}
    kokoro = Kokoro(str(MODELS / "kokoro-v1.0.onnx"), str(MODELS / "voices-v1.0.bin"))

    for key in args.voices.split(","):
        voice, lang = VOICES[key]
        out = ROOT / "audio" / key
        out.mkdir(parents=True, exist_ok=True)
        table = manifest.setdefault(key, {})
        for n, b in enumerate(blocks, 1):
            digest = hashlib.sha1(f"{voice}|{SPEED}|{PITCH}|{b['say']}".encode()).hexdigest()[:10]
            name = f"{b['id']}.{digest}.m4a"
            if table.get(b["id"], [None])[0] == name and (out / name).exists():
                continue
            samples, rate = kokoro.create(b["say"], voice=voice, speed=SPEED / PITCH, lang=lang)
            samples = trim(np.asarray(samples, dtype="float32"))
            out_rate = int(rate * PITCH)
            encode(samples, out_rate, out / name)
            old = table.get(b["id"], [None])[0]
            if old and old != name and (out / old).exists():
                (out / old).unlink()
            table[b["id"]] = [name, round(len(samples) / out_rate, 2)]
            print(f"{key} {n}/{len(blocks)} {b['id']} {table[b['id']][1]}s", file=sys.stderr, flush=True)
            manifest_path.write_text(json.dumps(manifest))
    if not args.only:
        live = {b["id"] for u in data["units"] for s in u["sections"] for b in s["blocks"]}
        for key, table in manifest.items():
            for bid in [k for k in table if k not in live]:
                del table[bid]
            keep = {v[0] for v in table.values()}
            for f in (ROOT / "audio" / key).glob("*.m4a"):
                if f.name not in keep:
                    f.unlink()
    manifest_path.write_text(json.dumps(manifest))
    (ROOT / "audio" / "manifest.js").write_text("window.PPM_AUDIO=" + json.dumps(manifest) + ";\n")
    print("done", {k: round(sum(v[1] for v in t.values()) / 60, 1) for k, t in manifest.items()}, file=sys.stderr)


if __name__ == "__main__":
    main()
