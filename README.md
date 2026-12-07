# StrumType

## Live site

[Open StrumType](https://remingtonkim.github.io/strumtype/)

## Run locally

StrumType is a static web app and does not require installing packages or
building. With Python 3 installed, run this from the project directory:

```sh
python3 -m http.server 4173
```

Then open [http://localhost:4173](http://localhost:4173) in a browser. Stop the
server with `Ctrl+C`.

Choose a font from the left panel, then click a letter to edit its preset
letterform on an 8 × 8 grid. Select **Blank** to start with empty letterforms
and build the alphabet yourself by adding control points. Click a grid point
to add a control point and drag its width and height handles. **Play Sound**
processes the eight vertical lines in order. On each line, every semitone
position with thickness plays simultaneously, with volume scaled to its width.
The **Playback speed** slider adjusts speed from 0.25×–4× (default 1×).
Vertical position maps across two octaves from middle C (C4) at the bottom to
C6 at the top; the currently sounding line is highlighted light blue.
On the **Alphabet** tab, **Play Alphabet** plays A–Z in order with a short
80 ms pause between letters. Its playback speed is adjustable from 0.25×–4×
(default 2×); use **Pause**/**Resume** to control playback, and the active
letter is highlighted in the alphabet grid.
**Show Lines** toggles the thin baseline strokes in the alphabet preview,
poster, and OTF export. **Reset all letters** restores the alphabet from the
selected font. Export the alphabet or typed text as an 18 × 24 inch PDF. The
project credit and description appear at the lower-left of the website and each
PDF; the description is also included in the PDF metadata.

Use the **Typing** tab to compose with the edited capitals. Letters are
displayed as capitals regardless of whether they are typed in uppercase or
lowercase; other unsupported keys are ignored. Typing is silent. Space inserts
a glyph made of eight thin lines, and Backspace or **Clear Text** removes typed
content. The PDF button exports the active tab's content, with the Typing
composition centered on the same 18 × 24 inch page. **Play Sound** plays each
typed letter in sequence at its own **Playback speed** (0.25×–4×, default 2×).
Active vertical lines play without gaps between letters; only an actual space
adds a short 120 ms rest. Use **Pause**/**Resume** to control playback; the
active line is highlighted light blue.
Alphabet, typing, and individual-letter playback use independent audio
channels. Alphabet and typing playback can run simultaneously and continue
when switching tabs. Switching tabs pauses individual-letter playback; return
to the edited letter to resume it.

Use **Export OTF font** to download an installable OpenType font. Its A–Z
capitals and a–z lowercase characters use the edited StrumType capital
letterforms. Digits, punctuation, and Latin-1 glyphs are rasterized from the
selected browser font and traced into outlines; other Unicode characters are
not included. The OpenType.js runtime is bundled locally with its MIT license,
so no npm setup is needed.
