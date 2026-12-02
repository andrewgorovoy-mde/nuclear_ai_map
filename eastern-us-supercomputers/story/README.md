# The Counter Map — scrollytelling story

Open `story.html` (served over http, e.g. `python3 tools/devserver.py`). The story is not linked from the map, which is the site's home page; share `/story` (or `/story.html`) to reach it.

| Change… | Edit |
|---|---|
| Text, chapter order, timeline spans, cameras, which layers show | `chapters.js` |
| How a layer looks or animates, add a new layer | `layers.js` (add an entry to `LAYERS`, then use its id in a chapter) |
| Colors, fonts, spacing, pins, HUD | `story.css` (tokens at the top) |
| Scroll mechanics, cursor lens, zones canvas | `engine.js` |

Dev helpers: `story.html?chapter=4` jumps to chapter 4; add `&debug` to see chapter, step, progress, year and zoom.

Each chapter holds its first/last 14% at its start/end year (`HOLD` in engine.js), so timelines have clear starts and stops.
Soft zones are illustrative unless a chapter's note says otherwise; approximate geometry is labeled on the map.

There is no version tag to bump after an edit: browsers check for a newer copy of every file on each load
(`vercel.json` headers; `tools/devserver.py` locally).
