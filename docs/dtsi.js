/*
 * Minimal devicetree reader/writer for the nice!view layout editor.
 * Reads enough DTS to find the zmk,nvl-layout node and the keymap's layer
 * names; writes the layout node in a stable, hand-editable format.
 */
(function (root) {
  // ---------- reading ----------

  function stripComments(src) {
    let out = '';
    let i = 0;
    while (i < src.length) {
      const c = src[i];
      const n = src[i + 1];
      if (c === '"') {
        const j = endOfString(src, i);
        out += src.slice(i, j);
        i = j;
      } else if (c === '/' && n === '*') {
        const j = src.indexOf('*/', i + 2);
        i = j < 0 ? src.length : j + 2;
        out += ' ';
      } else if (c === '/' && n === '/') {
        const j = src.indexOf('\n', i);
        i = j < 0 ? src.length : j;
      } else {
        out += c;
        i++;
      }
    }
    // preprocessor lines (#include, #define, ...)
    return out.replace(/^[ \t]*#.*$/gm, '');
  }

  function endOfString(s, i) {
    let j = i + 1;
    while (j < s.length && s[j] !== '"') j += s[j] === '\\' ? 2 : 1;
    return j + 1;
  }

  function unescapeStr(s) {
    return s.replace(/\\(.)/g, (_, ch) => (ch === 'n' ? '\n' : ch === 't' ? '\t' : ch));
  }

  /** Parses DTS into {name, props: {name: value[]}, children: []}. Lenient. */
  function parse(src) {
    const s = stripComments(src);
    let i = 0;
    const ws = () => {
      while (i < s.length && /\s/.test(s[i])) i++;
    };
    const rootNode = { name: '', props: {}, children: [] };

    function readName() {
      ws();
      const start = i;
      while (i < s.length && !/[\s{};=:,<>\[\]"]/.test(s[i])) i++;
      return s.slice(start, i);
    }

    function readValue() {
      ws();
      const c = s[i];
      if (c === '"') {
        const j = endOfString(s, i);
        const v = { type: 'string', value: unescapeStr(s.slice(i + 1, j - 1)) };
        i = j;
        return v;
      }
      if (c === '<') {
        let depth = 0;
        const start = i + 1;
        for (; i < s.length; i++) {
          if (s[i] === '(') depth++;
          else if (s[i] === ')') depth--;
          else if (s[i] === '>' && depth <= 0) break;
        }
        const raw = s.slice(start, i).trim();
        i++;
        const cells = raw.length ? raw.split(/\s+/) : [];
        const num = (t) => {
          const u = t.replace(/^\((.*)\)$/, '$1'); // <(-2)>
          return /^-?(0x[0-9a-f]+|\d+)$/i.test(u) ? Number(u) : t;
        };
        return { type: 'cells', value: cells.map(num) };
      }
      if (c === '[') {
        const j = s.indexOf(']', i);
        const hex = s.slice(i + 1, j).replace(/\s+/g, '');
        i = j + 1;
        const bytes = [];
        for (let k = 0; k + 1 < hex.length; k += 2) bytes.push(parseInt(hex.slice(k, k + 2), 16));
        return { type: 'bytes', value: bytes };
      }
      // bare reference (&label) or other token
      const start = i;
      while (i < s.length && !/[,;]/.test(s[i])) i++;
      return { type: 'raw', value: s.slice(start, i).trim() };
    }

    function readBody(node) {
      for (;;) {
        ws();
        if (i >= s.length) return;
        if (s[i] === '}') {
          i++;
          ws();
          if (s[i] === ';') i++;
          return;
        }
        if (s[i] === ';') {
          i++;
          continue;
        }
        let name = readName();
        ws();
        // labels: `label: name {`
        while (s[i] === ':') {
          i++;
          name = readName();
          ws();
        }
        if (!name) {
          i++; // skip junk
          continue;
        }
        if (s[i] === '{') {
          i++;
          const child = { name, props: {}, children: [] };
          node.children.push(child);
          readBody(child);
        } else if (s[i] === '=') {
          i++;
          const vals = [readValue()];
          ws();
          while (s[i] === ',') {
            i++;
            vals.push(readValue());
            ws();
          }
          if (s[i] === ';') i++;
          node.props[name] = vals;
        } else {
          if (s[i] === ';') i++;
          node.props[name] = [];
        }
      }
    }

    readBody(rootNode);
    return rootNode;
  }

  function findByCompatible(node, compat) {
    const c = node.props.compatible;
    if (c && c.some((v) => v.type === 'string' && v.value === compat)) return node;
    for (const ch of node.children) {
      const f = findByCompatible(ch, compat);
      if (f) return f;
    }
    return null;
  }

  const str = (node, p) => {
    const v = node.props[p];
    return v && v[0] && v[0].type === 'string' ? v[0].value : undefined;
  };
  const int = (node, p) => {
    const v = node.props[p];
    return v && v[0] && v[0].type === 'cells' && typeof v[0].value[0] === 'number' ? v[0].value[0] : undefined;
  };
  const has = (node, p) => Object.prototype.hasOwnProperty.call(node.props, p);

  /** Returns a layout object, or throws if there is no zmk,nvl-layout node. */
  function readLayout(src) {
    const node = findByCompatible(parse(src), 'zmk,nvl-layout');
    if (!node) throw new Error('No node with compatible = "zmk,nvl-layout" found.');
    const names = (node.props['layer-names'] || []).filter((v) => v.type === 'string').map((v) => v.value);
    const cells = (n, prop) => {
      const v = n.props[prop];
      return v && v[0] && v[0].type === 'cells' ? v[0].value.filter((x) => typeof x === 'number') : [];
    };
    return {
      orientation: str(node, 'orientation') || 'landscape',
      rotate180: has(node, 'rotate-180'),
      invert: has(node, 'invert'),
      layerNames: names,
      writeLayerNames: names.length > 0,
      widgets: node.children.map((ch) => ({
        name: ch.name,
        widget: str(ch, 'widget') || 'text',
        x: int(ch, 'x') ?? 0,
        y: int(ch, 'y') ?? 0,
        w: int(ch, 'w') ?? 8,
        h: int(ch, 'h') ?? 8,
        font: str(ch, 'font') || 'normal',
        scale: int(ch, 'scale') ?? 1,
        align: str(ch, 'align') || 'left',
        style: str(ch, 'style') || 'default',
        half: str(ch, 'half') || 'left',
        which: str(ch, 'which') || 'caps',
        text: str(ch, 'text') ?? '',
        frame: has(ch, 'frame'),
        inverse: has(ch, 'inverse'),
        bitmap: ch.props.bitmap && ch.props.bitmap[0] && ch.props.bitmap[0].type === 'bytes' ? ch.props.bitmap[0].value : [],
        custom: str(ch, 'custom') || '',
        params: cells(ch, 'params'),
        trigger: str(ch, 'trigger') || 'loop',
        frameMs: int(ch, 'frame-ms') ?? 200,
        idleMs: int(ch, 'idle-ms') ?? 1000,
      })),
    };
  }

  /** Layer names the firmware would fall back to: display-name, label, node name. */
  function readKeymapLayerNames(src) {
    const node = findByCompatible(parse(src), 'zmk,keymap');
    if (!node) return [];
    return node.children
      .filter((ch) => str(ch, 'status') !== 'disabled')
      .map((ch) => str(ch, 'display-name') || str(ch, 'label') || ch.name);
  }

  // ---------- writing ----------

  // Which properties each widget type uses (beyond widget/x/y/w/h).
  const RELEVANT = {
    text: ['font', 'scale', 'align', 'text', 'frame', 'inverse'],
    layer: ['style', 'font', 'scale', 'align', 'frame', 'inverse'],
    layers: ['align', 'frame', 'inverse'],
    output: ['style', 'font', 'scale', 'align', 'frame', 'inverse'],
    link: ['half', 'scale', 'align', 'frame', 'inverse'],
    battery: ['half', 'style', 'font', 'scale', 'align', 'frame', 'inverse'],
    indicator: ['which', 'text', 'font', 'scale', 'align', 'frame', 'inverse'],
    rect: ['style', 'inverse'],
    bitmap: ['bitmap', 'frame', 'inverse'],
    custom: ['custom', 'params', 'half', 'text', 'font', 'scale', 'align', 'frame', 'inverse'],
    anim: ['trigger', 'frameMs', 'idleMs', 'bitmap', 'frame', 'inverse'],
    mods: ['style', 'text', 'font', 'scale', 'align', 'frame', 'inverse'],
  };
  const DEFAULTS = { font: 'normal', scale: 1, align: 'left', style: 'default', half: 'left', which: 'caps', text: '', trigger: 'loop', frameMs: 200, idleMs: 1000 };
  const DT_NAME = { frameMs: 'frame-ms', idleMs: 'idle-ms' };

  /** Number of whole frames in an anim (or 1 for a bitmap). */
  function frameCount(w) {
    const fb = ((w.w + 7) >> 3) * w.h;
    return fb > 0 ? Math.max(1, Math.floor((w.bitmap || []).length / fb)) : 1;
  }

  const q = (v) => '"' + String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';

  function nodeName(raw, used) {
    let n = String(raw || 'widget').toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/^_+|_+$/g, '') || 'widget';
    if (/^[0-9]/.test(n)) n = 'w_' + n;
    let out = n;
    for (let k = 2; used.has(out); k++) out = n + '_' + k;
    used.add(out);
    return out;
  }

  function writeLayout(layout) {
    const L = [];
    L.push('/*');
    L.push(' * nice!view landscape layout (160x68).');
    L.push(' * Generated by the nice!view layout editor (docs/index.html); hand edits are fine.');
    L.push(' */');
    L.push('');
    L.push('/ {');
    L.push('    nvl_layout {');
    L.push('        compatible = "zmk,nvl-layout";');
    if (layout.orientation === 'portrait') L.push('        orientation = "portrait";');
    if (layout.rotate180) L.push('        rotate-180;');
    if (layout.invert) L.push('        invert;');
    if (layout.writeLayerNames && layout.layerNames.length) L.push('        layer-names = ' + layout.layerNames.map(q).join(', ') + ';');
    const used = new Set(['compatible']);
    for (const w of layout.widgets) {
      L.push('');
      L.push('        ' + nodeName(w.name, used) + ' {');
      L.push('            widget = ' + q(w.widget) + ';');
      for (const k of ['x', 'y', 'w', 'h']) L.push(`            ${k} = <${w[k] | 0}>;`);
      for (const k of RELEVANT[w.widget] || []) {
        if (k === 'frame' || k === 'inverse') {
          if (w[k]) L.push(`            ${k};`);
        } else if (k === 'bitmap') {
          const fbytes = ((w.w + 7) >> 3) * w.h;
          const frames = w.widget === 'anim' ? frameCount(w) : 1;
          L.push('            bitmap = [');
          for (let f = 0; f < frames; f++) {
            if (frames > 1) L.push(`                /* frame ${f} */`);
            const bytes = Array.from({ length: fbytes }, (_, i) => w.bitmap[f * fbytes + i] || 0);
            for (let r = 0; r < bytes.length; r += 16) {
              L.push('                ' + bytes.slice(r, r + 16).map((b) => b.toString(16).padStart(2, '0')).join(' '));
            }
          }
          L.push('            ];');
        } else if (k === 'params') {
          if (w.params && w.params.length) L.push(`            params = <${w.params.map((v) => (v < 0 ? `(${v | 0})` : v | 0)).join(' ')}>;`);
        } else if (k === 'frameMs' || k === 'idleMs') {
          if (w[k] !== DEFAULTS[k]) L.push(`            ${DT_NAME[k]} = <${w[k] | 0}>;`);
        } else if (k === 'scale') {
          if (w.scale !== DEFAULTS.scale) L.push(`            scale = <${w.scale | 0}>;`);
        } else if (w[k] !== undefined && w[k] !== DEFAULTS[k]) {
          L.push(`            ${k} = ${q(w[k])};`);
        }
      }
      L.push('        };');
    }
    L.push('    };');
    L.push('};');
    L.push('');
    return L.join('\n');
  }

  const NVL_DTSI = { parse, readLayout, readKeymapLayerNames, writeLayout, RELEVANT, frameCount };
  if (typeof module !== 'undefined' && module.exports) module.exports = NVL_DTSI;
  else root.NVL_DTSI = NVL_DTSI;
})(typeof window !== 'undefined' ? window : globalThis);
