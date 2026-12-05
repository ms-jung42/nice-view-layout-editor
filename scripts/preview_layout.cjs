#!/usr/bin/env node
/*
 * Renders a layout to ASCII with the editor's renderer, custom widgets included.
 * Handy for checking a custom widget without a browser (and for LLM agents).
 *
 *   node scripts/preview_layout.cjs <layout.dtsi> [options]
 *
 * Options (all optional):
 *   --keymap FILE    keymap for layer names when the layout has no layer-names
 *   --widgets DIR    also load custom widget previews (*.js) from DIR,
 *                    e.g. your zmk-config's config/nvl_widgets
 *   --layer N        active layer index          (default 0)
 *   --ble P          BLE output, profile P (0-4) (default USB)
 *   --left N --right N   battery %, or "x" for unknown (default 86 / 64)
 *   --caps           caps lock on
 *   --usb-left / --usb-right   that half is plugged into USB
 *   --mods LETTERS   active modifiers, any of C S A W (e.g. --mods CS)
 *   --armed          those modifiers are a sticky key waiting
 *   --stale          no status from the dongle
 *   --keys N         key presses so far          (default 0)
 *   --since MS       ms since the last press     (default: never pressed)
 *   --now MS         uptime in ms                (default 0)
 *   --frames N       print N frames, 100 ms apart, advancing --now
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
globalThis.window = globalThis;
const A = require(path.join(root, 'docs/assets.js'));
const R = require(path.join(root, 'docs/render.js'));
const D = require(path.join(root, 'docs/dtsi.js'));
require(path.join(root, 'docs/widgets/manifest.js'));
for (const f of globalThis.NVL_CUSTOM_WIDGET_FILES || []) require(path.join(root, 'docs/widgets', f));

const args = process.argv.slice(2);
const file = args[0] && !args[0].startsWith('--') ? args.shift() : path.join(root, 'examples/split_status.dtsi');
const opt = (name, def) => {
  const i = args.indexOf('--' + name);
  return i < 0 ? def : args[i + 1] === undefined || args[i + 1].startsWith('--') ? true : args[i + 1];
};
const batt = (v) => (v === 'x' ? 0xff : Number(v));

const widgetDir = opt('widgets', null);
if (widgetDir) for (const f of fs.readdirSync(widgetDir).filter((n) => n.endsWith('.js'))) require(path.resolve(widgetDir, f));

const layout = D.readLayout(fs.readFileSync(file, 'utf8'));
const keymap = opt('keymap', null);
const names = layout.layerNames.length ? layout.layerNames : keymap ? D.readKeymapLayerNames(fs.readFileSync(keymap, 'utf8')) : [];

const now0 = Number(opt('now', 0));
const since = opt('since', null);
const frames = Number(opt('frames', 1));
for (let f = 0; f < frames; f++) {
  const now = now0 + f * 100;
  const st = {
    fresh: !opt('stale', false),
    layer: Number(opt('layer', 0)),
    outBle: opt('ble', null) !== null,
    profile: Number(opt('ble', 0)) || 0,
    usbReady: true,
    bleConnected: true,
    bleOpen: false,
    indicators: opt('caps', false) ? 2 : 0,
    battery: { left: batt(opt('left', 86)), right: batt(opt('right', 64)) },
    link: { left: true, right: opt('right', 64) !== 'x' },
    usb: { left: !!opt('usb-left', false), right: !!opt('usb-right', false) },
    mods: [...String(opt('mods', '') === true ? '' : opt('mods', ''))].reduce((m, c) => m | (1 << 'CSAW'.indexOf(c.toUpperCase())), 0) & 15,
    modsArmed: !!opt('armed', false),
    active: true,
    keys: Number(opt('keys', 0)),
    lastKey: since === null ? -1e9 : now0 - Number(since),
    now,
  };
  const { fb, W, H } = R.render(layout, st, names, A);
  if (frames > 1) console.log(`--- t = ${now} ms`);
  const border = '+' + '-'.repeat(W) + '+';
  console.log(border);
  for (let y = 0; y < H; y++) {
    let row = '|';
    for (let x = 0; x < W; x++) row += fb[y * W + x] ? '#' : ' ';
    console.log(row + '|');
  }
  console.log(border);
}
