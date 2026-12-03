/*
 * Custom widget example: both halves' batteries as two stacked bars.
 * Twin of docs/widgets/bat_pair.js. See CUSTOM_WIDGETS.md.
 *
 * Layout usage:
 *   batteries {
 *       widget = "custom";
 *       custom = "bat_pair";
 *       x = <0>; y = <50>; w = <60>; h = <16>;
 *       params = <2>;   // gap between the bars, px
 *   };
 *
 * SPDX-License-Identifier: MIT
 */

#include <nvl_draw.h>

NVL_CUSTOM_WIDGET(bat_pair) {
    int gap = nvl_param(a, 0, 2);
    int row_h = nvl_idiv(a->h - gap, 2);

    for (int i = 0; i < 2; i++) {
        int y0 = a->y + i * (row_h + gap);
        uint8_t pct = i ? st->battery_right : st->battery_left;

        nvl_draw_text(g, NVL_FONT_SMALL, i ? "R" : "L", a->x,
                      y0 + nvl_idiv(row_h - nvl_font_height(NVL_FONT_SMALL, 1), 2), 1);

        int bx = a->x + 5;
        int bw = a->w - 5;
        nvl_stroke_rect(g, bx, y0, bw, row_h);
        if (pct != 0xFF) {
            nvl_fill_rect(g, bx + 2, y0 + 2, nvl_idiv((bw - 4) * MIN(pct, 100), 100), row_h - 4);
        }
    }
}
