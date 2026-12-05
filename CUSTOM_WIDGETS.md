# Writing custom nice!view widgets

A custom widget is a small drawing function you add when the built-in widgets
(text, layer, battery, …) aren't enough. It is written **twice**, once for the
firmware (C) and once for the editor preview (JS). Put both files in one of two
places:

| | Firmware (C) | Editor preview (JS) |
|---|---|---|
| **Your zmk-config** (most people) | `config/nvl_widgets/<name>.c` | `config/nvl_widgets/<name>.js` |
| **This repo** (to share it with everyone) | `widgets/<name>.c` | `docs/widgets/<name>.js` + a line in `docs/widgets/manifest.js` |

C files in either place are compiled automatically. The editor picks up JS from
this repo by itself. For your own repo, either tick "Also load custom widget
previews" in the editor's GitHub dialog, or use **Load widget code** in the
Widgets panel. Both run that code in the page, so only load code you trust.

Both versions must draw **exactly the same pixels**. The two drawing APIs are
mirror images of each other, so in practice you write the JS, check it in the
editor, then translate it line by line to C.

Working example: [`widgets/bat_pair.c`](widgets/bat_pair.c) and
[`docs/widgets/bat_pair.js`](docs/widgets/bat_pair.js).

---

## Checklist

1. Pick a name: lowercase letters, digits and `_`, starting with a letter
   (it becomes part of a C function name). Example: `wpm_bar`.
2. Create `<name>.js` and call `NVL_RENDER.registerCustom('<name>', {...})`.
   (In this repo, also add `'<name>.js'` to [`docs/widgets/manifest.js`](docs/widgets/manifest.js).)
3. Create `<name>.c` with `#include <nvl_draw.h>` and `NVL_CUSTOM_WIDGET(<name>) { ... }`.
4. Use it in a layout: in the editor click **+ custom** and pick the name, or by hand:

   ```dts
   my_thing {
       widget = "custom";
       custom = "<name>";
       x = <0>; y = <40>; w = <60>; h = <16>;
       params = <2 10>;      /* optional integers for your widget */
   };
   ```
5. Check it: `node scripts/preview_layout.cjs path/to/layout.dtsi --widgets path/to/nvl_widgets`
   (run from a clone of this repo) prints the screen as ASCII; the editor shows it live.
6. Build. If the layout names a widget with no C file, the link fails with
   `undefined reference to nvl_custom_<name>`, by design.

---

## The contract

```c
NVL_CUSTOM_WIDGET(name) {   /* expands to: void nvl_custom_name(g, a, st) */
    ...
}
```

```js
NVL_RENDER.registerCustom('name', {
  help: 'One sentence shown in the editor.',
  size: [w, h],                  // default size when added in the editor
  uses: ['frame', 'inverse'],    // which common fields the editor shows (see below)
  params: [{ name: 'gap', default: 2, min: 0, max: 8, help: 'tooltip' }],
  draw(g, a, st) { ... },
});
```

- **`g`**: drawing context. Everything drawn is clipped to the widget's box.
- **`a`**: the widget's properties from the layout (box, font, scale, params, …).
- **`st`**: keyboard status (layer, batteries, output, key presses, time).

Rules:

- Draw only through `g`. No LVGL, no allocation, no blocking, no logging in the
  draw path. It runs on the display thread for every redraw.
- Be a pure function of `a` and `st`. Don't keep state between calls. Use
  `st.keys` / `st->keys` and `st.now` / `st->now_ms` for anything that changes over time.
- **Integer math only**, and divide with `g.idiv(a, b)` / `nvl_idiv(a, b)`
  (truncates toward zero in both languages). Never use floats, and never `Math.round`
  or `Math.floor` on values that can be negative.
- Text is ASCII 0x20–0x7E; anything else draws as `?`. The small font has no
  lowercase (it draws uppercase).
- Coordinates are logical screen pixels: (0,0) is top-left as you look at the
  display, 160×68 in landscape and 68×160 in portrait. Use `a.x/a.y/a.w/a.h`;
  don't assume an orientation.
- 1 = ink. There is no "erase". To get white on black, set `inverse;` on the
  widget, or call `g.invert()` / `nvl_invert(g)` at the end.
