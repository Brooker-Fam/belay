# The kid app's colour pairs, and each one's contrast by WCAG's formula, in light and dark.
#
# Reads the hex values of LightColors and DarkColors in the app's ui/Theme.kt, so the numbers come
# from the code, and prints the two tables in docs/design/kid-app.md. Exits 1 if a pair is under its
# minimum: 4.5:1 for words (WCAG 1.4.3), 3:1 for what shows a control or its state, like a white
# button's edge, a meter's fill or the tick beside Sent (WCAG 1.4.11). Standard library only:
#
#   python3 -I docs/design/kid-app-contrast.py
import re
import sys
from pathlib import Path

THEME = Path(__file__).resolve().parents[2] / "android/app/src/main/kotlin/family/brooker/belay/ui/Theme.kt"

# What words and controls sit on: the page, a white card, a grey well, and the card tints (Tint in ui/Kit.kt).
FILLS = [
    ("bg", "Page"),
    ("surface", "White card"),
    ("sunken", "Grey well"),
    ("sage", "Sage"),
    ("sky", "Sky"),
    ("peach", "Peach"),
    ("lilac", "Lilac"),
    ("butter", "Butter"),
    ("rose", "Rose"),
]

# What can sit on any of them: (token, minimum, what it is).
ON_FILLS = [
    ("ink", 4.5, "words"),
    ("ink2", 4.5, "secondary words: notes, times, a field's label and hint"),
    ("accentFg", 4.5, "teal words: Back, Ask about it, a field's label while typing"),
    ("danger", 4.5, "red words: something didn't work, Text 911, ✗"),
    ("control", 3.0, "a control's edge: a white button, a field, a dial pad key, a choice"),
    ("accent", 3.0, "a teal fill or edge: a primary button, a switch that's on, a meter, a field while typing"),
    ("ok", 3.0, "green: Call's fill, the tick beside Sent"),
]

# Pairs of their own: (foreground, background, minimum, where). "a/b" is a in light and b in dark.
PAIRS = [
    ("onAccent", "accent", 4.5, "a primary button's words"),
    ("onDanger", "dangerStrong", 4.5, "an urgent button's words: I need help, Call 911, Decline, End call"),
    ("onOk", "ok", 4.5, "Call's and Answer's words"),
    ("ok", "surface", 4.5, "✓ on About Belay's checks"),
    ("ink", "accentSoft", 4.5, "a chosen choice's words (asking for more time)"),
    ("accentFg", "accentSoft", 3.0, "a chosen choice's tick"),
    ("urgentEdge", "bg", 3.0, "an urgent button's edge on the page (in the dark, the red fill alone is too close to it)"),
    ("urgentEdge", "rose", 3.0, "an urgent button's edge on the emergency and help cards"),
    ("accent", "surface/sunken", 3.0, "a screen time meter's fill on its track"),
    ("accent", "sunken", 3.0, "the loading bar on its track"),
    ("ink3", "surface", 3.0, "the chevron on a row that opens a screen"),
]


def colours(source, name):
    block = re.search(r"internal val %s = BelayColors\((.*?)\n\)" % name, source, re.S)
    if not block:
        sys.exit(f"{name} isn't in {THEME}")
    out = {}
    for token, argb, alpha in re.findall(r"(\w+) = Color\(0x([0-9A-Fa-f]{8})\)(\.copy\(alpha)?", block.group(1)):
        # Translucent tokens (line, edge) are hairlines and card edges: decoration, not in a pair.
        out[token] = None if alpha else tuple(int(argb[i:i + 2], 16) for i in (2, 4, 6))
    return out


def channel(value):
    value /= 255
    return value / 12.92 if value <= 0.03928 else ((value + 0.055) / 1.055) ** 2.4


def luminance(rgb):
    r, g, b = (channel(v) for v in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a, b):
    hi, lo = sorted((luminance(a), luminance(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


def main():
    assert f"{contrast((255, 255, 255), (0, 0, 0)):.2f}" == "21.00"
    source = THEME.read_text()
    modes = [colours(source, "LightColors"), colours(source, "DarkColors")]
    failures = []

    def ratio(fg, bg, minimum, mode):
        pair = (fg, bg.split("/")[mode] if "/" in bg else bg)
        values = [modes[mode].get(token) for token in pair]
        if None in values:
            sys.exit(f"{pair[0]} on {pair[1]}: not an opaque colour in Theme.kt")
        value = contrast(*values)
        shown = f"{value:.2f}"
        if value < minimum:
            failures.append(f"{pair[0]} on {pair[1]} ({['light', 'dark'][mode]}): {shown}, needs {minimum}")
            shown = f"**{shown} (under {minimum})**"
        return shown

    print("| Light / dark | " + " | ".join(label for _, label in FILLS) + " |")
    print("|---|" + "---|" * len(FILLS))
    for token, minimum, what in ON_FILLS:
        cells = [f"{ratio(token, fill, minimum, 0)} / {ratio(token, fill, minimum, 1)}" for fill, _ in FILLS]
        print(f"| `{token}`, {what} ({minimum:g}) | " + " | ".join(cells) + " |")
    print()
    print("| Pair | Where | Needs | Light | Dark |")
    print("|---|---|---|---|---|")
    for fg, bg, minimum, where in PAIRS:
        on = bg.replace("/", "` (light), `") + ("` (dark)" if "/" in bg else "`")
        print(f"| `{fg}` on `{on} | {where} | {minimum:g} | {ratio(fg, bg, minimum, 0)} | {ratio(fg, bg, minimum, 1)} |")

    count = len(ON_FILLS) * len(FILLS) * 2 + len(PAIRS) * 2
    if failures:
        print("\n".join(["", f"{len(failures)} of {count} under their minimum:"] + failures), file=sys.stderr)
        sys.exit(1)
    print(f"\nAll {count} meet their minimum.", file=sys.stderr)


if __name__ == "__main__":
    main()
