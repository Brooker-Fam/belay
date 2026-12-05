# The kid app's look

Belay's screens on the kid's phone wear the parent pages' look, so Belay looks like one thing on
both sides: [brand.css](../../server/src/static/brand.css)'s warm chalk and teal, light and dark
(never the phone's wallpaper colours); the system font, heavier for headings; 24 dp cards and pill
buttons; a pastel on a card only when it means something, as on the parent pages
([app.css](../../server/src/static/app.css)); and a little climbing. It's friendly and calm for a
12-year-old, and it doesn't talk down to them.

Only the look changed. The words are the same (`strings.xml`), TalkBack reads the same labels in
the same order (the drawings have no words, so "This phone is managed by your parent." is still
the first thing on Home), and every button does what it did.

Where it lives, in `android/app/src/main/`:

- `kotlin/family/brooker/belay/ui/Theme.kt`: the colours (`BelayColors`, light and dark),
  Material 3's roles, the type, the shapes and the motion.
- `ui/Kit.kt`: the pieces every screen is built from: cards and their tints, buttons, fields,
  wells, the rows that open other screens, and the screens' list with its insets.
- `ui/Art.kt` and `res/drawable/art_holds.xml`: Belay's mark and the wall of holds.
- `res/values/colors.xml`, `res/values-night/colors.xml` and `themes.xml`: the window behind
  Compose, the page's colour, with dark bar icons on the light page and light ones on the dark.

## Colours

brand.css's tokens, hex for hex, mapped onto Material 3's roles so every Material component
(dialogs, fields, chips, progress bars) picks them up. The kid app adds four of its own, last.

| `BelayColors` | brand.css | Light | Dark | Material 3 role | On the kid's screens |
|---|---|---|---|---|---|
| `bg` | `--bl-bg` | `#F7F1E6` | `#131722` | `background`, `surface`; also `surfaceDim` and `surfaceContainerLowest` in the dark | The page, and the window under the bars |
| `surface` | `--bl-surface` | `#FFFFFF` | `#1B2130` | `surfaceContainer`, `surfaceContainerLow`, `surfaceContainerHigh` (dialogs); `surfaceContainerLowest` in light | Cards, dialogs, fields, white buttons, dial pad keys |
| `sunken` | `--bl-sunken` | `#EFE7D8` | `#242B3B` | `surfaceVariant`, `surfaceContainerHighest`; `surfaceDim` in light | Grey wells, tracks |
| `raised` | `--bl-raised` | `#FFFAF2` | `#2C3446` | `surfaceBright` | |
| `ink` | `--bl-ink` | `#1F2532` | `#F3ECE0` | `onBackground`, `onSurface`, `onSecondaryContainer`, `onTertiaryContainer`, `onErrorContainer` | Words |
| `ink2` | `--bl-ink-2` | `#4F5665` | `#C0BAAE` | `onSurfaceVariant` | Notes, times, a field's label and hint, a dialog's text |
| `ink3` | `--bl-ink-3` | `#666B75` | `#A19C92` | | The chevron on a row that opens a screen |
| `line` | `--bl-line` | ink at 12% | ink at 10% | `outlineVariant` | Hairlines between rows |
| `edge` | `--bl-edge` | ink at 6% | ink at 8% | | A card's edge |
| `accent` | `--bl-accent` | `#1F6F5C` | `#7FD1B6` | `primary` (`inversePrimary` is the other mode's) | Primary buttons, the tab showing, a switch that's on, meters, a field while typing |
| `onAccent` | `--bl-on-accent` | `#FFFFFF` | `#0C2A21` | `onPrimary` | Words on teal |
| `accentFg` | `--bl-accent-fg` | `#17614F` | `#8FDCC2` | `onPrimaryContainer` | Teal words: quiet buttons (Back, Ask about it), "Parent" on a contact |
| `accentSoft` | `--bl-accent-soft` | `#DCEFE7` | `#1C3A33` | `primaryContainer` | A chosen choice |
| `ropeStrong`, `onRope` | `--bl-rope-strong`, `--bl-on-rope` | `#C8410F`, `#FFFFFF` | `#FF8A57`, `#1F2532` | `secondary`, `onSecondary` | |
| `peach` | `--bl-peach` | `#F8DCC8` | `#3A2A21` | `secondaryContainer` | A card tint (below) |
| `warn` | `--bl-warn` | `#955200` | `#F0B45C` | `tertiary` | |
| `butter` | `--bl-butter` | `#F7EBC2` | `#36301D` | `tertiaryContainer` | A card tint |
| `danger` | `--bl-danger` | `#B3261E` | `#FF9B8F` | `error` (`onError` is white, or the page's colour in the dark) | Red words: something didn't work, Text 911 |
| `dangerStrong`, `onDanger` | `--bl-danger-strong`, `--bl-on-danger` | `#B3261E`, `#FFFFFF` | `#C0352C`, `#FFFFFF` | | Urgent buttons |
| `rose` | `--bl-rose` | `#F6D7DD` | `#3A2530` | `errorContainer` | A card tint |
| `ok` | `--bl-ok` | `#1A6B3C` | `#6FD39A` | | Call and Answer, the tick beside Sent, ✓ |
| `toast`, `onToast` | `--bl-toast`, `--bl-on-toast` | `#1F2532`, `#F7F1E6` | `#2C3446`, `#F3ECE0` | `inverseSurface`, `inverseOnSurface` | |
| `sage`, `sky`, `lilac` | `--bl-sage`, `--bl-sky`, `--bl-lilac` | `#DFE9D3`, `#D8E7F3`, `#E6DDF1` | `#233328`, `#1D2F40`, `#2C2640` | | Card tints |
| `control` | ink-3 | `#666B75` | `#A19C92` | `outline` | A control's edge: white buttons, fields, dial pad keys, choices |
| `urgentEdge` | danger-strong, danger in the dark | `#B3261E` | `#FF9B8F` | | An urgent button's 2 dp edge |
| `onOk` | white, on-accent in the dark | `#FFFFFF` | `#0C2A21` | | Words on green |
| `artLine` | art.css's `--art-line`, ink-3 in the dark | `#23202B` | `#A19C92` | | The outline of the holds (`@color/art_line`) |

`sun` and `field` are there to match brand.css; nothing on the kid's screens uses them.
`surfaceTint` is transparent, so cards and dialogs keep their colour instead of Material's tonal
tint, `scrim` is `#0F121A`, and the "fixed" roles, which don't change with the theme, come from the
light colours (and the dark accents for their dim variants).

Why the four of its own:

- **`control`, not brand.css's `field`, for a control's edge.** `field` is 3:1 on the page and on a
  white card, as brand.css promises, but under it on some tints (2.97:1 on rose, where the help card
  has a field). ink-3 clears 3:1 on every fill (4.00:1 at its lowest, on rose).
- **`urgentEdge`.** In the dark, the urgent red fill is only 3.2:1 against the page and 2.5:1
  against a rose card, so an urgent button gets an edge in brand.css's light danger red. In light,
  the edge is the fill's own colour.
- **`onOk`.** Call and Answer are the brand's `ok` green in each mode (light green in the dark),
  with words that read on it.
- **`artLine`**, from the parent pages' drawings.

## What the card colours mean

A card is white (ink-blue in the dark) unless its colour says something. Each tint means one thing,
taken from how app.css uses it where the two meet; wells, the boxes inside a card, follow the same
meanings.

| Tint | Means | Where |
|---|---|---|
| White | Most cards | Talk to my parent, requests, rules, what your parent can see, About Belay's cards, contacts, recent calls |
| Sage | Everything's normal; yes | Right now, when all's normal; About Belay's first card while Belay is the phone's admin; Connected; wells for a parent's yes, a help request a parent saw, and "I agree" |
| Lilac | Paused | Right now and the paused card, while a parent, a schedule or the day's screen time pauses the phone |
| Butter | Something to look at, or waiting for a parent | Right now, when something's off; apps waiting for a parent; About Belay's first card while Belay isn't the admin; a call a parent hasn't allowed; wells for a request waiting, not sent yet or not seen yet; repair access open, and no recovery key |
| Sky | Screen time; a parent wants to talk | Today; wells for a parent's answer that they'd like to talk, and for the kid's "I want to talk about it" |
| Peach | The phone becoming the kid's | The hand-over, Off belay |
| Rose | Help and emergencies | I need help, the emergency card, 988's card, Help after asking, and the well under the rules that says Belay never blocks 911 or 988 |
| Grey (a well) | A no, or something put away | A parent's no, a request taken back, where it all goes |

Where it differs from the parent pages, on purpose: lilac is the AI's colour there, but the kid's
phone has no AI of its own, so it's the colour of a pause. Rose is also "something's wrong" there
(a blocked app's chip); here it's kept for help and emergencies, so a blocked app or a parent's no
never looks like an emergency, and a no sits in plain grey. Sky is the kid's own words there, and
here it's the kid's time and talking with a parent.

Right now changes colour with the phone's state (`HomeState.tone` in `:core`): sage when it's
normal, lilac while paused, butter when something needs a look.

## Buttons

Pills, at least 54 dp tall (brand.css's buttons), their words centred and wrapping; a row of them
wraps onto the next line when the words don't fit. Each kept its kind: a filled button stayed
filled and an outlined one outlined.

| Kind | Looks | Where Material had |
|---|---|---|
| Primary | Teal, white words (dark green on the dark theme's light teal) | `Button`: Send to my parent, Connect, I agree, Call 988 |
| Secondary | White with a 1.5 dp `control` edge | `OutlinedButton`: Text 988, calling or texting a parent, Delete |
| Quiet | Teal words, at least 48 dp tall; on a card, lined up with the card's words | `TextButton`: Back, Ask about it, a dialog's answers |
| Urgent | `dangerStrong` red, white words, a 2 dp `urgentEdge` | I need help, Call 911, Decline, End call |
| Soft urgent | White, red words and a red edge | Text 911, beside Call 911 |
| Call | `ok` green | Call, Answer |

"I need help", Call 911 on the dialer, and Call on the dial pad are 64 dp tall; Answer, Decline and
End call are 72 dp. 988 is never red: red is for 911 and for "I need help", and 988's buttons are
teal or white as they were filled or outlined. The tab showing and a call's switches that are on
(Mute, Speaker) are teal; the others are white.

## Type, shapes and spacing

- **Type:** the phone's system font; nothing is bundled or downloaded. Headings and card titles
  are ExtraBold (brand.css's 800), smaller titles Bold, buttons SemiBold; the body sizes are a
  little larger than Material's (17, 15 and 13 sp). Every size is in sp, so it grows with the
  phone's font size.
- **Shapes:** 12 dp fields, 16 dp wells, 24 dp cards and dial pad keys, 32 dp dialogs; buttons
  and choices are pills.
- **Spacing:** cards are 20 dp inside and 16 dp apart, 20 dp from the screen's sides. White cards
  have a soft shadow on the light page; nothing has one in the dark.
- **No fixed heights.** Every height is a minimum, so at the largest font and display size the
  words wrap and the cards grow, and nothing clips. Everything to tap is at least 48 dp.

## The climbing

- **Belay's mark**, the launcher icon's rope B on teal, beside Home's title, at the top right of
  Belay's other screens, and beside the titles of Calls, connecting to a server and recovery.
- **The wall of three holds** from the parent pages' empty states (`art_holds.xml`, drawn as a
  vector), above "No requests yet", "Nothing yet" in what Belay told your parent, no contacts and
  no calls yet.

Both are decoration: TalkBack doesn't read them. Neither pushes the managed notice down: on Home,
the mark sits beside "This phone is managed by your parent.", which stays first.

## Motion

Only where it helps, short, and calm:

- Belay's screens cross-fade (220 ms).
- A card that arrives fades in (220 ms), one that goes fades out (140 ms), and the cards below
  glide into place with a spring that settles without bouncing (brand.css's: stiffness 320,
  damping ratio 0.84).
- "Sent" and the other confirmations fade and unfold.
- Right now's colour changes over 360 ms.

Nothing bounces, and nothing of Belay's moves on its own; the loading bar and the spinner are
Material's, as before. When the phone's animations are off (Settings' "Remove animations", or an
animator duration scale of 0), `BelayTheme.motion` is off and every one of these snaps, so nothing
moves. Compose also scales its own animations by that setting, Material's among them.

## Edge to edge

At targetSdk 37 every screen is drawn edge to edge (`enableEdgeToEdge`). Until Compose draws, the
window is the page's colour, with bar icons that read on it, so opening Belay doesn't flash white
in the dark. Belay's list screens keep the status bar, the camera cutout and the sides clear, run
under the navigation bar and end 32 dp above it, and end above the keyboard while it's up, so the
field being typed in stays in view. The call screen, connecting and recovery keep clear of the
bars, the cutouts and the keyboard.

## Contrast

Every colour pair the kid's screens use, by WCAG's formula (relative luminance, then
(L1 + 0.05) / (L2 + 0.05)), in light and dark. Words need 4.5:1 (WCAG 1.4.3); what shows a control
or its state needs 3:1 (WCAG 1.4.11): a white button's edge, a teal fill next to white, a meter's
fill on its track, the tick beside Sent. Hairlines, a card's edge and the drawings are decoration,
and disabled buttons are exempt.

[kid-app-contrast.py](kid-app-contrast.py) reads the hex values in `Theme.kt` and prints these
tables; it exits 1 if a pair is under its minimum. Run it after changing a colour:

```bash
python3 -I docs/design/kid-app-contrast.py
```

What can sit on each fill (light / dark):

| Light / dark | Page | White card | Grey well | Sage | Sky | Peach | Lilac | Butter | Rose |
|---|---|---|---|---|---|---|---|---|---|
| `ink`, words (4.5) | 13.65 / 15.24 | 15.34 / 13.69 | 12.49 / 12.05 | 12.22 / 11.35 | 12.16 / 11.67 | 11.73 / 11.67 | 11.67 / 12.26 | 12.87 / 11.20 | 11.46 / 12.03 |
| `ink2`, secondary words: notes, times, a field's label and hint (4.5) | 6.55 / 9.27 | 7.36 / 8.32 | 5.99 / 7.33 | 5.87 / 6.90 | 5.84 / 7.10 | 5.63 / 7.09 | 5.60 / 7.46 | 6.18 / 6.81 | 5.50 / 7.31 |
| `accentFg`, teal words: Back, Ask about it, a field's label while typing (4.5) | 6.53 / 11.24 | 7.34 / 10.09 | 5.98 / 8.89 | 5.85 / 8.37 | 5.82 / 8.60 | 5.62 / 8.60 | 5.59 / 9.04 | 6.16 / 8.25 | 5.49 / 8.87 |
| `danger`, red words: something didn't work, Text 911, ✗ (4.5) | 5.81 / 8.81 | 6.54 / 7.91 | 5.32 / 6.97 | 5.21 / 6.56 | 5.18 / 6.74 | 5.00 / 6.74 | 4.97 / 7.09 | 5.48 / 6.47 | 4.88 / 6.95 |
| `control`, a control's edge: a white button, a field, a dial pad key, a choice (3) | 4.76 / 6.55 | 5.35 / 5.88 | 4.35 / 5.18 | 4.26 / 4.88 | 4.24 / 5.01 | 4.09 / 5.01 | 4.07 / 5.27 | 4.49 / 4.81 | 4.00 / 5.17 |
| `accent`, a teal fill or edge: a primary button, a switch that's on, a meter, a field while typing (3) | 5.36 / 9.97 | 6.02 / 8.95 | 4.90 / 7.88 | 4.80 / 7.42 | 4.77 / 7.63 | 4.61 / 7.63 | 4.58 / 8.02 | 5.05 / 7.32 | 4.50 / 7.87 |
| `ok`, green: Call's fill, the tick beside Sent (3) | 5.82 / 9.77 | 6.54 / 8.77 | 5.32 / 7.72 | 5.21 / 7.27 | 5.18 / 7.48 | 5.00 / 7.48 | 4.97 / 7.86 | 5.48 / 7.17 | 4.88 / 7.71 |

Pairs of their own:

| Pair | Where | Needs | Light | Dark |
|---|---|---|---|---|
| `onAccent` on `accent` | a primary button's words | 4.5 | 6.02 | 8.55 |
| `onDanger` on `dangerStrong` | an urgent button's words: I need help, Call 911, Decline, End call | 4.5 | 6.54 | 5.55 |
| `onOk` on `ok` | Call's and Answer's words | 4.5 | 6.54 | 8.37 |
| `ok` on `surface` | ✓ on About Belay's checks | 4.5 | 6.54 | 8.77 |
| `ink` on `accentSoft` | a chosen choice's words (asking for more time) | 4.5 | 12.82 | 10.51 |
| `accentFg` on `accentSoft` | a chosen choice's tick | 3 | 6.14 | 7.74 |
| `urgentEdge` on `bg` | an urgent button's edge on the page (in the dark, the red fill alone is too close to it) | 3 | 5.81 | 8.81 |
| `urgentEdge` on `rose` | an urgent button's edge on the emergency and help cards | 3 | 4.88 | 6.95 |
| `accent` on `surface` (light), `sunken` (dark) | a screen time meter's fill on its track | 3 | 6.02 | 7.88 |
| `accent` on `sunken` | the loading bar on its track | 3 | 4.90 | 7.88 |
| `ink3` on `surface` | the chevron on a row that opens a screen | 3 | 5.35 | 5.88 |

## Seeing it

CI's Google APIs emulator job uploads screenshots of the kid's screens with made-up data, light,
and Home once more in the dark ([the kid's screens](../emulator.md#the-kids-screens)). Screenshots
of a real kid's phone never go in the repository.
