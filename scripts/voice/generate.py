#!/usr/bin/env python3
"""Render the story's voiced lines to public/audio/voice/<line-id>.ogg (Opus, mono, 24 kHz).

Voices: Kokoro-82M (Apache-2.0, https://huggingface.co/hexgrad/Kokoro-82M), run locally on the CPU.
The lines come from src/story/script/*.js through scripts/voice/export-lines.mjs, so the script data
is the only source of truth. Only lines whose text, voice or processing changed are re-rendered
(see manifest.json, which the game also reads for each line's duration).

Setup (once, Python 3.10-3.12):
    python3 -m venv .venv-voice && .venv-voice/bin/pip install "kokoro>=0.9" soundfile "numpy<2"
    # Intel Macs are stuck on torch 2.2: also pin "transformers<4.50"
Run from the repo root:
    .venv-voice/bin/python scripts/voice/generate.py            # changed lines only
    .venv-voice/bin/python scripts/voice/generate.py --all      # everything
    .venv-voice/bin/python scripts/voice/generate.py --only pro.open.03 h1.intro
The first run downloads the model and voices from Hugging Face (about 330 MB, no account needed).

Voice specs (cast.js): a Kokoro voice id ("hf_beta") or a weighted blend of voice style vectors
("am_onyx*0.6+hm_omega*0.4"). Blending the Hindi voices (hf_*, hm_*) into the English ones gives the
supporting cast a South Asian accent while keeping them distinct from each other.
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys

import numpy as np
import soundfile as sf

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'public', 'audio', 'voice')
MANIFEST = os.path.join(OUT, 'manifest.json')
SR = 24000
PROCESS_VERSION = 3  # bump when the processing below changes, to re-render everything

# Romanised Urdu and campus words, respelled so the English G2P says them well. Applied to the spoken
# text after a line's own `say`. Whole words only, case kept for the first letter.
RESPELL = {
    'dani': 'Danny', 'dogar': 'Dogger', 'jugnu': 'Joognoo', 'shani': 'Shaani', 'sahab': 'saahab',
    'bhai': 'bhaai', 'beta': 'baytaa', 'lakh': 'laakh', 'jani': 'jaani', 'oye': 'oyay', 'chacha': 'chaachaa',
    'kya': 'kyaa', 'nahi': 'nahee', 'acha': 'achchha', 'taara': 'taaraa', 'parcha': 'parchaa', 'khoob': 'khoob',
    'bohat': 'bohot', 'khoka': 'Khokhaa', 'bachon': 'bachchon', 'jaan': 'jaan', 'gaari': 'gaarree', 'dikhao': 'dikhaao',
}
ACRONYMS = {'PDC': 'P D C', 'SSE': 'S S E', 'SDSB': 'S D S B', 'GPU': 'G P U', 'USB': 'U S B', 'PR': 'P R', 'AC': 'A C'}
NUMWORD = {'1': 'one', '2': 'two', '3': 'three', '4': 'four', '5': 'five', '6': 'six', '7': 'seven'}


def speakable(text):
    t = re.sub(r'\b([MF])([1-7])\b', lambda m: f'{m.group(1)} {NUMWORD[m.group(2)]}', text)
    for k, v in ACRONYMS.items():
        t = re.sub(rf'\b{k}\b', v, t)

    def rep(m):
        w = m.group(0)
        r = RESPELL.get(w.lower())
        if not r:
            return w
        return r[0].upper() + r[1:] if w[0].isupper() else r
    return re.sub(r"[A-Za-z]+", rep, t)


def load_lines():
    js = subprocess.run(['node', os.path.join('scripts', 'voice', 'export-lines.mjs')], cwd=ROOT, check=True, capture_output=True, text=True).stdout
    return json.loads(js)


def line_hash(l):
    key = json.dumps([speakable(l['say']), l['voice'], l['speed'], l['phone'], PROCESS_VERSION])
    return hashlib.sha1(key.encode()).hexdigest()[:12]


class Voices:
    def __init__(self):
        from kokoro import KPipeline
        self.pipe = KPipeline(lang_code='a', repo_id='hexgrad/Kokoro-82M')
        self.cache = {}

    def style(self, spec):
        """'hf_beta' or 'am_onyx*0.6+hm_omega*0.4' -> a voice tensor."""
        if spec in self.cache:
            return self.cache[spec]
        total, acc = 0.0, None
        for part in spec.split('+'):
            name, _, w = part.partition('*')
            w = float(w or 1)
            v = self.pipe.load_voice(name.strip()) * w
            acc = v if acc is None else acc + v
            total += w
        self.cache[spec] = acc / total
        return self.cache[spec]

    def say(self, text, spec, speed):
        chunks = [r.audio for r in self.pipe(text, voice=self.style(spec), speed=speed) if r.audio is not None]
        parts = [c.numpy() if hasattr(c, 'numpy') else np.asarray(c) for c in chunks]
        if not parts:
            return np.zeros(int(SR * 0.3), dtype=np.float32)
        gap = np.zeros(int(SR * 0.12), dtype=np.float32)
        out = []
        for i, p in enumerate(parts):
            if i:
                out.append(gap)
            out.append(p.astype(np.float32))
        return np.concatenate(out)


def trim(a, thresh=0.012, pad=0.06):
    idx = np.where(np.abs(a) > thresh)[0]
    if not len(idx):
        return a
    s = max(0, idx[0] - int(SR * pad))
    e = min(len(a), idx[-1] + int(SR * pad * 2))
    return a[s:e]


def phone_filter(a):
    """Telephone band (300-3400 Hz) with a touch of saturation, done in the frequency domain."""
    n = len(a)
    spec = np.fft.rfft(a)
    f = np.fft.rfftfreq(n, 1 / SR)
    lo = 1 / (1 + (300 / np.maximum(f, 1)) ** 4)
    hi = 1 / (1 + (f / 3400) ** 4)
    mid = 1 + 0.35 * np.exp(-((f - 1800) / 600) ** 2)  # a little presence bump
    b = np.fft.irfft(spec * lo * hi * mid, n)
    b = np.tanh(b * 2.2) / np.tanh(2.2)
    return b.astype(np.float32)


def normalise(a, rms_db=-19.0, peak=0.89):
    rms = np.sqrt(np.mean(a ** 2)) + 1e-9
    g = 10 ** (rms_db / 20) / rms
    a = a * g
    m = np.max(np.abs(a)) + 1e-9
    if m > peak:
        a = a * (peak / m)
    return a.astype(np.float32)


def fade(a, ms=12):
    k = min(len(a) // 2, int(SR * ms / 1000))
    if k > 0:
        r = np.linspace(0, 1, k, dtype=np.float32)
        a[:k] *= r
        a[-k:] *= r[::-1]
    return a


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--all', action='store_true', help='re-render every line')
    ap.add_argument('--only', nargs='*', help='line ids or id prefixes to render')
    ap.add_argument('--dry', action='store_true', help='list what would be rendered')
    args = ap.parse_args()

    os.makedirs(OUT, exist_ok=True)
    lines = load_lines()
    man = {'v': 1, 'lines': {}}
    if os.path.exists(MANIFEST):
        with open(MANIFEST) as fh:
            man = json.load(fh)
    old = man.get('lines', {})
    todo = []
    for l in lines:
        h = line_hash(l)
        path = os.path.join(OUT, f"{l['id']}.ogg")
        want = args.all or old.get(l['id'], {}).get('h') != h or not os.path.exists(path)
        if args.only:
            want = any(l['id'] == o or l['id'].startswith(o + '.') or l['id'].startswith(o) for o in args.only)
        if want:
            todo.append((l, h, path))
    print(f'{len(lines)} lines, {len(todo)} to render', flush=True)
    if args.dry:
        for l, _, _ in todo:
            print(' ', l['id'], l['voice'], speakable(l['say']))
        return
    voices = Voices() if todo else None
    new = {}
    for i, (l, h, path) in enumerate(todo):
        a = voices.say(speakable(l['say']), l['voice'], l['speed'])
        a = trim(a)
        if l['phone']:
            a = phone_filter(a)
        a = fade(normalise(a))
        sf.write(path, a, SR, format='OGG', subtype='OPUS', compression_level=0.92)
        new[l['id']] = {'d': round(len(a) / SR, 2), 'h': h}
        print(f"[{i + 1}/{len(todo)}] {l['id']} {new[l['id']]['d']}s", flush=True)
    keep = {l['id'] for l in lines}
    lines_out = {}
    for l in lines:
        e = new.get(l['id']) or old.get(l['id'])
        if e:
            lines_out[l['id']] = e
    # files of lines that no longer exist
    for f in os.listdir(OUT):
        if f.endswith('.ogg') and f[:-4] not in keep:
            os.remove(os.path.join(OUT, f))
    man = {'v': 1, 'model': 'Kokoro-82M', 'lines': dict(sorted(lines_out.items()))}
    with open(MANIFEST, 'w') as fh:
        json.dump(man, fh, separators=(',', ':'))
    total = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT))
    print(f'done: {len(lines_out)} lines, {total / 1e6:.1f} MB in {os.path.relpath(OUT, ROOT)}')


if __name__ == '__main__':
    sys.exit(main())
