/* nice!view layout editor. Uses NVL_ASSETS, NVL_RENDER, NVL_DTSI and custom widgets in widgets/. */
{
  const A = window.NVL_ASSETS;
  const R = window.NVL_RENDER;
  const D = window.NVL_DTSI;
  const $ = (id) => document.getElementById(id);
  const STORE = 'nvl-editor-v2';
  let W = R.PANEL_W; // logical size, follows layout.orientation
  let H = R.PANEL_H;

  // ---------- an original example sprite: a little robot drumming on a keyboard ----------
  function buddyFrames() {
    const w = 40;
    const h = 24;
    const frames = [];
    for (const pose of ['idle', 'left', 'right']) {
      const px = new Uint8Array(w * h);
      const set = (x, y) => { if (x >= 0 && y >= 0 && x < w && y < h) px[y * w + x] = 1; };
      const rect = (x, y, rw, rh, fill) => {
        for (let yy = y; yy < y + rh; yy++) for (let xx = x; xx < x + rw; xx++) if (fill || yy === y || yy === y + rh - 1 || xx === x || xx === x + rw - 1) set(xx, yy);
      };
      const line = (x0, y0, x1, y1) => {
        const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1, dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
        let err = dx + dy;
        for (;;) { set(x0, y0); if (x0 === x1 && y0 === y1) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; } }
      };
      // antenna, head and body
      line(20, 0, 20, 2);
      set(19, 0); set(21, 0);
      rect(13, 3, 15, 11, false);
      px[3 * w + 13] = 0; px[3 * w + 27] = 0; px[13 * w + 13] = 0; px[13 * w + 27] = 0;
      if (pose === 'idle') { rect(16, 6, 2, 2, true); rect(23, 6, 2, 2, true); line(18, 10, 22, 10); }
      else { line(16, 7, 17, 6); line(17, 6, 18, 7); line(23, 7, 24, 6); line(24, 6, 25, 7); rect(19, 9, 3, 2, true); }
      // arms: up when resting, down onto the keys when tapping
      const armDown = (sx, ex, side) => { line(sx, 10, ex, 16); rect(ex - 1, 16, 3, 2, true); set(ex + side * 3, 13); set(ex + side * 4, 12); };
      const armUp = (sx, ex) => { line(sx, 10, ex, 6); rect(ex - 1, 4, 3, 2, true); };
      if (pose === 'left') armDown(13, 9, -1); else armUp(13, 9);
      if (pose === 'right') armDown(27, 31, 1); else armUp(27, 31);
      // keyboard
      rect(1, 18, 38, 6, false);
      for (let k = 4; k < 37; k += 4) {
        const pressed = (pose === 'left' && k === 8) || (pose === 'right' && k === 32);
        rect(k - 1, pressed ? 21 : 20, 2, pressed ? 1 : 2, true);
      }
      frames.push(...pack(px, w, h));
    }
    return frames;
  }

  function pack(px, w, h) {
    const stride = (w + 7) >> 3;
    const out = new Array(stride * h).fill(0);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[y * w + x]) out[y * stride + (x >> 3)] |= 0x80 >> (x & 7);
    return out;
  }

  // ---------- presets ----------
  const wd = (name, widget, x, y, w, h, extra) => ({
    name, widget, x, y, w, h, font: 'normal', scale: 1, align: 'left', style: 'default', half: 'left', which: 'caps',
    text: '', frame: false, inverse: false, bitmap: [], custom: '', params: [], trigger: 'loop', frameMs: 200, idleMs: 1000, ...extra,
  });
  const NAMES = ['BASE', 'LOWER', 'RAISE', 'ADJUST'];
  const base = (orientation, widgets, extra) => ({ orientation, rotate180: false, invert: false, writeLayerNames: true, layerNames: NAMES.slice(), widgets, ...extra });
  const PRESETS = {
    'Split status': base('landscape', [
      wd('title', 'layer', 0, 0, 160, 22, { scale: 2, align: 'center', inverse: true }),
      wd('layer_dots', 'layers', 0, 25, 160, 5, { align: 'center' }),
      wd('label_l', 'text', 2, 33, 8, 14, { text: 'L' }),
      wd('battery_l', 'battery', 12, 35, 22, 10),
      wd('percent_l', 'battery', 37, 33, 20, 14, { style: 'percent', font: 'small' }),
      wd('link_l', 'link', 58, 33, 20, 14),
      wd('label_r', 'text', 82, 33, 8, 14, { text: 'R' }),
      wd('battery_r', 'battery', 92, 35, 22, 10, { half: 'right' }),
      wd('percent_r', 'battery', 117, 33, 20, 14, { style: 'percent', font: 'small', half: 'right' }),
      wd('link_r', 'link', 138, 33, 20, 14, { half: 'right' }),
      wd('divider', 'rect', 0, 49, 160, 1, { style: 'fill' }),
      wd('output', 'output', 2, 52, 60, 16),
      wd('caps', 'indicator', 64, 53, 32, 13, { font: 'small', align: 'center', inverse: true }),
      wd('name', 'text', 98, 52, 60, 16, { align: 'right', text: 'ZMK' }),
    ]),
    'Typing buddy': base('landscape', [
      wd('title', 'layer', 2, 1, 108, 18, { scale: 2 }),
      wd('output', 'output', 112, 2, 46, 16, { align: 'right' }),
      wd('divider', 'rect', 0, 21, 160, 1, { style: 'fill' }),
      wd('buddy', 'anim', 4, 30, 40, 24, { trigger: 'keys', idleMs: 800, bitmap: buddyFrames() }),
      wd('batteries', 'custom', 54, 27, 100, 20, { custom: 'bat_pair', params: [2] }),
      wd('caps', 'indicator', 54, 53, 32, 13, { font: 'small', align: 'center', inverse: true }),
      wd('layer_dots', 'layers', 90, 56, 66, 6, { align: 'right' }),
    ]),
    'Big layer': base('landscape', [
      wd('title', 'layer', 0, 2, 160, 40, { scale: 3, align: 'center' }),
      wd('frame', 'rect', 0, 0, 160, 68),
      wd('percent_l', 'battery', 4, 48, 40, 16, { style: 'percent' }),
      wd('output', 'output', 50, 48, 60, 16, { align: 'center' }),
      wd('percent_r', 'battery', 116, 48, 40, 16, { style: 'percent', align: 'right', half: 'right' }),
    ]),
    'Portrait': base('portrait', [
      wd('title', 'layer', 0, 0, 68, 16, { align: 'center', inverse: true }),
      wd('layer_dots', 'layers', 0, 19, 68, 5, { align: 'center' }),
      wd('output', 'output', 0, 28, 68, 18, { scale: 2, align: 'center' }),
      wd('divider', 'rect', 0, 50, 68, 1, { style: 'fill' }),
      wd('label_l', 'text', 2, 55, 8, 12, { text: 'L' }),
      wd('battery_l', 'battery', 12, 56, 28, 10),
      wd('percent_l', 'battery', 42, 55, 24, 12, { style: 'percent', font: 'small', align: 'right' }),
      wd('label_r', 'text', 2, 71, 8, 12, { text: 'R' }),
      wd('battery_r', 'battery', 12, 72, 28, 10, { half: 'right' }),
      wd('percent_r', 'battery', 42, 71, 24, 12, { style: 'percent', font: 'small', align: 'right', half: 'right' }),
      wd('link_l', 'link', 0, 87, 34, 12, { align: 'center' }),
      wd('link_r', 'link', 34, 87, 34, 12, { align: 'center', half: 'right' }),
      wd('buddy', 'anim', 14, 106, 40, 24, { trigger: 'keys', idleMs: 800, bitmap: buddyFrames() }),
      wd('caps', 'indicator', 14, 134, 40, 12, { font: 'small', align: 'center', inverse: true }),
      wd('name', 'text', 0, 148, 68, 12, { align: 'center', text: 'ZMK', font: 'small', scale: 2 }),
    ]),
    Blank: base('landscape', [], { writeLayerNames: false, layerNames: [] }),
  };

  const TYPE_DEFAULTS = {
    text: [40, 16, { text: 'TEXT' }],
    layer: [80, 18, { scale: 2 }],
    layers: [60, 6, {}],
    output: [44, 14, {}],
    link: [20, 12, {}],
    battery: [24, 10, {}],
    indicator: [32, 12, { font: 'small', inverse: true, align: 'center' }],
    rect: [40, 20, {}],
    bitmap: [32, 32, {}],
    anim: [40, 24, { trigger: 'keys' }],
    custom: [48, 16, {}],
    mods: [46, 12, { align: 'center' }],
  };
  const TYPE_HELP = {
    text: 'Fixed text.',
    layer: 'Name (or number) of the highest active layer.',
    layers: 'One square per layer; the active one is filled. Square size = height.',
    output: 'Selected output: USB or BT profile, with host connection state.',
    link: 'Whether a half is connected to the dongle.',
    battery: 'Battery of the left or right half.',
    indicator: 'Shows its text only while the host lock is on.',
    rect: 'Outline or filled box. Height 1 makes a line.',
    bitmap: 'Your own 1-bit picture.',
    anim: 'Frames that play on a loop, per key press, or while typing. Frame 0 is the idle frame for key-driven modes.',
    custom: 'A widget you write yourself, in C for the firmware and JS for this preview. See CUSTOM_WIDGETS.md.',
    mods: 'Ctrl / Shift / Alt / Win: inverted while held, outlined while a sticky key is armed. Text sets the 4 labels.',
  };
  const STYLES_FOR = {
    layer: ['default', 'number'],
    output: ['default', 'name'],
    battery: ['default', 'bar', 'percent'],
    rect: ['default', 'fill'],
    mods: ['default', 'active'],
  };
  const STYLE_LABEL = {
    layer: { default: 'Name', number: 'Number' },
    output: { default: 'Icons', name: 'Text' },
    battery: { default: 'Icon', bar: 'Bar', percent: 'Percent' },
    rect: { default: 'Outline', fill: 'Filled' },
    mods: { default: 'All four letters', active: 'Only active ones' },
  };
  const TRIGGER_LABEL = { loop: 'Loop while active', keys: 'Next frame per key press', typing: 'Loop while typing' };
  const styleOf = (w) => (STYLES_FOR[w.widget] && STYLES_FOR[w.widget].includes(w.style) ? w.style : 'default');

  // ---------- state ----------
  let layout;
  let sim = {
    fresh: true, layer: 0, outBle: false, profile: 0, usbReady: true, bleConnected: true, bleOpen: false,
    indicators: 0, battery: { left: 86, right: 64 }, link: { left: true, right: true }, usb: { left: false, right: false },
    active: true, keys: 0, lastKey: -1e9, autoType: false, mods: 0, modsArmed: false,
  };
  let keymapNames = [];
  let selected = -1;
  let hovered = -1;
  let undo = [];
  let redo = [];
  let view = { boxes: true, grid: false };
  let gh = { owner: '', repo: '', branch: 'main', path: 'config/nvl_layout.dtsi', keymap: '', token: '', remember: false, sha: null };
  let bmpSource = null; // last imported image(s), kept to re-threshold
  let paint = false;
  let editFrame = 0;

  const clone = (o) => JSON.parse(JSON.stringify(o));
  const ascii = (s) => String(s).replace(/[^\x20-\x7e]/g, '?');
  const cName = (s) => String(s).toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/^[^a-z]+/, '');
  const frameBytes = (w) => ((w.w + 7) >> 3) * w.h;

  // Fill in fields that older saves or hand-written files lack.
  function normalize(l) {
    l.orientation = l.orientation || 'landscape';
    l.widgets = l.widgets.map((w) => ({ ...wd(w.name, w.widget, w.x, w.y, w.w, w.h), ...w }));
    return l;
  }

  function syncDims() {
    ({ W, H } = R.dims(layout));
  }

  function save() {
    try {
      const g = { ...gh, sha: null };
      if (!g.remember) g.token = '';
      const s = { ...sim, lastKey: -1e9, keys: 0, autoType: false };
      localStorage.setItem(STORE, JSON.stringify({ layout, sim: s, keymapNames, view, gh: g }));
    } catch (e) { /* storage unavailable */ }
  }

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE) || localStorage.getItem('nvl-editor-v1') || 'null');
      if (s && s.layout) {
        layout = normalize(s.layout);
        sim = { ...sim, ...s.sim };
        keymapNames = s.keymapNames || [];
        view = { ...view, ...s.view };
        gh = { ...gh, ...s.gh };
        return;
      }
    } catch (e) { /* ignore */ }
    layout = clone(PRESETS['Split status']);
    keymapNames = ['default_layer', 'lower_layer', 'raise_layer', 'adjust_layer'];
  }

  function commit() {
    undo.push(JSON.stringify(layout));
    if (undo.length > 150) undo.shift();
    redo = [];
  }

  const names = () => (layout.layerNames.length ? layout.layerNames : keymapNames);

  // ---------- custom widget preview code ----------
  function loadCustomWidgets() {
    const files = window.NVL_CUSTOM_WIDGET_FILES || [];
    let pending = files.length;
    for (const f of files) {
      const el = document.createElement('script');
      el.src = 'widgets/' + f;
      el.onload = el.onerror = () => {
        if (--pending === 0) refresh({ keepProps: false });
      };
      document.body.appendChild(el);
    }
  }

  // Runs widget preview code the user chose (a local file or their repo's config/nvl_widgets).
  function runWidgetCode(text, label) {
    const el = document.createElement('script');
    el.src = URL.createObjectURL(new Blob([text, '\n//# sourceURL=', label], { type: 'text/javascript' }));
    el.onload = () => { URL.revokeObjectURL(el.src); refresh(); };
    document.body.appendChild(el);
  }
  $('widgetCode').addEventListener('change', async (e) => {
    for (const f of e.target.files || []) runWidgetCode(await f.text(), f.name);
    e.target.value = '';
  });

  // ---------- screen ----------
  const cv = $('screen');
  const ctx = cv.getContext('2d');
  const tip = $('tip');
  let Z = 5; // CSS px per LCD pixel
  let P = 5; // device px per LCD pixel (integer, keeps pixels crisp)
  let dpr = 1;

  function fit() {
    syncDims();
    const docW = document.documentElement.clientWidth;
    const chrome = docW < 640 ? 64 : 96;
    const availW = Math.min(docW - 32 - chrome, 1100);
    const availH = Math.max(320, Math.min(window.innerHeight * 0.72, 760));
    dpr = window.devicePixelRatio || 1;
    P = Math.max(1, Math.min(Math.floor(7 * dpr), Math.floor((availW * dpr) / W), Math.floor((availH * dpr) / H)));
    Z = P / dpr;
    cv.width = W * P;
    cv.height = H * P;
    cv.style.width = W * Z + 'px';
    cv.style.height = H * Z + 'px';
    draw();
  }

  function simState() {
    return { ...sim, now: performance.now() };
  }

  function draw() {
    let l = layout;
    const s = layout.widgets[selected];
    if (paint && s && s.widget === 'anim') {
      // While painting, hold the frame being edited on screen.
      const fbn = frameBytes(s);
      l = { ...layout, widgets: layout.widgets.map((w, i) => (i === selected ? { ...w, widget: 'bitmap', bitmap: w.bitmap.slice(editFrame * fbn, (editFrame + 1) * fbn) } : w)) };
    }
    const { fb } = R.render(l, simState(), names(), A);
    const lw = Math.max(1, Math.round(dpr));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#c3c9ba';
    ctx.fillRect(0, 0, W * P, H * P);
    ctx.fillStyle = '#1b201d';
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (fb[y * W + x]) ctx.fillRect(x * P, y * P, P, P);
    if (view.grid && Z >= 4) {
      ctx.fillStyle = 'rgba(0,0,0,.08)';
      for (let x = 1; x < W; x++) ctx.fillRect(x * P, 0, lw, H * P);
      for (let y = 1; y < H; y++) ctx.fillRect(0, y * P, W * P, lw);
    }
    layout.widgets.forEach((w, i) => {
      if (i === selected || (!view.boxes && i !== hovered)) return;
      ctx.strokeStyle = i === hovered ? 'rgba(214,18,126,.9)' : 'rgba(214,18,126,.4)';
      ctx.setLineDash([3 * lw, 3 * lw]);
      ctx.lineWidth = lw;
      ctx.strokeRect(w.x * P + lw / 2, w.y * P + lw / 2, w.w * P - lw, w.h * P - lw);
    });
    ctx.setLineDash([]);
    if (s) {
      const t = 2 * lw;
      const hs = 9 * lw;
      ctx.strokeStyle = '#d6127e';
      ctx.lineWidth = t;
      ctx.strokeRect(s.x * P + t / 2, s.y * P + t / 2, s.w * P - t, s.h * P - t);
      ctx.fillStyle = '#d6127e';
      ctx.fillRect((s.x + s.w) * P - hs, (s.y + s.h) * P - hs, hs, hs);
    }
  }

  // Animations: redraw ~25 fps while any anim widget exists.
  let lastAuto = 0;
  setInterval(() => {
    if (document.hidden || !layout) return;
    const now = performance.now();
    if (sim.autoType && now - lastAuto > 120 + Math.random() * 180) {
      lastAuto = now;
      tapKey();
      return;
    }
    if (layout.widgets.some((w) => w.widget === 'anim' || w.widget === 'custom')) draw();
  }, 40);

  function tapKey() {
    sim.keys++;
    sim.lastKey = performance.now();
    draw();
  }

  function refresh(opts = {}) {
    syncDims();
    // The panel's native orientation is landscape with the pins on the left.
    const pins = layout.orientation === 'portrait' ? (layout.rotate180 ? 'bottom' : 'top') : layout.rotate180 ? 'right' : 'left';
    $('board').className = 'board pins-' + pins;
    $('pinsHint').textContent = `(pins ${pins === 'left' || pins === 'right' ? 'on the ' : 'at the '}${pins})`;
    for (const b of $('orient').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === layout.orientation));
    $('rotate').checked = layout.rotate180;
    $('invert').checked = layout.invert;
    $('boxes').checked = view.boxes;
    $('grid').checked = view.grid;
    if (!opts.keepNames) $('layerNames').value = layout.layerNames.length ? layout.layerNames.join('\n') : keymapNames.join('\n');
    $('writeNames').checked = !!layout.writeLayerNames;
    $('undoBtn').disabled = !undo.length;
    $('redoBtn').disabled = !redo.length;
    if (cv.width !== W * P || cv.height !== H * P) fit();
    else draw();
    renderList();
    if (!opts.keepProps) renderProps();
    if (!opts.keepSim) renderSim();
    $('code').textContent = D.writeLayout(layout);
    save();
  }

  // ---------- pointer on screen ----------
  let drag = null;

  function toPx(ev) {
    const r = cv.getBoundingClientRect();
    return { x: ((ev.clientX - r.left) / r.width) * W, y: ((ev.clientY - r.top) / r.height) * H, cssX: ev.clientX - r.left, cssY: ev.clientY - r.top };
  }

  function hit(p) {
    for (let i = layout.widgets.length - 1; i >= 0; i--) {
      const w = layout.widgets[i];
      if (p.x >= w.x && p.x < w.x + w.w && p.y >= w.y && p.y < w.y + w.h) return i;
    }
    return -1;
  }

  function bitmapPx(w, off, x, y) {
    const stride = (w.w + 7) >> 3;
    return (w.bitmap[off + y * stride + (x >> 3)] || 0) & (0x80 >> (x & 7));
  }

  function setBitmapPx(w, off, x, y, on) {
    const stride = (w.w + 7) >> 3;
    while (w.bitmap.length < off + frameBytes(w)) w.bitmap.push(0);
    const i = off + y * stride + (x >> 3);
    if (on) w.bitmap[i] |= 0x80 >> (x & 7);
    else w.bitmap[i] &= ~(0x80 >> (x & 7)) & 0xff;
  }

  // Keep a bitmap's pixels in place when its widget is resized (every frame of an anim).
  function reshape(bytes, ow, oh, nw, nh) {
    const os = (ow + 7) >> 3;
    const ns = (nw + 7) >> 3;
    const ofb = os * oh;
    const frames = ofb > 0 ? Math.max(1, Math.floor(bytes.length / ofb)) : 1;
    const out = new Array(ns * nh * frames).fill(0);
    for (let f = 0; f < frames; f++) {
      for (let y = 0; y < Math.min(oh, nh); y++) {
        for (let x = 0; x < Math.min(ow, nw); x++) {
          if ((bytes[f * ofb + y * os + (x >> 3)] || 0) & (0x80 >> (x & 7))) out[f * ns * nh + y * ns + (x >> 3)] |= 0x80 >> (x & 7);
        }
      }
    }
    return out;
  }

  function showTip(i, ev) {
    if (i < 0 || drag) {
      tip.style.display = 'none';
      return;
    }
    const w = layout.widgets[i];
    const type = w.widget === 'custom' ? 'custom: ' + (w.custom || '?') : w.widget;
    tip.innerHTML = '';
    const b = document.createElement('b');
    b.textContent = w.name;
    tip.append(b, document.createTextNode(' · ' + type + ` · ${w.x},${w.y} ${w.w}×${w.h}`));
    const host = cv.parentElement.getBoundingClientRect();
    tip.style.left = ev.clientX - host.left + 'px';
    tip.style.top = ev.clientY - host.top + 'px';
    tip.style.display = 'block';
  }

  const painting = (s) => paint && s && (s.widget === 'bitmap' || s.widget === 'anim');

  cv.addEventListener('pointerdown', (ev) => {
    const p = toPx(ev);
    const s = layout.widgets[selected];
    cv.setPointerCapture(ev.pointerId);
    tip.style.display = 'none';
    if (s && Math.abs(p.cssX - (s.x + s.w) * Z) < 12 && Math.abs(p.cssY - (s.y + s.h) * Z) < 12) {
      commit();
      drag = { mode: 'resize', w0: s.w, h0: s.h, x0: p.x, y0: p.y, bmp: s.bitmap.slice() };
      return;
    }
    if (painting(s) && hit(p) === selected) {
      commit();
      const off = s.widget === 'anim' ? editFrame * frameBytes(s) : 0;
      const bx = Math.floor(p.x) - s.x;
      const by = Math.floor(p.y) - s.y;
      drag = { mode: 'paint', off, value: !bitmapPx(s, off, bx, by) };
      setBitmapPx(s, off, bx, by, drag.value);
      refresh({ keepProps: true, keepSim: true });
      return;
    }
    const i = hit(p);
    selected = i;
    if (i >= 0) {
      const w = layout.widgets[i];
      drag = { mode: 'move', dx: p.x - w.x, dy: p.y - w.y, snap: JSON.stringify(layout), moved: false };
    } else drag = null;
    editFrame = 0;
    refresh({ keepSim: true });
  });

  cv.addEventListener('pointermove', (ev) => {
    const p = toPx(ev);
    $('cursorPos').textContent = `x ${Math.max(0, Math.min(W - 1, Math.floor(p.x)))}, y ${Math.max(0, Math.min(H - 1, Math.floor(p.y)))}`;
    if (!drag) {
      const i = hit(p);
      if (i !== hovered) {
        hovered = i;
        draw();
      }
      showTip(i, ev);
      return;
    }
    const s = layout.widgets[selected];
    if (!s) return;
    if (drag.mode === 'move') {
      const nx = Math.max(0, Math.min(W - 1, Math.round(p.x - drag.dx)));
      const ny = Math.max(0, Math.min(H - 1, Math.round(p.y - drag.dy)));
      if (nx === s.x && ny === s.y) return;
      if (!drag.moved) {
        undo.push(drag.snap);
        redo = [];
        drag.moved = true;
      }
      s.x = nx;
      s.y = ny;
    } else if (drag.mode === 'resize') {
      s.w = Math.max(1, Math.min(W - s.x, Math.round(drag.w0 + p.x - drag.x0)));
      s.h = Math.max(1, Math.min(H - s.y, Math.round(drag.h0 + p.y - drag.y0)));
      if (s.widget === 'bitmap' || s.widget === 'anim') s.bitmap = reshape(drag.bmp, drag.w0, drag.h0, s.w, s.h);
    } else if (drag.mode === 'paint') {
      const bx = Math.floor(p.x) - s.x;
      const by = Math.floor(p.y) - s.y;
      if (bx >= 0 && by >= 0 && bx < s.w && by < s.h) setBitmapPx(s, drag.off, bx, by, drag.value);
    }
    draw();
    updateGeomInputs();
  });

  cv.addEventListener('pointerleave', () => {
    hovered = -1;
    tip.style.display = 'none';
    draw();
  });

  const endDrag = () => {
    if (!drag) return;
    drag = null;
    refresh({ keepSim: true });
  };
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);

  // ---------- widget list ----------
  function renderList() {
    const list = $('list');
    if (!layout.widgets.length) {
      list.innerHTML = '<p class="empty">No widgets yet. Add one above.</p>';
      return;
    }
    list.innerHTML = '';
    layout.widgets.forEach((w, i) => {
      const row = document.createElement('div');
      row.className = 'row' + (i === selected ? ' sel' : '');
      row.tabIndex = 0;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(i === selected));
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = w.widget === 'custom' ? w.custom || 'custom' : w.widget;
      const nm = document.createElement('span');
      nm.className = 'nm';
      nm.textContent = w.name;
      const xy = document.createElement('span');
      xy.className = 'xy';
      xy.textContent = `${w.x},${w.y} ${w.w}×${w.h}`;
      row.append(tag, nm, xy);
      const pick = () => { selected = i; editFrame = 0; refresh({ keepSim: true }); };
      row.addEventListener('click', pick);
      row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      list.appendChild(row);
    });
  }

  const adds = $('adds');
  for (const t of R.WIDGETS) {
    const b = document.createElement('button');
    b.className = 'btn small';
    b.textContent = '+ ' + t;
    b.title = TYPE_HELP[t];
    b.addEventListener('click', () => addWidget(t));
    adds.appendChild(b);
  }

  function uniqueName(base) {
    const used = new Set(layout.widgets.map((w) => w.name));
    let n = base;
    for (let k = 2; used.has(n); k++) n = base + '_' + k;
    return n;
  }

  function addWidget(t) {
    commit();
    let [w, h, extra] = TYPE_DEFAULTS[t];
    extra = clone(extra);
    if (t === 'custom') {
      const first = Object.keys(R.CUSTOM)[0] || 'my_widget';
      const def = R.CUSTOM[first];
      extra.custom = first;
      if (def) {
        if (def.size) [w, h] = def.size;
        extra.params = (def.params || []).map((p) => p.default ?? 0);
      }
    }
    w = Math.min(w, W);
    h = Math.min(h, H);
    const nw = wd(uniqueName(t === 'custom' ? extra.custom : t), t, Math.max(0, Math.round((W - w) / 2)), Math.max(0, Math.round((H - h) / 2)), w, h, extra);
    if (t === 'bitmap') nw.bitmap = defaultBitmap(w, h);
    if (t === 'anim') nw.bitmap = [...blinkFrame(w, h, 0), ...blinkFrame(w, h, 1), ...blinkFrame(w, h, 2)];
    layout.widgets.push(nw);
    selected = layout.widgets.length - 1;
    editFrame = 0;
    refresh({ keepSim: true });
  }

  function defaultBitmap(w, h) {
    const stride = (w + 7) >> 3;
    const out = new Array(stride * h).fill(0);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((x + y) % 8 === 0 || x === 0 || y === 0 || x === w - 1 || y === h - 1) out[y * stride + (x >> 3)] |= 0x80 >> (x & 7);
    return out;
  }

  // Placeholder frames for a new anim: a box with a bar that moves.
  function blinkFrame(w, h, k) {
    const px = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x === 0 || y === 0 || x === w - 1 || y === h - 1) px[y * w + x] = 1;
    const bw = Math.max(1, Math.floor((w - 4) / 3));
    for (let y = 2; y < h - 2; y++) for (let x = 2 + k * bw; x < 2 + (k + 1) * bw; x++) px[y * w + x] = 1;
    return pack(px, w, h);
  }

  function moveSel(d) {
    const j = selected + d;
    if (selected < 0 || j < 0 || j >= layout.widgets.length) return;
    commit();
    const ws = layout.widgets;
    [ws[selected], ws[j]] = [ws[j], ws[selected]];
    selected = j;
    refresh({ keepSim: true });
  }
  function dupSel() {
    const s = layout.widgets[selected];
    if (!s) return;
    commit();
    const c = clone(s);
    c.name = uniqueName(s.name);
    c.x = Math.min(W - 1, c.x + 4);
    c.y = Math.min(H - 1, c.y + 4);
    layout.widgets.splice(selected + 1, 0, c);
    selected++;
    refresh({ keepSim: true });
  }
  function delSel() {
    if (selected < 0) return;
    commit();
    layout.widgets.splice(selected, 1);
    selected = Math.min(selected, layout.widgets.length - 1);
    refresh({ keepSim: true });
  }
  $('upBtn').onclick = () => moveSel(-1);
  $('downBtn').onclick = () => moveSel(1);
  $('dupBtn').onclick = dupSel;
  $('delBtn').onclick = delSel;

  // ---------- properties ----------
  function field(label, input, cls) {
    const l = document.createElement('label');
    l.className = 'f ' + (cls || '');
    const s = document.createElement('span');
    s.textContent = label;
    l.append(s, input);
    return l;
  }
  function numInput(id, min, max) {
    const i = document.createElement('input');
    i.type = 'number';
    i.min = min;
    i.max = max;
    i.id = id;
    i.inputMode = 'numeric';
    return i;
  }
  function selectInput(id, opts, labels) {
    const s = document.createElement('select');
    s.id = id;
    for (const o of opts) {
      const op = document.createElement('option');
      op.value = o;
      op.textContent = labels ? labels[o] || o : o;
      s.appendChild(op);
    }
    return s;
  }
  function check(label, id) {
    const l = document.createElement('label');
    l.className = 'chk';
    const i = document.createElement('input');
    i.type = 'checkbox';
    i.id = id;
    l.append(i, document.createTextNode(' ' + label));
    return l;
  }
  function button(label, fn, pressed) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn small';
    b.textContent = label;
    if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
    b.addEventListener('click', fn);
    return b;
  }

  function updateGeomInputs() {
    const s = layout.widgets[selected];
    if (!s) return;
    for (const k of ['x', 'y', 'w', 'h']) {
      const el = $('p_' + k);
      if (el && document.activeElement !== el) el.value = s[k];
    }
  }

  // Which common fields a widget shows (custom widgets declare theirs).
  function relevant(s) {
    if (s.widget !== 'custom') return new Set(D.RELEVANT[s.widget]);
    const def = R.CUSTOM[s.custom];
    return new Set(def ? ['custom', 'params', ...(def.uses || [])] : D.RELEVANT.custom);
  }

  function renderProps() {
    const box = $('props');
    box.innerHTML = '';
    const s = layout.widgets[selected];
    if (!s) {
      box.innerHTML = '<p class="empty">Select a widget on the screen or in the list. Drag to move, drag the corner square to resize, arrow keys nudge (Shift for 4 px). Hover to see names.</p>';
      return;
    }
    const def = s.widget === 'custom' ? R.CUSTOM[s.custom] : null;
    const help = document.createElement('p');
    help.className = 'empty';
    help.style.marginBottom = '10px';
    help.textContent = def && def.help ? def.help : s.widget === 'custom' && s.custom && !def ? `No preview code loaded for "${s.custom}". The firmware needs widgets/${s.custom}.c; the editor needs docs/widgets/${s.custom}.js.` : TYPE_HELP[s.widget];
    box.appendChild(help);

    const form = document.createElement('div');
    form.className = 'form';
    const rel = relevant(s);
    const nameIn = document.createElement('input');
    nameIn.id = 'p_name';
    nameIn.value = s.name;
    form.append(field('Name', nameIn, 'half'), field('Type', selectInput('p_widget', R.WIDGETS), 'half'));
    form.append(field('X', numInput('p_x', 0, W - 1)), field('Y', numInput('p_y', 0, H - 1)), field('Width', numInput('p_w', 1, W)), field('Height', numInput('p_h', 1, H)));

    if (s.widget === 'custom') {
      const ci = document.createElement('input');
      ci.id = 'p_custom';
      ci.setAttribute('list', 'customList');
      ci.autocomplete = 'off';
      const dl = document.createElement('datalist');
      dl.id = 'customList';
      for (const n of Object.keys(R.CUSTOM)) {
        const o = document.createElement('option');
        o.value = n;
        dl.appendChild(o);
      }
      form.append(field('Custom widget', ci, 'full'), dl);
      if (def && def.params) {
        def.params.forEach((pd, i) => {
          const pi = numInput('p_param_' + i, pd.min ?? -32768, pd.max ?? 32767);
          pi.title = pd.help || '';
          form.append(field(pd.name || 'param ' + i, pi, 'half'));
        });
      } else if (!def) {
        const pi = document.createElement('input');
        pi.id = 'p_params';
        pi.placeholder = 'e.g. 2 0 10';
        form.append(field('Params (integers)', pi, 'full'));
      }
    }
    if (rel.has('text')) {
      const t = document.createElement('input');
      t.id = 'p_text';
      t.maxLength = 40;
      if (s.widget === 'indicator') t.placeholder = R.WHICH_DEFAULT_TEXT[s.which];
      if (s.widget === 'mods') { t.placeholder = R.MODS_DEFAULT_TEXT; t.maxLength = 4; }
      form.append(field('Text', t, 'full'));
    }
    if (STYLES_FOR[s.widget]) form.append(field('Style', selectInput('p_style', STYLES_FOR[s.widget], STYLE_LABEL[s.widget]), 'half'));
    if (rel.has('half')) form.append(field('Half', selectInput('p_half', R.HALVES), 'half'));
    if (rel.has('which')) form.append(field('Lock', selectInput('p_which', R.WHICH, { caps: 'Caps Lock', num: 'Num Lock', scroll: 'Scroll Lock' }), 'half'));
    const textual = rel.has('font') && !(s.widget === 'battery' && s.style !== 'percent');
    if (textual) form.append(field('Font', selectInput('p_font', R.FONTS, { normal: 'Normal 8×8', small: 'Small 3×5' }), 'half'));
    if (rel.has('scale') && (textual || s.widget === 'link' || s.widget === 'custom')) form.append(field('Scale', selectInput('p_scale', ['1', '2', '3', '4']), 'half'));
    if (rel.has('align') && (textual || s.widget === 'link' || s.widget === 'layers' || s.widget === 'custom')) form.append(field('Align', selectInput('p_align', R.ALIGNS), 'half'));
    if (s.widget === 'anim') {
      form.append(field('Plays', selectInput('p_trigger', R.TRIGGERS, TRIGGER_LABEL), 'full'));
      form.append(field('Frame ms', numInput('p_frameMs', 20, 5000), 'half'), field('Idle after ms', numInput('p_idleMs', 50, 60000), 'half'));
    }
    const flags = document.createElement('div');
    flags.className = 'full';
    flags.style.display = 'flex';
    flags.style.gap = '18px';
    if (rel.has('frame')) flags.append(check('Frame', 'p_frame'));
    if (rel.has('inverse')) flags.append(check('Inverse', 'p_inverse'));
    form.append(flags);
    if (s.widget === 'bitmap' || s.widget === 'anim') form.append(pictureTools(s));
    box.appendChild(form);

    // fill values
    for (const k of ['widget', 'x', 'y', 'w', 'h', 'text', 'half', 'which', 'font', 'align', 'custom', 'trigger', 'frameMs', 'idleMs']) {
      const el = $('p_' + k);
      if (el) el.value = s[k];
    }
    if ($('p_style')) $('p_style').value = styleOf(s);
    if ($('p_scale')) $('p_scale').value = String(s.scale);
    if ($('p_params')) $('p_params').value = (s.params || []).join(' ');
    if (def && def.params) def.params.forEach((pd, i) => { $('p_param_' + i).value = s.params[i] ?? pd.default ?? 0; });
    for (const k of ['frame', 'inverse']) if ($('p_' + k)) $('p_' + k).checked = !!s[k];

    // wire
    let pending = true;
    form.addEventListener('focusin', () => { pending = true; });
    form.addEventListener('input', (e) => {
      const el = e.target;
      if (!el.id || !el.id.startsWith('p_') || el.dataset.tool) return;
      const k = el.id.slice(2);
      if (pending) { commit(); pending = el.tagName === 'SELECT' || el.type === 'checkbox'; }
      const ow = s.w;
      const oh = s.h;
      let rebuild = el.tagName === 'SELECT';
      if (k === 'name') s.name = el.value.replace(/[^A-Za-z0-9_]/g, '_');
      else if (['x', 'y', 'w', 'h', 'frameMs', 'idleMs'].includes(k)) {
        const v = parseInt(el.value, 10);
        if (Number.isNaN(v)) return;
        if (k === 'frameMs' || k === 'idleMs') s[k] = Math.max(1, v);
        else s[k] = Math.max(k === 'w' || k === 'h' ? 1 : 0, Math.min(k === 'x' || k === 'w' ? W : H, v));
      } else if (k === 'scale') s.scale = parseInt(el.value, 10) || 1;
      else if (k.startsWith('param_')) {
        const i = parseInt(k.slice(6), 10);
        const v = parseInt(el.value, 10);
        const defs = (def && def.params) || [];
        while (s.params.length < defs.length) s.params.push(defs[s.params.length].default ?? 0);
        s.params[i] = Number.isNaN(v) ? defs[i].default ?? 0 : v;
      } else if (k === 'params') s.params = el.value.split(/[\s,]+/).filter(Boolean).map((t) => parseInt(t, 10)).filter((v) => !Number.isNaN(v));
      else if (k === 'custom') {
        s.custom = cName(el.value);
        const nd = R.CUSTOM[s.custom];
        if (nd) s.params = (nd.params || []).map((p, i) => s.params[i] ?? p.default ?? 0);
        rebuild = !!nd || rebuild;
      } else if (el.type === 'checkbox') s[k] = el.checked;
      else if (k === 'text') s.text = ascii(el.value);
      else s[k] = el.value;
      if (k === 'widget') {
        Object.assign(s, typeSwitch(s));
        editFrame = 0;
      }
      if ((s.widget === 'bitmap' || s.widget === 'anim') && (s.w !== ow || s.h !== oh)) s.bitmap = reshape(s.bitmap, ow, oh, s.w, s.h);
      refresh({ keepProps: !rebuild, keepSim: true });
    });
  }

  function typeSwitch(s) {
    const out = { style: styleOf(s) };
    if ((s.widget === 'bitmap' || s.widget === 'anim') && !s.bitmap.length) out.bitmap = defaultBitmap(s.w, s.h);
    if (s.widget === 'bitmap' && s.bitmap.length > frameBytes(s)) out.bitmap = s.bitmap.slice(0, frameBytes(s));
    if (s.widget === 'custom' && !s.custom) out.custom = Object.keys(R.CUSTOM)[0] || 'my_widget';
    return out;
  }

  // ---------- picture tools (bitmap and anim) ----------
  function pictureTools(s) {
    const anim = s.widget === 'anim';
    const fbn = frameBytes(s);
    const count = D.frameCount(s);
    editFrame = Math.min(editFrame, count - 1);
    const box = document.createElement('div');
    box.className = 'bmp';
    box.innerHTML = `<span class="f">${anim ? 'Frames' : 'Picture'}</span>`;

    const setFrames = (frames) => { s.bitmap = frames.flat(); };
    const getFrames = () => Array.from({ length: count }, (_, i) => Array.from({ length: fbn }, (_, j) => s.bitmap[i * fbn + j] || 0));
    const rerender = () => { refresh({ keepSim: true }); };

    if (anim) {
      const nav = document.createElement('div');
      nav.className = 'frames';
      const out = document.createElement('output');
      out.textContent = `${editFrame + 1} / ${count}`;
      nav.append(
        button('◀', () => { editFrame = (editFrame + count - 1) % count; paint = true; rerender(); }),
        out,
        button('▶', () => { editFrame = (editFrame + 1) % count; paint = true; rerender(); }),
        button('Add', () => { commit(); const f = getFrames(); f.splice(editFrame + 1, 0, new Array(fbn).fill(0)); setFrames(f); editFrame++; paint = true; rerender(); }),
        button('Duplicate', () => { commit(); const f = getFrames(); f.splice(editFrame + 1, 0, f[editFrame].slice()); setFrames(f); editFrame++; paint = true; rerender(); }),
        button('Delete', () => { if (count < 2) return; commit(); const f = getFrames(); f.splice(editFrame, 1); setFrames(f); editFrame = Math.max(0, editFrame - 1); rerender(); }),
      );
      box.append(nav);
    }

    const bar = document.createElement('div');
    bar.className = 'listbar';
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = 'image/*';
    file.multiple = anim;
    file.hidden = true;
    file.dataset.tool = '1';
    const pick = document.createElement('label');
    pick.className = 'btn small';
    pick.style.display = 'inline-flex';
    pick.style.alignItems = 'center';
    pick.textContent = anim ? 'Import images / GIF' : 'Import image';
    pick.appendChild(file);
    bar.append(
      pick,
      button(paint ? 'Stop painting' : 'Paint pixels', () => { paint = !paint; rerender(); }, paint),
      button('Invert', () => {
        commit();
        const off = anim ? editFrame * fbn : 0;
        for (let i = 0; i < fbn; i++) s.bitmap[off + i] = ~(s.bitmap[off + i] || 0) & 0xff;
        rerender();
      }),
      button('Clear', () => {
        commit();
        const off = anim ? editFrame * fbn : 0;
        for (let i = 0; i < fbn; i++) s.bitmap[off + i] = 0;
        rerender();
      }),
    );
    box.append(bar);

    const thr = document.createElement('input');
    thr.type = 'range';
    thr.min = 1;
    thr.max = 254;
    thr.value = bmpSource ? bmpSource.threshold : 128;
    thr.id = 'p_thr';
    thr.dataset.tool = '1';
    const dith = check('Dither', 'p_dither');
    dith.querySelector('input').dataset.tool = '1';
    box.append(field('Threshold', thr), dith);
    let strip = null;
    if (anim) {
      strip = numInput('p_strip', 1, 64);
      strip.dataset.tool = '1';
      strip.value = bmpSource ? bmpSource.strip : 1;
      box.append(field('Frames side by side in one image (sprite strip)', strip));
    }
    const note = document.createElement('p');
    note.className = 'empty';
    note.style.fontSize = '14px';
    note.textContent = anim
      ? 'Images are fitted to the widget size; resize first. Several files become frames in name order; an animated GIF is split into frames where the browser supports it. Frame 0 is the idle pose for key-driven modes.'
      : 'The image is fitted to the widget size. Resize the widget first, then import. Paint: click pixels on the screen.';
    box.appendChild(note);
    setTimeout(() => { if ($('p_dither')) $('p_dither').checked = bmpSource ? bmpSource.dither : true; });

    file.addEventListener('change', async () => {
      const files = [...(file.files || [])].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      if (!files.length) return;
      const sources = [];
      for (const f of files) {
        if (anim && f.type === 'image/gif' && 'ImageDecoder' in window) {
          try {
            const dec = new ImageDecoder({ data: await f.arrayBuffer(), type: 'image/gif' });
            await dec.tracks.ready;
            const n = dec.tracks.selectedTrack.frameCount;
            for (let i = 0; i < n; i++) {
              const { image } = await dec.decode({ frameIndex: i });
              sources.push(await createImageBitmap(image));
              image.close();
            }
            continue;
          } catch (e) { /* fall back to a single image */ }
        }
        sources.push(await createImageBitmap(f));
      }
      bmpSource = { sources, threshold: Number(thr.value), dither: $('p_dither').checked, strip: strip ? Math.max(1, parseInt(strip.value, 10) || 1) : 1 };
      commit();
      convertSources(s);
      if (anim) editFrame = 0;
      rerender();
    });
    const reconv = () => {
      if (!bmpSource) return;
      bmpSource.threshold = Number(thr.value);
      bmpSource.dither = $('p_dither').checked;
      if (strip) bmpSource.strip = Math.max(1, parseInt(strip.value, 10) || 1);
      convertSources(s);
      refresh({ keepProps: true, keepSim: true });
    };
    thr.addEventListener('input', reconv);
    dith.addEventListener('input', reconv);
    if (strip) strip.addEventListener('change', reconv);
    return box;
  }

  function convertSources(s) {
    const { sources, threshold, dither, strip } = bmpSource;
    const frames = [];
    for (const src of sources) {
      const n = s.widget === 'anim' ? strip : 1;
      const cw = src.width / n;
      for (let i = 0; i < n; i++) frames.push(convertImage(src, i * cw, 0, cw, src.height, s.w, s.h, threshold, dither));
    }
    s.bitmap = (s.widget === 'anim' ? frames : frames.slice(0, 1)).flat();
  }

  function convertImage(img, sx, sy, sw, sh, w, h, threshold, dither) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);
    const k = Math.min(w / sw, h / sh);
    const dw = sw * k;
    const dh = sh * k;
    g.drawImage(img, sx, sy, sw, sh, (w - dw) / 2, (h - dh) / 2, dw, dh);
    const d = g.getImageData(0, 0, w, h).data;
    const lum = new Float32Array(w * h);
    for (let i = 0; i < lum.length; i++) lum[i] = d[i * 4 + 3] < 128 ? 255 : 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    const stride = (w + 7) >> 3;
    const out = new Array(stride * h).fill(0);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const ink = lum[i] < threshold;
        if (ink) out[y * stride + (x >> 3)] |= 0x80 >> (x & 7);
        if (dither) {
          const err = lum[i] - (ink ? 0 : 255);
          if (x + 1 < w) lum[i + 1] += (err * 7) / 16;
          if (y + 1 < h) {
            if (x > 0) lum[i + w - 1] += (err * 3) / 16;
            lum[i + w] += (err * 5) / 16;
            if (x + 1 < w) lum[i + w + 1] += err / 16;
          }
        }
      }
    }
    return out;
  }

  // ---------- preview status ----------
  function renderSim() {
    const box = $('sim');
    const n = names();
    const seg = (id, opts, cur) => `<span class="seg" id="${id}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${String(v) === String(cur)}">${l}</button>`).join('')}</span>`;
    const layerOpts = (n.length ? n : ['0', '1', '2', '3']).map((nm, i) => `<option value="${i}">${i}: ${escapeHtml(nm)}</option>`).join('');
    box.innerHTML = `
      <label class="chk"><input type="checkbox" id="s_fresh"> Dongle connected (status arriving)</label>
      <div class="line"><label class="f" style="flex:1">Active layer<select id="s_layer">${layerOpts}</select></label></div>
      <div class="line">${seg('s_out', [['usb', 'USB'], ['ble', 'Bluetooth']], sim.outBle ? 'ble' : 'usb')}
        ${sim.outBle ? seg('s_prof', [0, 1, 2, 3, 4].map((p) => [p, 'BT' + (p + 1)]), sim.profile) : ''}</div>
      <div class="line">${sim.outBle
        ? '<label class="chk"><input type="checkbox" id="s_blec"> Host connected</label><label class="chk"><input type="checkbox" id="s_bleo"> Not paired yet</label>'
        : '<label class="chk"><input type="checkbox" id="s_usb"> USB host ready</label>'}</div>
      <div class="line"><span>Mods</span>${['Ctrl', 'Shift', 'Alt', 'Win'].map((m, i) => `<label class="chk"><input type="checkbox" id="s_m_${i}"> ${m}</label>`).join('')}<label class="chk"><input type="checkbox" id="s_marmed"> Sticky</label></div>
      <div class="line"><label class="chk"><input type="checkbox" id="s_caps"> Caps</label><label class="chk"><input type="checkbox" id="s_num"> Num</label><label class="chk"><input type="checkbox" id="s_scroll"> Scroll</label></div>
      ${['left', 'right'].map((h) => `<div class="batt"><span>${h === 'left' ? 'Left' : 'Right'}</span><input type="range" min="0" max="100" id="s_b_${h}" aria-label="${h} battery"><output id="s_bo_${h}"></output><label class="chk"><input type="checkbox" id="s_l_${h}"> Linked</label><label class="chk"><input type="checkbox" id="s_u_${h}"> USB</label></div>`).join('')}
      <div class="line"><button type="button" class="btn small" id="s_tap">Tap a key</button><label class="chk"><input type="checkbox" id="s_auto"> Keep typing</label><label class="chk"><input type="checkbox" id="s_active"> Keyboard awake</label></div>`;
    $('s_fresh').checked = sim.fresh;
    $('s_layer').value = String(sim.layer);
    if ($('s_blec')) $('s_blec').checked = sim.bleConnected;
    if ($('s_bleo')) $('s_bleo').checked = sim.bleOpen;
    if ($('s_usb')) $('s_usb').checked = sim.usbReady;
    $('s_caps').checked = !!(sim.indicators & 2);
    $('s_num').checked = !!(sim.indicators & 1);
    $('s_scroll').checked = !!(sim.indicators & 4);
    $('s_auto').checked = sim.autoType;
    for (let i = 0; i < 4; i++) $('s_m_' + i).checked = !!(sim.mods & (1 << i));
    $('s_marmed').checked = !!sim.modsArmed;
    $('s_active').checked = sim.active;
    for (const h of ['left', 'right']) {
      const v = sim.battery[h];
      $('s_b_' + h).value = v === 0xff ? 0 : v;
      $('s_bo_' + h).textContent = v === 0xff ? '—' : v + '%';
      $('s_l_' + h).checked = sim.link[h];
      $('s_u_' + h).checked = !!(sim.usb && sim.usb[h]);
    }
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  $('sim').addEventListener('input', (e) => {
    const id = e.target.id;
    if (id === 's_fresh') sim.fresh = e.target.checked;
    else if (id === 's_layer') sim.layer = parseInt(e.target.value, 10);
    else if (id === 's_blec') sim.bleConnected = e.target.checked;
    else if (id === 's_bleo') sim.bleOpen = e.target.checked;
    else if (id === 's_usb') sim.usbReady = e.target.checked;
    else if (id === 's_auto') sim.autoType = e.target.checked;
    else if (id.startsWith('s_m_')) sim.mods = e.target.checked ? (sim.mods | (1 << +id.slice(4))) : (sim.mods & ~(1 << +id.slice(4)));
    else if (id === 's_marmed') sim.modsArmed = e.target.checked;
    else if (id === 's_active') sim.active = e.target.checked;
    else if (id === 's_caps' || id === 's_num' || id === 's_scroll') {
      const bit = { s_num: 1, s_caps: 2, s_scroll: 4 }[id];
      sim.indicators = e.target.checked ? sim.indicators | bit : sim.indicators & ~bit;
    } else if (id.startsWith('s_b_')) {
      const h = id.slice(4);
      sim.battery[h] = parseInt(e.target.value, 10);
      $('s_bo_' + h).textContent = sim.battery[h] + '%';
    } else if (id.startsWith('s_u_')) {
      sim.usb = { ...(sim.usb || {}), [id.slice(4)]: e.target.checked };
    } else if (id.startsWith('s_l_')) {
      const h = id.slice(4);
      sim.link[h] = e.target.checked;
      if (!sim.link[h] && h === 'right') sim.battery.right = 0xff;
      if (sim.link[h] && sim.battery[h] === 0xff) sim.battery[h] = 50;
      renderSim();
    }
    draw();
    save();
  });
  $('sim').addEventListener('click', (e) => {
    if (e.target.id === 's_tap') return tapKey();
    const b = e.target.closest('.seg button');
    if (!b) return;
    const seg = b.parentElement.id;
    if (seg === 's_out') sim.outBle = b.dataset.v === 'ble';
    if (seg === 's_prof') sim.profile = parseInt(b.dataset.v, 10);
    renderSim();
    draw();
    save();
  });

  // ---------- globals, presets ----------
  $('orient').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.dataset.v === layout.orientation) return;
    commit();
    layout.orientation = b.dataset.v;
    selected = -1;
    refresh({ keepSim: true });
  });
  $('rotate').addEventListener('change', (e) => { commit(); layout.rotate180 = e.target.checked; refresh({ keepProps: true, keepSim: true }); });
  $('invert').addEventListener('change', (e) => { commit(); layout.invert = e.target.checked; refresh({ keepProps: true, keepSim: true }); });
  $('boxes').addEventListener('change', (e) => { view.boxes = e.target.checked; draw(); save(); });
  $('grid').addEventListener('change', (e) => { view.grid = e.target.checked; draw(); save(); });
  let namesPending = true;
  $('layerNames').addEventListener('focus', () => { namesPending = true; });
  $('layerNames').addEventListener('input', (e) => {
    if (namesPending) { commit(); namesPending = false; }
    const list = e.target.value.split('\n').map((s) => ascii(s.trim())).filter(Boolean);
    if (layout.writeLayerNames) layout.layerNames = list;
    else keymapNames = list;
    refresh({ keepNames: true, keepProps: true });
  });
  $('writeNames').addEventListener('change', (e) => {
    commit();
    layout.writeLayerNames = e.target.checked;
    const list = $('layerNames').value.split('\n').map((s) => ascii(s.trim())).filter(Boolean);
    if (layout.writeLayerNames) layout.layerNames = list;
    else { keymapNames = list.length ? list : keymapNames; layout.layerNames = []; }
    refresh({ keepProps: true });
  });
  const presetSel = $('preset');
  for (const k of Object.keys(PRESETS)) {
    const o = document.createElement('option');
    o.value = k;
    o.textContent = k;
    presetSel.appendChild(o);
  }
  presetSel.addEventListener('change', () => {
    const p = PRESETS[presetSel.value];
    presetSel.value = '';
    if (!p) return;
    commit();
    layout = clone(p);
    selected = -1;
    refresh();
  });

  // ---------- undo / keys ----------
  function restore(json) {
    layout = normalize(JSON.parse(json));
    selected = Math.min(selected, layout.widgets.length - 1);
    refresh({ keepSim: true });
  }
  function doUndo() {
    if (!undo.length) return;
    redo.push(JSON.stringify(layout));
    restore(undo.pop());
  }
  function doRedo() {
    if (!redo.length) return;
    undo.push(JSON.stringify(layout));
    restore(redo.pop());
  }
  $('undoBtn').onclick = doUndo;
  $('redoBtn').onclick = doRedo;

  document.addEventListener('keydown', (e) => {
    const typing = e.target.matches('input:not([type=checkbox]):not([type=range]),textarea,select');
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
    if (mod && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); doRedo(); return; }
    const onCanvas = e.target === document.body || e.target === cv || e.target.classList.contains('row');
    if (typing || !onCanvas || document.querySelector('dialog[open]')) return;
    const s = layout.widgets[selected];
    if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); dupSel(); return; }
    // Typing letters on the focused screen drives key-press animations.
    if (e.target === cv && !mod && e.key.length === 1) { tapKey(); return; }
    if (!s) return;
    const step = e.shiftKey ? 4 : 1;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.key]) {
      e.preventDefault();
      commit();
      s.x = Math.max(0, Math.min(W - 1, s.x + moves[e.key][0]));
      s.y = Math.max(0, Math.min(H - 1, s.y + moves[e.key][1]));
      refresh({ keepProps: true, keepSim: true });
      updateGeomInputs();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      delSel();
    } else if (e.key === 'Escape') {
      selected = -1;
      paint = false;
      refresh({ keepSim: true });
    }
  });

  // ---------- code, import ----------
  const codeStatus = (msg, err) => { $('codeStatus').textContent = msg; $('codeStatus').className = 'status' + (err ? ' err' : ''); };
  $('copyBtn').onclick = async () => {
    try {
      await navigator.clipboard.writeText(D.writeLayout(layout));
      codeStatus('Copied. Paste it over your layout file (e.g. config/nvl_layout.dtsi).');
    } catch (e) {
      codeStatus('Copy was blocked here. Select the code above and copy it by hand.', true);
    }
  };
  $('dlBtn').onclick = () => {
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([D.writeLayout(layout)], { type: 'text/plain' }));
      a.download = 'nvl_layout.dtsi';
      document.body.appendChild(a);
      a.click();
      a.remove();
      codeStatus('If nothing downloaded, this page is not allowed to save files: use Copy.');
    } catch (e) {
      codeStatus('Downloads are blocked here: use Copy.', true);
    }
  };

  const importDlg = $('importDlg');
  $('importBtn').onclick = () => { $('importStatus').textContent = ''; importDlg.showModal(); };
  $('importCancel').onclick = () => importDlg.close();
  $('importFile').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    if (f) $('importText').value = await f.text();
  });
  $('importOk').onclick = () => {
    const src = $('importText').value;
    try {
      if (/zmk,nvl-layout/.test(src)) {
        const l = normalize(D.readLayout(src));
        commit();
        layout = l;
        selected = -1;
      }
      const km = D.readKeymapLayerNames(src);
      if (km.length) keymapNames = km;
      if (!/zmk,nvl-layout/.test(src) && !km.length) throw new Error('Found neither a zmk,nvl-layout node nor a keymap.');
      importDlg.close();
      refresh();
    } catch (err) {
      $('importStatus').textContent = err.message;
      $('importStatus').className = 'status err';
    }
  };

  // ---------- GitHub ----------
  const ghDlg = $('ghDlg');
  const ghFields = { owner: 'ghOwner', repo: 'ghRepo', branch: 'ghBranch', path: 'ghPath', keymap: 'ghKeymap', token: 'ghToken' };
  const ghStatus = (msg, err) => { $('ghStatus').textContent = msg; $('ghStatus').className = 'status' + (err ? ' err' : ''); };
  $('ghBtn').onclick = () => {
    for (const [k, id] of Object.entries(ghFields)) $(id).value = gh[k] || '';
    $('ghRemember').checked = gh.remember;
    $('ghMsg').value = $('ghMsg').value || 'Update nice!view layout';
    ghStatus(gh.sha ? 'Loaded; ready to commit.' : 'Load first, so the commit knows which version it replaces.');
    ghDlg.showModal();
  };
  $('ghClose').onclick = () => ghDlg.close();
  function readGh() {
    for (const [k, id] of Object.entries(ghFields)) gh[k] = $(id).value.trim();
    gh.remember = $('ghRemember').checked;
    save();
  }
  const api = (path) => `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
  const headers = () => {
    const h = { Accept: 'application/vnd.github+json' };
    if (gh.token) h.Authorization = 'Bearer ' + gh.token;
    return h;
  };
  const b64decode = (b) => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
  const b64encode = (t) => {
    const bytes = new TextEncoder().encode(t);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  async function ghGet(path) {
    const r = await fetch(api(path) + '?ref=' + encodeURIComponent(gh.branch), { headers: headers() });
    if (!r.ok) throw new Error(`${path}: GitHub said ${r.status} ${r.statusText}`);
    const j = await r.json();
    return { text: b64decode(j.content), sha: j.sha };
  }
  async function ghList(dir) {
    const r = await fetch(api(dir) + '?ref=' + encodeURIComponent(gh.branch), { headers: headers() });
    if (!r.ok) return [];
    const j = await r.json();
    return Array.isArray(j) ? j : [];
  }
  async function findKeymap() {
    const k = (await ghList('config')).find((f) => f.name.endsWith('.keymap'));
    if (!k) throw new Error('no .keymap in config/; fill in the keymap path');
    return k.path;
  }
  async function loadRepoWidgets() {
    const files = (await ghList('config/nvl_widgets')).filter((f) => f.name.endsWith('.js'));
    for (const f of files) runWidgetCode((await ghGet(f.path)).text, f.name);
    return files.length;
  }
  const netHint = 'Could not reach GitHub from this page. Open the editor from GitHub Pages or docs/index.html in a browser, or use Import and Copy.';
  $('ghLoad').onclick = async () => {
    readGh();
    ghStatus('Loading…');
    try {
      const notes = [];
      try {
        if (!gh.keymap) gh.keymap = await findKeymap();
        const km = await ghGet(gh.keymap);
        keymapNames = D.readKeymapLayerNames(km.text);
        notes.push(`${keymapNames.length} layers from the keymap`);
      } catch (e) {
        notes.push('keymap not loaded (' + e.message + ')');
      }
      let lf;
      try {
        lf = await ghGet(gh.path);
      } catch (e) {
        if (!/ 404/.test(e.message)) throw e;
        gh.sha = null;
        refresh();
        ghStatus(`No layout at ${gh.path} on ${gh.branch} yet; ${notes.join(', ')}. Commit will create it from what you see.`);
        return;
      }
      commit();
      layout = normalize(D.readLayout(lf.text));
      gh.sha = lf.sha;
      selected = -1;
      refresh();
      if ($('ghWidgets').checked) notes.push((await loadRepoWidgets()) + ' widget previews from config/nvl_widgets');
      refresh();
      ghStatus('Loaded layout; ' + notes.join(', ') + '.');
    } catch (e) {
      ghStatus(e instanceof TypeError ? netHint : e.message, true);
    }
  };
  $('ghCommit').onclick = async () => {
    readGh();
    if (!gh.token) return ghStatus('Add a token to commit.', true);
    ghStatus('Committing…');
    try {
      if (!gh.sha) {
        try { gh.sha = (await ghGet(gh.path)).sha; } catch (e) { gh.sha = null; }
      }
      const body = { message: $('ghMsg').value || 'Update nice!view layout', content: b64encode(D.writeLayout(layout)), branch: gh.branch };
      if (gh.sha) body.sha = gh.sha;
      const r = await fetch(api(gh.path), { method: 'PUT', headers: { ...headers(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`GitHub said ${r.status}: ${j.message || r.statusText}`);
      gh.sha = j.content && j.content.sha;
      ghStatus('Committed ' + ((j.commit && j.commit.sha) || '').slice(0, 7) + '. GitHub Actions will build new firmware.');
    } catch (e) {
      ghStatus(e instanceof TypeError ? netHint : e.message, true);
    }
  };

  // ---------- boot ----------
  load();
  window.addEventListener('resize', fit);
  fit();
  refresh();
  loadCustomWidgets();
}
