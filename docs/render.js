/*
 * nice!view (NVL) renderer, JavaScript reference implementation.
 *
 * src/nvl_render.c is a line-by-line port of this file. Keep the two in step:
 * the editor preview is only pixel-exact while they draw the same way.
 *
 * Coordinates are logical (as you look at the display): 160x68 in landscape,
 * 68x160 in portrait. The firmware rotates into the panel afterwards.
 *
 * Every widget, built-in or custom, draws through the same `g` object
 * (see CUSTOM_WIDGETS.md). Its C twin is the nvl_* API in src/nvl_draw.h.
 */
(function (root) {
  const PANEL_W = 160;
  const PANEL_H = 68;

  // Enum orders mirror dts/bindings/zmk,nvl-layout.yaml.
  const WIDGETS = ['text', 'layer', 'layers', 'output', 'link', 'battery', 'indicator', 'rect', 'bitmap', 'custom', 'anim', 'mods'];
  const TRIGGERS = ['loop', 'keys', 'typing'];
  const ORIENTATIONS = ['landscape', 'portrait'];
  const FONTS = ['normal', 'small'];
  const ALIGNS = ['left', 'center', 'right'];
  const STYLES = ['default', 'name', 'number', 'icon', 'percent', 'bar', 'fill', 'active'];
  const MODS_DEFAULT_TEXT = 'CSAW'; // Ctrl, Shift, Alt, Win (GUI)
  const HALVES = ['left', 'right'];
  const WHICH = ['caps', 'num', 'scroll'];
  const WHICH_BIT = { num: 0, caps: 1, scroll: 2 }; // HID LED bit order
  const WHICH_DEFAULT_TEXT = { caps: 'CAPS', num: 'NUM', scroll: 'SCRL' };

  const CUSTOM = {}; // name -> { draw(g, a, st), help, size, uses, params }

  function registerCustom(name, def) {
    CUSTOM[name] = def;
  }

  function dims(layout) {
    return layout.orientation === 'portrait' ? { W: PANEL_H, H: PANEL_W } : { W: PANEL_W, H: PANEL_H };
  }

  // C integer division truncates toward zero; match it.
  const idiv = (a, b) => Math.trunc(a / b);

  /** The drawing context handed to every widget. All drawing is clipped to the widget box. */
  function makeGfx(fb, W, H, A, names, a) {
    const clip = {
      x0: Math.max(0, a.x),
      y0: Math.max(0, a.y),
      x1: Math.min(W, a.x + a.w),
      y1: Math.min(H, a.y + a.h),
    };
    const fontOf = (f) => A.fonts[typeof f === 'number' ? f : FONTS.indexOf(f)] || A.fonts[0];
    const iconOf = (i) => A.icons[typeof i === 'number' ? A.iconOrder[i] : i];
    const glyphIndex = (code) => (code >= 0x20 && code <= 0x7e ? code - 0x20 : 0x3f - 0x20);

    const g = {
      W,
      H,
      empty: clip.x0 >= clip.x1 || clip.y0 >= clip.y1,

      fillRect(x, y, w, h) {
        const xa = Math.max(x, clip.x0);
        const ya = Math.max(y, clip.y0);
        const xb = Math.min(x + w, clip.x1);
        const yb = Math.min(y + h, clip.y1);
        for (let yy = ya; yy < yb; yy++) for (let xx = xa; xx < xb; xx++) fb[yy * W + xx] = 1;
      },

      strokeRect(x, y, w, h) {
        if (w <= 0 || h <= 0) return;
        g.fillRect(x, y, w, 1);
        g.fillRect(x, y + h - 1, w, 1);
        g.fillRect(x, y, 1, h);
        g.fillRect(x + w - 1, y, 1, h);
      },

      // Bresenham, inclusive of both end points.
      line(x0, y0, x1, y1) {
        const dx = Math.abs(x1 - x0);
        const sx = x0 < x1 ? 1 : -1;
        const dy = -Math.abs(y1 - y0);
        const sy = y0 < y1 ? 1 : -1;
        let err = dx + dy;
        for (;;) {
          g.fillRect(x0, y0, 1, 1);
          if (x0 === x1 && y0 === y1) break;
          const e2 = 2 * err;
          if (e2 >= dy) {
            err += dy;
            x0 += sx;
          }
          if (e2 <= dx) {
            err += dx;
            y0 += sy;
          }
        }
      },

      // rows: MSB-first bytes, `stride` bytes per row; each set bit becomes an s x s block.
      blit(rows, stride, bw, bh, x, y, s = 1) {
        for (let by = 0; by < bh; by++) {
          for (let bx = 0; bx < bw; bx++) {
            const byte = rows[by * stride + (bx >> 3)] || 0;
            if (byte & (0x80 >> (bx & 7))) g.fillRect(x + bx * s, y + by * s, s, s);
          }
        }
      },

      // Like blit, but flips pixels instead of setting them, so a mark stays
      // visible over both ink and background (C: nvl_blit_xor).
      blitXor(rows, stride, bw, bh, x, y, s = 1) {
        for (let by = 0; by < bh; by++) {
          for (let bx = 0; bx < bw; bx++) {
            const byte = rows[by * stride + (bx >> 3)] || 0;
            if (!(byte & (0x80 >> (bx & 7)))) continue;
            const xa = Math.max(x + bx * s, clip.x0);
            const ya = Math.max(y + by * s, clip.y0);
            const xb = Math.min(x + bx * s + s, clip.x1);
            const yb = Math.min(y + by * s + s, clip.y1);
            for (let yy = ya; yy < yb; yy++) for (let xx = xa; xx < xb; xx++) fb[yy * W + xx] ^= 1;
          }
        }
      },

      invert() {
        for (let yy = clip.y0; yy < clip.y1; yy++) for (let xx = clip.x0; xx < clip.x1; xx++) fb[yy * W + xx] ^= 1;
      },

      fontHeight(font, s = 1) {
        return fontOf(font).gh * s;
      },

      textWidth(font, str, s = 1) {
        const f = fontOf(font);
        const n = str.length;
        return n ? (n * f.adv - (f.adv - f.gw)) * s : 0;
      },

      drawText(font, str, x, y, s = 1) {
        const f = fontOf(font);
        for (let i = 0; i < str.length; i++) {
          g.blit(f.glyphs[glyphIndex(str.charCodeAt(i))], 1, f.gw, f.gh, x, y, s);
          x += f.adv * s;
        }
      },

      _icon: (icon) => iconOf(icon),
      _glyph: (font, ch) => fontOf(font).glyphs[glyphIndex(ch.charCodeAt(0))],

      iconWidth(icon, s = 1) {
        return iconOf(icon).w * s;
      },

      iconHeight(icon, s = 1) {
        return iconOf(icon).h * s;
      },

      drawIcon(icon, x, y, s = 1) {
        const ic = iconOf(icon);
        g.blit(ic.rows, 1, ic.w, ic.h, x, y, s);
      },

      alignX(a, contentW) {
        if (a.align === 'center') return a.x + idiv(a.w - contentW, 2);
        if (a.align === 'right') return a.x + a.w - contentW;
        return a.x;
      },

      centerY(a, contentH) {
        return a.y + idiv(a.h - contentH, 2);
      },

      // Text in the widget's font/scale, aligned in the box and centred vertically.
      textBox(a, str) {
        const s = a.scale;
        g.drawText(a.font, str, g.alignX(a, g.textWidth(a.font, str, s)), g.centerY(a, g.fontHeight(a.font, s)), s);
      },

      // The editor redraws continuously; the firmware only on request (C: nvl_redraw_in).
      redrawIn() {},

      param(a, i, def) {
        return a.params && i < a.params.length ? a.params[i] : def;
      },

      layerCount() {
        return names.length;
      },

      layerName(idx) {
        return idx < names.length && names[idx] ? names[idx] : String(idx);
      },

      idiv,
    };
    return g;
  }

  // A row of icons and text runs, 2*scale px apart, aligned as one block.
  function itemRun(g, a, items) {
    const s = a.scale;
    const gap = 2 * s;
    let total = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      total += it.icon ? g.iconWidth(it.icon, s) : g.textWidth(a.font, it.text, s);
      if (i) total += gap;
    }
    let x = g.alignX(a, total);
    for (const it of items) {
      if (it.icon) {
        g.drawIcon(it.icon, x, g.centerY(a, g.iconHeight(it.icon, s)), s);
        x += g.iconWidth(it.icon, s) + gap;
      } else {
        g.drawText(a.font, it.text, x, g.centerY(a, g.fontHeight(a.font, s)), s);
        x += g.textWidth(a.font, it.text, s) + gap;
      }
    }
  }

  const A_ICON = (g, name) => g._icon(name);

  // Plugged in: a bolt while charging, a check once it reads 100%.
  const usbMark = (pct) => (pct !== 0xff && pct >= 100 ? 'check' : 'bolt');

  function batteryIcon(g, a, pct, withTip, usb) {
    const { x, y, w, h } = a;
    const tipW = withTip ? Math.max(2, idiv(h, 4)) : 0;
    const tipH = Math.max(2, idiv(h, 2));
    const bodyW = w - tipW;
    g.strokeRect(x, y, bodyW, h);
    if (withTip) g.fillRect(x + bodyW, y + idiv(h - tipH, 2), tipW, tipH);
    const ix = x + 2;
    const iy = y + 2;
    const iw = bodyW - 4;
    const ih = h - 4;
    if (iw <= 0 || ih <= 0) return;
    if (pct !== 0xff) g.fillRect(ix, iy, idiv(iw * Math.min(pct, 100), 100), ih);
    else if (!usb) {
      g.line(ix, iy, ix + iw - 1, iy + ih - 1);
      g.line(ix, iy + ih - 1, ix + iw - 1, iy);
    }
    if (usb) {
      const m = usbMark(pct);
      const s = Math.max(1, Math.min(idiv(ih, g.iconHeight(m)), idiv(iw, g.iconWidth(m))));
      const ic = A_ICON(g, m);
      g.blitXor(ic.rows, 1, ic.w, ic.h, ix + idiv(iw - ic.w * s, 2), iy + idiv(ih - ic.h * s, 2), s);
    }
  }

  // Editor-only: what a custom widget looks like when its preview code is not loaded.
  function missingCustom(g, a) {
    g.strokeRect(a.x, a.y, a.w, a.h);
    g.line(a.x, a.y, a.x + 3, a.y + 3);
    g.line(a.x + a.w - 1, a.y, a.x + a.w - 4, a.y + 3);
    g.line(a.x, a.y + a.h - 1, a.x + 3, a.y + a.h - 4);
    g.line(a.x + a.w - 1, a.y + a.h - 1, a.x + a.w - 4, a.y + a.h - 4);
    const label = '?' + (a.custom || 'custom').toUpperCase();
    g.drawText('small', label, a.x + idiv(a.w - g.textWidth('small', label), 2), a.y + idiv(a.h - 5, 2));
  }

  /* Which frame an animation shows now (C: anim_frame in src/nvl_render.c).
   * Frame 0 is the idle frame for the keys and typing triggers.
   * st.now / st.lastKey are ms; st.keys counts presses; st.active = not idle. */
  function animFrame(a, st, n) {
    const fm = Math.max(1, a.frameMs ?? 200);
    const idle = a.idleMs ?? 1000;
    const typing = st.keys > 0 && st.now - st.lastKey <= idle;
    switch (a.trigger) {
      case 'keys':
        return typing && n > 1 ? 1 + (st.keys % (n - 1)) : 0;
      case 'typing':
        return typing && n > 1 ? 1 + (Math.floor(st.now / fm) % (n - 1)) : 0;
      default:
        return st.active && n > 1 ? Math.floor(st.now / fm) % n : 0;
    }
  }

  function drawWidget(fb, W, H, A, a, st, names) {
    const g = makeGfx(fb, W, H, A, names, a);
    if (g.empty) return;

    switch (a.widget) {
      case 'text':
        g.textBox(a, a.text || '');
        break;

      case 'layer':
        g.textBox(a, !st.fresh ? '--' : a.style === 'number' ? String(st.layer) : g.layerName(st.layer));
        break;

      case 'layers': {
        const n = g.layerCount();
        const size = a.h;
        const total = n ? n * size + (n - 1) * 2 : 0;
        let x = g.alignX(a, total);
        for (let i = 0; i < n; i++) {
          g.strokeRect(x, a.y, size, size);
          if (st.fresh && i === st.layer) g.fillRect(x, a.y, size, size);
          x += size + 2;
        }
        break;
      }

      case 'output': {
        let items;
        if (!st.fresh) items = [{ text: '--' }];
        else if (a.style === 'name') items = [{ text: st.outBle ? 'BT' + (st.profile + 1) : 'USB' }];
        else if (!st.outBle) items = [{ icon: 'usb' }, { icon: st.usbReady ? 'check' : 'cross' }];
        else
          items = [
            { icon: 'bt' },
            { text: String(st.profile + 1) },
            { icon: st.bleConnected ? 'check' : st.bleOpen ? 'open' : 'cross' },
          ];
        itemRun(g, a, items);
        break;
      }

      case 'link': {
        const ok = a.half === 'right' ? st.link.right : st.link.left;
        itemRun(g, a, [{ icon: 'antenna' }, { icon: ok ? 'check' : 'cross' }]);
        break;
      }

      case 'battery': {
        const pct = a.half === 'right' ? st.battery.right : st.battery.left;
        const usb = !!(st.usb && (a.half === 'right' ? st.usb.right : st.usb.left));
        if (a.style === 'percent') {
          const str = pct === 0xff ? '--' : Math.min(pct, 100) + '%';
          if (usb) itemRun(g, a, [{ text: str }, { icon: usbMark(pct) }]);
          else g.textBox(a, str);
        } else batteryIcon(g, a, pct, a.style !== 'bar', usb);
        break;
      }

      case 'indicator': {
        const which = a.which || 'caps';
        if (!st.fresh || !(st.indicators & (1 << WHICH_BIT[which]))) return; // nothing at all, not even frame/inverse
        g.textBox(a, a.text || WHICH_DEFAULT_TEXT[which]);
        break;
      }

      case 'rect':
        if (a.style === 'fill') g.fillRect(a.x, a.y, a.w, a.h);
        else g.strokeRect(a.x, a.y, a.w, a.h);
        break;

      case 'bitmap':
        if (a.bitmap && a.bitmap.length) g.blit(a.bitmap, (a.w + 7) >> 3, a.w, a.h, a.x, a.y, 1);
        break;

      case 'anim': {
        const stride = (a.w + 7) >> 3;
        const fbytes = stride * a.h;
        const n = fbytes > 0 && a.bitmap ? Math.floor(a.bitmap.length / fbytes) : 0;
        if (n > 0) {
          const f = animFrame(a, st, n);
          g.blit(a.bitmap.slice(f * fbytes, (f + 1) * fbytes), stride, a.w, a.h, a.x, a.y, 1);
        }
        break;
      }

      case 'mods': {
        // C S A W tiles: held = inverted, sticky-armed = outlined, inactive = plain.
        const f = A.fonts[FONTS.indexOf(a.font)] || A.fonts[0];
        const s = a.scale;
        const pad = s;
        const tileW = f.gw * s + 2 * pad;
        const tileH = f.gh * s + 2 * pad;
        const gap = 2 * s;
        const mods = st.fresh ? st.mods || 0 : 0;
        const armed = !!st.modsArmed;
        const shown = [0, 1, 2, 3].filter((i) => a.style !== 'active' || mods & (1 << i));
        const total = shown.length ? shown.length * tileW + (shown.length - 1) * gap : 0;
        let x = g.alignX(a, total);
        const y = g.centerY(a, tileH);
        for (const i of shown) {
          const ch = a.text && i < a.text.length ? a.text[i] : MODS_DEFAULT_TEXT[i];
          const rows = g._glyph(a.font, ch);
          const on = mods & (1 << i);
          if (on && !armed) {
            g.fillRect(x, y, tileW, tileH);
            g.blitXor(rows, 1, f.gw, f.gh, x + pad, y + pad, s);
          } else {
            if (on) g.strokeRect(x, y, tileW, tileH);
            g.blit(rows, 1, f.gw, f.gh, x + pad, y + pad, s);
          }
          x += tileW + gap;
        }
        break;
      }

      case 'custom': {
        const def = CUSTOM[a.custom];
        if (def) def.draw(g, a, st);
        else missingCustom(g, a);
        break;
      }
    }

    if (a.frame) g.strokeRect(a.x, a.y, a.w, a.h);
    if (a.inverse) g.invert();
  }

  /** Returns { fb: Uint8Array(W*H) of 0/1 (1 = ink, global invert applied), W, H }. */
  function render(layout, st, names, A) {
    A = A || root.NVL_ASSETS;
    const { W, H } = dims(layout);
    const fb = new Uint8Array(W * H);
    for (const a of layout.widgets) drawWidget(fb, W, H, A, a, st, names);
    if (layout.invert) for (let i = 0; i < fb.length; i++) fb[i] ^= 1;
    return { fb, W, H };
  }

  const NVL_RENDER = {
    PANEL_W, PANEL_H, WIDGETS, TRIGGERS, ORIENTATIONS, FONTS, ALIGNS, STYLES, HALVES, WHICH, WHICH_DEFAULT_TEXT, MODS_DEFAULT_TEXT,
    CUSTOM, registerCustom, dims, render, animFrame,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = NVL_RENDER;
  root.NVL_RENDER = NVL_RENDER;
})(typeof window !== 'undefined' ? window : globalThis);
