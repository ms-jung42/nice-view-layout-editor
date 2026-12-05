# nice!view layout editor

Design your own [nice!view](https://nicekeyboards.com/nice-view/) status screen
for [ZMK](https://zmk.dev) in the browser, then build it into your firmware.

**Open the editor: https://ms-jung42.github.io/nice-view-layout-editor/**

![The editor showing a landscape layout with an animated sprite and a custom battery widget](docs/screenshot.jpg)

This repo is two things that work together:

- a **web editor** with a pixel-exact preview: drag widgets around, preview every
  keyboard state, then load from and commit to your zmk-config on GitHub;
- a **ZMK module** that draws whatever layout you made. It also gives a split
  half's screen the information only the dongle or central has: active layer,
  output and host connection, caps lock, the other half's battery, and whether
  each half is charging.

## Features

- Landscape (160×68) or portrait (68×160), with a 180° flip for either mounting
  (unflipped: pins on the left in landscape, at the top in portrait).
- Built-in widgets: layer name, layer squares, output (USB / BT profile + state),
  per-half battery (icon, bar, percent, with a lightning bolt while charging and
  a check when full on USB) and link status, caps/num/scroll
  indicators, text, boxes and lines, 1-bit pictures.
- **Animations**: loop, next frame per key press (the "typing pet" style), or
  loop while typing. Import several images, a sprite strip, or an animated GIF,
  or paint frames by hand.
- **Custom widgets**: write your own in a few lines of C (firmware) and JS
  (preview). See [CUSTOM_WIDGETS.md](CUSTOM_WIDGETS.md); it also has a prompt
  for LLM agents.
- Works over BLE split, wired split, and
  [damex/zmk-feature-split-esb](https://github.com/damex/zmk-feature-split-esb)
  (2.4 GHz ESB): the status relay rides ZMK's own split command channel.
- Requires ZMK `main` (Zephyr 4.1, LVGL 9); see [Compatibility](#compatibility).

## How it works

```
 dongle / central                         half with the nice!view
┌──────────────────────┐   split link   ┌──────────────────────────────┐
│ layer, output, caps, │ ─────────────▶ │ nvl_sync behavior receives   │
│ peripheral batteries │  64 bits, on   │ status → renders the layout  │
│ (nvl_sync_central.c) │  change + 5 s  │ (nvl_render.c) → LVGL canvas │
└──────────────────────┘                └──────────────────────────────┘
```

The layout is a devicetree node (`compatible = "zmk,nvl-layout"`). At build time
the module turns each child node into a constant table entry (position, font,
options, bitmap bytes), so a layout costs flash, not RAM, and needs no parsing
on the keyboard. Changing the layout means rebuilding and reflashing the half
with the screen. The editor writes and reads that devicetree file, and its
preview uses a JavaScript twin of the C renderer, so what you see is what the
keyboard draws.

## Install

You need a split keyboard whose nice!view sits on a **peripheral** half: the
usual dongle setup, or a split whose screen is on the non-central side.

### 1. Add the module to `config/west.yml`

```yaml
manifest:
  remotes:
    - name: zmkfirmware
      url-base: https://github.com/zmkfirmware
    - name: ms-jung42
      url-base: https://github.com/ms-jung42
  projects:
    - name: zmk
      remote: zmkfirmware
      revision: main     # or a pinned main commit
      import: app/west.yml
    - name: nice-view-layout-editor
      remote: ms-jung42
      revision: main
  self:
    path: config
```

### 2. Dongle / central `.conf`

```conf
CONFIG_NVL_STATUS_SYNC=y
CONFIG_ZMK_BATTERY_REPORTING=y
CONFIG_ZMK_SPLIT_BLE_CENTRAL_BATTERY_LEVEL_FETCHING=y   # BLE split
CONFIG_ZMK_HID_INDICATORS=y                             # caps lock etc.
# CONFIG_NVL_SYNC_KEYPRESSES=y   # animations react to the other half's keys too
```

### 3. Every half: add the receiver to its devicetree

In the shield's shared `.dtsi` or each half's `.overlay`:

```dts
#include <behaviors/nvl_sync.dtsi>
```

The half without a screen also needs it, or the dongle's messages to it fail
(harmlessly, but they show in logs).

### 4. Charging indicator (optional, nRF52 boards)

Each half reads its own USB power and forwards it to the dongle through ZMK's
input-split, so the screen can show a bolt while either half charges. Needs
`CONFIG_ZMK_POINTING=y` on all three boards. In each half's `.overlay`:

```dts
#include <nvl/power_left.dtsi>    // in the left half's overlay
#include <nvl/power_right.dtsi>   // in the right half's overlay
```

and in the dongle's `.overlay`:

```dts
#include <nvl/power_dongle.dtsi>
```

"Charging" means plugged in and below 100%; "full" means plugged in at 100%.
The charger's own status isn't readable on the nice!nano, and the battery reads
a little high while charging, so "full" can appear shortly before charging
actually stops. These use input-split regs `0x4e` / `0x4f`.

### 5. The half with the screen

`.conf`:

```conf
CONFIG_ZMK_DISPLAY=y
CONFIG_NICE_VIEW_WIDGET_STATUS=n
CONFIG_NVL_SCREEN=y
CONFIG_NVL_HALF_LEFT=y           # or CONFIG_NVL_HALF_RIGHT=y
```

`.overlay` (after the shield's own includes):

```dts
#include "nvl_layout.dtsi"
```

Put a layout in that file. Start from one in [`examples/`](examples/) or from the
editor's Copy button. Build with `nice_view` in the shield list as usual
(`shield: my_board_left nice_view`).

## Editing layouts

1. Open the editor.
2. **GitHub → Load**: enter owner, repo, branch, and the path of your layout
   file. The keymap is found automatically, for layer names. Public repos load
   without a token.
3. Drag widgets, resize with the corner handle, use the properties panel, and
   try states in **Preview status** (layer, output, batteries, caps, key taps).
4. **GitHub → Commit** writes the file back and your normal GitHub Actions build
   produces new firmware. Committing needs a
   [fine-grained token](https://github.com/settings/personal-access-tokens/new)
   with *Contents: read and write* on that one repo. It stays in your browser,
   and only if you tick "remember".

No GitHub? Use **Import** (paste or open a file) and **Copy** / **Download**.

From a terminal, `node scripts/preview_layout.cjs <layout.dtsi>` prints a
layout as ASCII using the same renderer.

## Widgets

| `widget` | Shows | Options |
|---|---|---|
| `text` | fixed text | `text`, `font`, `scale`, `align` |
| `layer` | highest active layer | `style = "number"` for the index |
| `layers` | one square per layer, active filled | square size = `h` |
| `output` | USB or BT profile, with a ✓ / ✗ / ? state | `style = "name"` for plain text |
| `link` | a half's link to the dongle | `half` |
| `battery` | a half's battery; bolt while charging, check when full on USB | `half`, `style = "bar"` or `"percent"` |
| `indicator` | text while a lock is on | `which = "caps" / "num" / "scroll"` |
| `rect` | box, or a line with `h = <1>` | `style = "fill"` |
| `bitmap` | 1-bit picture | `bitmap = [..]` |
| `anim` | frames | `trigger = "loop" / "keys" / "typing"`, `frame-ms`, `idle-ms` |
| `mods` | Ctrl / Shift / Alt / Win: inverted while held, outlined while a sticky key is armed | `text` = 4 labels (default `CSAW`), `style = "active"` hides inactive ones |
| `custom` | your code | `custom = "name"`, `params = <..>` |

Every widget takes `x y w h`, and optionally `frame;` and `inverse;`. Fonts:
`normal` (unscii-8, 8×8) and `small` (3×5), multiplied by `scale`.
Layout-level properties: `orientation`, `rotate-180`, `invert`, and
`layer-names` (otherwise the keymap's `display-name`, `label` or node name).
Full reference: [dts/bindings/zmk,nvl-layout.yaml](dts/bindings/zmk,nvl-layout.yaml).

## Configuration

| Kconfig | Default | |
|---|---|---|
| `NVL_STATUS_SYNC` | n | dongle/central: send status to the halves |
| `NVL_SYNC_PERIPHERALS` | 2 | how many halves to address |
| `NVL_SYNC_INTERVAL_MS` | 5000 | periodic resend, for halves that reconnect (changes go out at once) |
| `NVL_SYNC_DEBOUNCE_MS` | 30 | merge rapid changes |
| `NVL_SYNC_KEYPRESSES` | n | also relay key presses for animations |
| `NVL_SCREEN` | n | the half with the screen: draw the layout |
| `NVL_HALF_LEFT` / `_RIGHT` | left | which half this firmware is |
| `NVL_STALE_TIMEOUT_MS` | 16000 | show `--` when the dongle has been silent this long |
| `NVL_POWER` | from DT | USB power sensor (enabled by the `power_*.dtsi` includes) |

## Compatibility

- **ZMK main** (Zephyr 4.1, LVGL 9.3) only, tested at commit `08a86e66`. The
  screen is an 8-bit L8 canvas, as ZMK's own nice!view widget uses. Board names
  on main look like `nice_nano//zmk`; pin the reusable build workflow to the
  same ZMK revision as `west.yml`.
- **ZMK v0.3** is no longer supported. The last commit that builds there is
  [`17356ab`](https://github.com/ms-jung42/nice-view-layout-editor/tree/17356ab):
  use `revision: 17356ab` in `west.yml` (it has everything except the
  charging indicator).
- **ESB split**: the dongle sends to each half by its source id, which works
  without the global broadcast that ESB lacks. Halves' batteries arrive through
  the usual ZMK event, and link state through the ESB module's
  peripheral-changed event.

Limitations: the screen must be on a peripheral (not on the dongle/central
itself); up to two peripherals; the editor's fonts are the two built in.

## Similar projects

- [M165437/nice-view-gem](https://github.com/M165437/nice-view-gem): a polished
  fixed design for the nice!view, with a peripheral animation.
- [mctechnology17/zmk-dongle-display-view](https://github.com/mctechnology17/zmk-dongle-display-view):
  landscape nice!view widgets for dongles, splits and non-splits, including a bongo cat.
- [englmaxi/zmk-dongle-display](https://github.com/englmaxi/zmk-dongle-display) and
  [carrefinho/prospector-zmk-module](https://github.com/carrefinho/prospector-zmk-module):
  status screens on the dongle itself.
- [ArtemYurov/zmk-central-states-relay](https://github.com/ArtemYurov/zmk-central-states-relay)
  and [mctechnology17/zmk-peripheral-status-sync](https://github.com/mctechnology17/zmk-peripheral-status-sync):
  other ways to get central state onto a peripheral. ZMK PR
  [#3572](https://github.com/zmkfirmware/zmk/pull/3572) proposes doing this in ZMK itself.
- [LimbatusDev/zmk-display-studio](https://github.com/LimbatusDev/zmk-display-studio):
  a browser artwork editor that exports nice!view images.
- [nickcoutsos/keymap-editor](https://github.com/nickcoutsos/keymap-editor): the
  web keymap editor that inspired the GitHub load/commit flow here.

## Development

- `docs/` is the editor (static files, served by GitHub Pages).
- `docs/render.js` and `src/nvl_render.c` are line-by-line twins. Change both.
- Fonts and icons live in `docs/assets.js`; run `node scripts/gen_nvl_assets.mjs`
  to regenerate `src/nvl_assets.c`.
- `examples/` are the editor's presets as layout files.

## License

MIT. The `normal` font is unscii-8 by Viznut (public domain).
