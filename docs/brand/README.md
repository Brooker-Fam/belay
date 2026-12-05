# Belay's mark: the rope B

One orange rope (`--bl-rope`) with sun-yellow twist marks (`--bl-sun`) and a cream edge
(`--bl-bg`), tied into a B that leans 6°, on Belay's teal (`--bl-accent`) with faint dots like a
climbing wall's t-nuts. The bottom strand runs over the end of the stem and out as a tail of slack,
its end taped: the rope a belayer holds, and the slack they give.

Every file that draws it comes from [make-mark.cjs](make-mark.cjs), so they can't drift apart:

| File | What it is |
|---|---|
| `server/src/static/icon.svg` | The browser tab's icon. The parent pages' and the homepage's headers draw the same file inline (`Mark` in `server/src/web/art/phone.tsx`). |
| `server/src/static/touch-icon.png` | 180 px, for a parent's iPhone Home Screen. |
| `server/src/static/maskable-icon.png` | 512 px, for Android's Home Screen when a parent adds the page; the drawing stays inside the middle 80%. |
| `android/app/src/main/res/drawable/ic_launcher_foreground.xml`, `ic_launcher_background.xml` | The kid's launcher icon, inside the 66 dp safe zone of its 108 dp layers. |
| `android/app/src/main/res/drawable/ic_launcher_monochrome.xml` | The one-colour layer Android 13 and later tint for themed icons. |
| `android/app/src/main/res/drawable/ic_notification.xml` | The status bar icon, 24 dp, white on transparent. |

To change it, edit the drawing in `make-mark.cjs`, then from a scratch folder:

```bash
cp docs/brand/make-mark.cjs /some/scratch/ && cd /some/scratch
node make-mark.cjs      # needs Playwright with Chromium, only to draw the two PNGs
# writes out/icon.svg, the four Android drawables, and out/*.raw.png
python3 -I /path/to/belay/docs/brand/optimise.py out/touch-icon.raw.png touch-icon.png 64
python3 -I /path/to/belay/docs/brand/optimise.py out/maskable-icon.raw.png maskable-icon.png 64
```

Copy the results over the files in the table. As committed, the script reproduces them byte for
byte (the PNGs with a 64-colour palette). The two PNGs and the manifests' icons are served with
their version in the URL (`server/src/web/assets.ts`), so Home Screens pick up a new one.
