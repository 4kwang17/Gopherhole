"""
Narration for the demo video, spoken by Kokoro (an open-weight text-to-speech model).

    python video/narrate.py speak   # writes one WAV per scene and timing.json
    python video/narrate.py mix     # lays the scene WAVs under the recorded clips

Run it with a Python that has kokoro-onnx, soundfile and numpy installed, and point
KOKORO_DIR at a folder holding kokoro-v1.0.onnx and voices-v1.0.bin
(github.com/thewh1teagle/kokoro-onnx, release model-files-v1.0).

The text is in video/narration.json. Scenes keep the lengths record.cjs gave them,
except the kiro scene, whose steps record.cjs times from timing.json.
"""
import json
import os
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

HERE = Path(__file__).resolve().parent
WORK = HERE / '.work'
OUT_DIR = WORK / 'narration'
CLIPS = WORK / 'clips'
VIDEO = HERE / 'out' / 'gopherhole-demo.mp4'
NARRATED = HERE / 'out' / 'gopherhole-demo-narrated.mp4'
ORDER = ['title', 'bloat', 'tree', 'gopher', 'mcp', 'replay', 'results', 'canaries', 'kiro', 'outro']
SEGMENT_GAP = 0.45  # silence between the kiro scene's segments, in seconds
RATE = 24000


def config():
    return json.loads((HERE / 'narration.json').read_text(encoding='utf-8'))


def speak():
    from kokoro_onnx import Kokoro

    kdir = Path(os.environ.get('KOKORO_DIR', '.'))
    kokoro = Kokoro(str(kdir / 'kokoro-v1.0.onnx'), str(kdir / 'voices-v1.0.bin'))
    cfg = config()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    timing = {'rate': RATE, 'lead': cfg['lead'], 'gap': SEGMENT_GAP, 'scenes': {}}
    for name in ORDER:
        parts = []
        lengths = []
        for text in cfg['scenes'][name]:
            audio, rate = kokoro.create(text, voice=cfg['voice'], speed=cfg['speed'], lang='en-us', sentence_pause=0.32)
            assert rate == RATE, rate
            parts.append(audio.astype(np.float32))
            lengths.append(len(audio) / RATE)
        gap = np.zeros(int(SEGMENT_GAP * RATE), dtype=np.float32)
        joined = parts[0]
        for part in parts[1:]:
            joined = np.concatenate([joined, gap, part])
        sf.write(OUT_DIR / f'{name}.wav', joined, RATE)
        timing['scenes'][name] = {'seconds': round(len(joined) / RATE, 3), 'segments': [round(x, 3) for x in lengths]}
    (OUT_DIR / 'timing.json').write_text(json.dumps(timing, indent=2) + '\n')
    for name in ORDER:
        t = timing['scenes'][name]
        clip = CLIPS / f'{ORDER.index(name) + 1:02d}-{name}.mp4'
        room = probe(clip) - cfg['lead'] if clip.exists() else float('nan')
        flag = '' if t['seconds'] <= room else '  TOO LONG'
        print(f"{name:9} speech {t['seconds']:5.1f} s   room {room:5.1f} s{flag}")


def probe(file):
    out = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(file)],
                         capture_output=True, text=True, check=True)
    return float(out.stdout.strip())


def mix():
    cfg = config()
    total = probe(VIDEO)
    track = np.zeros(int((total + 1) * RATE), dtype=np.float32)
    at = 0.0
    for name in ORDER:
        clip = CLIPS / f'{ORDER.index(name) + 1:02d}-{name}.mp4'
        length = probe(clip)
        audio, rate = sf.read(OUT_DIR / f'{name}.wav', dtype='float32')
        assert rate == RATE, rate
        start = int((at + cfg['lead']) * RATE)
        end = min(start + len(audio), int((at + length) * RATE))
        if start + len(audio) > int((at + length) * RATE):
            print(f'warning: {name} narration runs past its clip by {(start + len(audio)) / RATE - (at + length):.2f} s; cut', file=sys.stderr)
        track[start:end] += audio[: end - start]
        at += length
    track = track[: int(total * RATE)]
    wav = OUT_DIR / 'full.wav'
    sf.write(wav, track, RATE)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(VIDEO), '-i', str(wav),
                    '-map', '0:v', '-map', '1:a', '-c:v', 'copy',
                    '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '48000', '-ac', '2', '-c:a', 'aac', '-b:a', '160k',
                    '-movflags', '+faststart', str(NARRATED)], check=True)
    print(f'{NARRATED}  {probe(NARRATED):.1f} s')


if __name__ == '__main__':
    {'speak': speak, 'mix': mix}[sys.argv[1] if len(sys.argv) > 1 else 'speak']()
