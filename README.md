# PPM Notes

Narrated, animated study notes for **Principles and Practices of Management (BBA101)**, Units 1-4.

Live site: https://mukunddev2004.github.io/ppm-notes/

- **Video mode**: each section plays as an animated slide; every part is narrated.
- **Notes mode**: the full written notes, with "read aloud" and "watch from here" on every section.
- Skip to any part, jump between video and notes at the same point, male or female voice,
  speed 0.75x-2x, three themes each in light and dark. Built for phones first; works offline once loaded.
- Keyboard: Space play/pause, Left/Right part, Shift+Left/Right section, N notes, V video.

"TB" marks topics added from the textbook because the class notes did not cover them.

## Build

```sh
python3 tools/build.py                                                  # content/*.md -> data/notes.js
~/Projects/orbit/voice/.venv/bin/python -I tools/voice.py               # narration (Kokoro, local)
```

Narration is generated on this PC with Kokoro (`bm_george` and `bf_emma`), pitched 10% lower,
encoded as 24 kHz mono AAC. Only changed blocks are re-synthesised. Edit `content/unit-*.md`,
rebuild, regenerate, commit.
