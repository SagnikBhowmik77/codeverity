# Media

CodeVerity works without any of these files. Every picture is drawn in code (`client/components/art.tsx`),
and the two places that can show a film show a drawing until the film is there. People who asked for less
motion see a still picture, and people who chose "Use less data" always see the drawing.

## The two films

Put each film and its poster in `client/public/media/`, then build again (or restart `npm run dev`).
A film that is not there is never asked for.

| Film | Where it is shown | Files | Size | Length | Weight |
| --- | --- | --- | --- | --- | --- |
| `login` | Yellow side of the login, sign-up and password pages, from 1024 px wide. No text lies on it: the heading stands above. | `login.mp4`, `login.jpg` | 1080 × 1080 | 6–8 s, loops | under 3 MB, poster under 150 KB |
| `closing` | Beside the last call to action on the start page | `closing.mp4`, `closing.jpg` | 1280 × 960 | 5–6 s, loops | under 3 MB, poster under 150 KB |

Rules for both: no sound track, H.264 in an MP4, 24 or 30 frames a second, first and last frame alike so that
the loop does not jump, no readable text except the numbers on the markers, no logos, no faces.
The poster is the first frame.

### One style for both

Add this to the end of each prompt:

> Style: a clean evidence table seen from above, shot like a stop-motion product film. Matte paper, folded card,
> hard studio light from the top left with short crisp shadows. Only four colours: marker yellow #FFD02E, near black
> #17171A, warm white #F3F3F0 and one thin thread in signal red #B0240C. Flat colour, visible paper grain, no
> gradients, no glow, no lens flare, no depth blur, no people, no hands, no readable words, no brand names.

### `login`

> A square top-down view of a marker-yellow table. One sheet of white paper lies slightly turned, covered with
> thick black and grey bars that stand for lines of code. Three bars light up in yellow, one after the other. As
> each lights up, a small folded yellow card tent with a black number (1, then 2, then 3) drops in from above,
> lands beside its line with a tiny bounce and stays. A black and white checked measuring scale lies along the
> lower edge. Everything rests for a second, then the three tents lift off in the same order and the bars turn grey
> again, back to the first frame. The camera does not move. 7 seconds, seamless loop, no sound.

### `closing`

> A top-down view of a near-black table. A white sheet covered with thick bars that stand for lines of code lies on
> the left. On the right stands one folded yellow card tent with a black tick on it. A thin red thread runs in from
> the tent, crosses the table in a gentle curve and ties itself round one bar on the sheet; the bar turns yellow
> as the thread pulls tight. It holds for a second, then the thread loosens and slides back the way it came, and
> the bar turns grey, back to the first frame. The camera does not move. 6 seconds, seamless loop, no sound.

### Making a file small enough

With [ffmpeg](https://ffmpeg.org) (free), for example for `login`:

```powershell
ffmpeg -i raw.mp4 -an -vf "scale=1080:1080:force_original_aspect_ratio=increase,crop=1080:1080,fps=24" -c:v libx264 -crf 27 -preset slow -pix_fmt yuv420p -movflags +faststart login.mp4
```

```powershell
ffmpeg -i login.mp4 -frames:v 1 -q:v 4 login.jpg
```

Use 1280:960 for `closing`. If a file is over 3 MB, raise `-crf` to 30.

### Before a film goes online

Check that the tool that made it allows commercial use on the plan it was made with (many free plans do not),
and write it down here:

| File | Made with | Plan and licence | Date |
| --- | --- | --- | --- |
| none yet | | | |

## What is used already

| What | From | Licence |
| --- | --- | --- |
| All illustrations, charts, the logo and the app icons | drawn for CodeVerity in this repository | same as this repository |
| Interface icons | [Lucide](https://lucide.dev) | ISC |
| Barlow Condensed (headings) | Google Fonts, Jeremy Tribby | SIL Open Font License 1.1 |
| Atkinson Hyperlegible Next (text) | Google Fonts, Braille Institute | SIL Open Font License 1.1 |
| JetBrains Mono (code) | Google Fonts, JetBrains | SIL Open Font License 1.1 |

The fonts are copied into the build, so no visitor is sent to Google for them. There are no photos, stock
pictures or sounds.
