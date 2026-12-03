/*
 * Custom widget example: both halves' batteries as two stacked bars.
 * Twin of widgets/bat_pair.c. See CUSTOM_WIDGETS.md.
 */
NVL_RENDER.registerCustom('bat_pair', {
  help: "Both halves' batteries as two stacked bars, labelled L and R.",
  size: [60, 16],
  uses: ['frame', 'inverse'],
  params: [{ name: 'gap', default: 2, min: 0, max: 8, help: 'Pixels between the two bars' }],

  draw(g, a, st) {
    const gap = g.param(a, 0, 2);
    const rowH = g.idiv(a.h - gap, 2);

    for (let i = 0; i < 2; i++) {
      const y0 = a.y + i * (rowH + gap);
      const pct = i ? st.battery.right : st.battery.left;

      g.drawText('small', i ? 'R' : 'L', a.x, y0 + g.idiv(rowH - g.fontHeight('small', 1), 2), 1);

      const bx = a.x + 5;
      const bw = a.w - 5;
      g.strokeRect(bx, y0, bw, rowH);
      if (pct !== 0xff) {
        g.fillRect(bx + 2, y0 + 2, g.idiv((bw - 4) * Math.min(pct, 100), 100), rowH - 4);
      }
    }
  },
});