- If the widget changes with time (blinks, scrolls), call
  `g.redrawIn(ms)` / `nvl_redraw_in(ms)` with the time until it next changes.
  The firmware only redraws on status changes or when asked; the editor
  redraws all the time, so forgetting this only shows up on the keyboard.

### `uses`: common fields the editor shows

Any of `'text'`, `'font'`, `'scale'`, `'align'`, `'half'`, `'frame'`, `'inverse'`.
They arrive in `a` whether or not you list them; `uses` only controls the
properties panel.

---

## API reference (JS ↔ C)

| JS (`g.`) | C | Notes |
|---|---|---|
| `fillRect(x, y, w, h)` | `nvl_fill_rect(g, x, y, w, h)` | |
| `strokeRect(x, y, w, h)` | `nvl_stroke_rect(g, x, y, w, h)` | 1 px outline |
| `line(x0, y0, x1, y1)` | `nvl_line(g, x0, y0, x1, y1)` | inclusive ends |
| `blit(rows, stride, w, h, x, y, s)` | `nvl_blit(g, rows, stride, w, h, x, y, s)` | MSB-first bytes; each bit becomes an s×s block |
| `blitXor(rows, stride, w, h, x, y, s)` | `nvl_blit_xor(g, rows, stride, w, h, x, y, s)` | like blit, but flips pixels: stays visible on ink and on background |
| `invert()` | `nvl_invert(g)` | flips every pixel in the box |
| `fontHeight(font, s)` | `nvl_font_height(font, s)` | |
| `textWidth(font, str, s)` | `nvl_text_width(font, str, s)` | no trailing gap |
| `drawText(font, str, x, y, s)` | `nvl_draw_text(g, font, str, x, y, s)` | x,y = top-left |
| `textBox(a, str)` | `nvl_text_box(g, a, str)` | uses the widget's font/scale/align, centred vertically |
| `iconWidth(icon, s)` / `iconHeight` | `nvl_icon_width(icon, s)` / `nvl_icon_height` | |
| `drawIcon(icon, x, y, s)` | `nvl_draw_icon(g, icon, x, y, s)` | |
| `alignX(a, contentW)` | `nvl_align_x(a, content_w)` | left/center/right in the box |
| `centerY(a, contentH)` | `nvl_center_y(a, content_h)` | |
| `param(a, i, def)` | `nvl_param(a, i, def)` | i-th `params` value or default |
| `layerCount()` | `nvl_layer_count()` | |
| `layerName(i)` | `nvl_layer_name(i, buf, len)` | C needs a scratch buffer (≥ 4 bytes) |
| `redrawIn(ms)` | `nvl_redraw_in(ms)` | |
| `idiv(a, b)` | `nvl_idiv(a, b)` | |

Names of constants:

| JS | C |
|---|---|
| fonts `'normal'`, `'small'` | `NVL_FONT_NORMAL`, `NVL_FONT_SMALL` |
| icons `'usb'`, `'bt'`, `'check'`, `'cross'`, `'open'`, `'antenna'`, `'bolt'` | `NVL_ICON_USB`, … `NVL_ICON_BOLT` |
| `a.align === 'center'` | `a->align == NVL_ALIGN_CENTER` |
| `a.half === 'right'` | `a->half == NVL_SIDE_RIGHT` |
| `a.font` (a name) | `a->font` (an index; pass it straight to the text functions) |

Widget properties (`a`):

| JS | C | |
|---|---|---|
| `a.x a.y a.w a.h` | `a->x a->y a->w a->h` | box |
| `a.font a.scale a.align a.half` | same with `->` | |
| `a.text` | `a->text` | `""` when unset |
| `a.params[i]` | use `nvl_param(a, i, def)` | |
| `a.frame a.inverse` | same | the renderer applies them after your draw |

Status (`st`):

