# Generates the eyes bot's voice: one clip per line in src/eyes-lines.json, plus
# public/assets/eyes/voice/voice.json with each line's text, duration and word start times.
#
#   uv run --python 3.12 --with "kokoro>=0.9.4" --with soundfile --with "misaki[en]" python tools/voice.py [voice]
#
# A " | " in a line adds a short pause there. Uses Kokoro (https://huggingface.co/hexgrad/Kokoro-82M) locally. Needs ffmpeg.

import json, subprocess, sys, tempfile
from pathlib import Path

import numpy as np
import soundfile as sf
from kokoro import KPipeline

ROOT = Path(__file__).resolve().parent.parent
SPEC = json.loads((ROOT / "src/eyes-lines.json").read_text())
VOICE = sys.argv[1] if len(sys.argv) > 1 else SPEC["voice"]
SPEED = SPEC.get("speed", 1.0)
OUT = ROOT / "public/assets/eyes/voice"
RATE = 24000

OUT.mkdir(parents=True, exist_ok=True)
for old in OUT.glob("*.mp3"):
    old.unlink()
pipeline = KPipeline(lang_code=VOICE[0], repo_id="hexgrad/Kokoro-82M")
manifest = {"voice": VOICE, "speed": SPEED, "lines": {}}  # the browser voices link summaries to match

PAUSE = 0.2  # seconds of extra silence for each " | ", on top of the natural gap

for key, spoken in SPEC["lines"].items():
    text = " ".join(spoken.replace("|", " ").split())
    chunks, words, offset = [], [], 0.0
    segments = [s.strip() for s in spoken.split("|")]
    results = []
    for i, segment in enumerate(segments):
        if i:
            results.append(None)  # a pause
        results.extend(pipeline(segment, voice=VOICE, speed=SPEED))
    for result in results:
        if result is None:
            silence = np.zeros(int(PAUSE * RATE), dtype=np.float32)
            chunks.append(silence)
            offset += PAUSE
            continue
        audio = result.audio.numpy()
        # Kokoro's tokens split punctuation off; glue tokens back into the caption's words.
        current = None
        for tok in result.tokens or []:
            if current is None:
                start = tok.start_ts if tok.start_ts is not None else (words[-1]["start"] + 0.25 if words else 0)
                current = {"text": "", "start": round(offset + start, 3)}
            current["text"] += tok.text
            if tok.whitespace:
                words.append(current)
                current = None
        if current:
            words.append(current)
        chunks.append(audio)
        offset += len(audio) / RATE
    audio = np.concatenate(chunks)
    name = f"{key}.mp3"
    with tempfile.NamedTemporaryFile(suffix=".wav") as wav:
        sf.write(wav.name, audio, RATE)
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", wav.name, "-b:a", "64k", str(OUT / name)], check=True)
    # Merge stray punctuation tokens into the word before them.
    merged = []
    for w in words:
        if merged and not any(ch.isalnum() for ch in w["text"]):
            merged[-1]["text"] += w["text"]
        else:
            merged.append(w)
    manifest["lines"][key] = {"text": text, "src": name, "duration": round(len(audio) / RATE, 3), "words": merged}
    print(f"{key}: {len(audio) / RATE:.1f}s, {len(merged)} words")

(OUT / "voice.json").write_text(json.dumps(manifest, indent=2) + "\n")
print(f"Wrote {OUT / 'voice.json'} ({VOICE})")
