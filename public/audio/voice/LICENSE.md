# Voice files

Every `.ogg` in this folder is a line of the story's dialogue (`src/story/script/*.js`), synthesised
offline by `scripts/voice/generate.py` and encoded as Opus (mono, 24 kHz, about 27 kbps).
`manifest.json` holds each line's length and a hash of what was rendered.

- Speech model: **Kokoro-82M** by hexgrad, <https://huggingface.co/hexgrad/Kokoro-82M>, released
  under the **Apache License 2.0**. The voices used (`hm_omega`, `hm_psi`, `hf_alpha`, `hf_beta`,
  `am_*`, `bm_*`, `bf_emma`, and weighted blends of them, see `src/story/script/cast.js`) ship with
  the model under the same licence.
- Grapheme-to-phoneme: misaki (MIT) with espeak-ng (GPL-3.0) as the fallback for unknown words.
  espeak-ng runs only on the developer's machine while rendering; nothing from it is distributed here.
- The script and the rendered audio are original to GTA LUMS. All characters are fictional; no real
  person's voice was cloned or imitated.

To regenerate, see the header of `scripts/voice/generate.py`.