| JS | C | Meaning |
|---|---|---|
| `st.fresh` | `st->fresh` | dongle status is current; if false, show "unknown" |
| `st.layer` | `st->layer` | highest active layer index |
| `st.outBle`, `st.profile` | `st->out_ble`, `st->profile` | output, BT profile 0–4 |
| `st.usbReady` | `st->usb_ready` | |
| `st.bleConnected`, `st.bleOpen` | `st->ble_connected`, `st->ble_open` | |
| `st.indicators` | `st->indicators` | bit 0 num, 1 caps, 2 scroll |
| `st.battery.left/right` | `st->battery_left/right` | 0–100, `0xFF` = unknown |
| `st.link.left/right` | `st->link_left/right` | half connected to the dongle |
| `st.usb.left/right` | `st->usb_left/right` | half plugged into USB (charging below 100%, full at 100%) |
| `st.mods` | `st->mods` | bit 0 Ctrl, 1 Shift, 2 Alt, 3 GUI/Win (left/right merged; held or sticky) |
| `st.modsArmed` | `st->mods_armed` | those modifiers are a sticky key waiting for the next key |
| `st.keys` | `st->keys` | key presses so far (wraps) |
| `st.lastKey` | `st->last_key_ms` | time of the last press |
| `st.now` | `st->now_ms` | current time, ms |
| `st.active` | `st->active` | keyboard awake |

"Typing recently" is `st.keys > 0 && st.now - st.lastKey <= limit` in JS, and
`st->keys > 0 && st->now_ms - st->last_key_ms <= limit` in C (unsigned, wrap-safe).

---

## Translating JS to C

| JS | C |
|---|---|
| `const x = ...;` / `let x` | `int x = ...;` |
| `g.fillRect(...)` | `nvl_fill_rect(g, ...)` |
| `Math.min / Math.max` | `MIN / MAX` (from `<zephyr/sys/util.h>`, already included) |
| `String(n)` | `snprintf(buf, sizeof(buf), "%d", n)` |
| `'a' + 'b'` | build it in a `char buf[16]` with `snprintf` |
| `st.battery.left` | `st->battery_left` |
| `a.params[0] ?? 2` | `nvl_param(a, 0, 2)` |
| `pct === 0xff` | `pct == 0xFF` |

Keep the same statement order and the same arithmetic. If the editor shows
something the keyboard doesn't, the two files have drifted apart.

---

## Instructions for an LLM agent

Paste this along with your idea:

> Write a custom nice!view widget named `<name>` following
> https://github.com/ms-jung42/nice-view-layout-editor/blob/main/CUSTOM_WIDGETS.md
> exactly. Produce `config/nvl_widgets/<name>.js` (calling
> `NVL_RENDER.registerCustom`) and `config/nvl_widgets/<name>.c` (including
> `<nvl_draw.h>` and using `NVL_CUSTOM_WIDGET`) as a line-by-line translation of
> the JS draw function. Use only the documented `g` / `nvl_*` API, integer math
> with `idiv` / `nvl_idiv`, ASCII text, no state between calls, and the field
> mapping tables. Then clone that repo, add a widget using it to a copy of my
> layout, and run `node scripts/preview_layout.cjs <copy> --widgets config/nvl_widgets --left 80 --right x`
> to check the ASCII output, including the unknown-battery and `--stale` cases.
> Don't change the module's own code.

Things agents commonly get wrong, so check for them:
- using `Math.round` or `/` without `idiv`, so JS and C round differently;
- reading `st.battery_left` in JS or `st->battery.left` in C;
- passing a font name in C (`"small"`) instead of `NVL_FONT_SMALL`;
- not loading the preview code, so the editor shows a `?NAME` placeholder;
- drawing outside the box and expecting it to show (it's clipped).

---

## Animations without code

For sprite animation you usually don't need a custom widget: the built-in
**anim** widget plays frames you import or paint in the editor (several images,
a sprite strip, or an animated GIF in browsers that can decode one):

- `trigger = "loop"`: cycles all frames every `frame-ms` while the keyboard is awake.
- `trigger = "keys"`: frame 0 is the idle pose; each key press shows the next of
  frames 1…n. After `idle-ms` without a press, it returns to frame 0.
- `trigger = "typing"`: frame 0 when idle, cycling frames 1…n while you type.

The display half always sees its own key presses. To react to the other half
too, set `CONFIG_NVL_SYNC_KEYPRESSES=y` in the dongle's `.conf`. That sends one small extra
packet per burst of typing, and presses from the other half arrive with the
split link's delay.

Animation costs battery: the screen and MCU wake every `frame-ms` while it
plays. `keys` and `typing` stop on the idle frame, and `loop` stops when the
keyboard goes idle.
