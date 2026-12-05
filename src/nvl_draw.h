/*
 * Drawing API for nice!view (NVL) widgets: built-in widgets use it, and so do
 * custom widgets (see CUSTOM_WIDGETS.md). It is the C twin of the `g` object
 * in docs/render.js; each function here has a same-named method there.
 *
 * SPDX-License-Identifier: MIT
 */

#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include <zephyr/sys/util.h>

#include "nvl_assets.h"
#include "nvl_state.h"

/* Enum orders mirror dts/bindings/zmk,nvl-layout.yaml and docs/render.js. */
enum nvl_align { NVL_ALIGN_LEFT, NVL_ALIGN_CENTER, NVL_ALIGN_RIGHT };
enum nvl_side { NVL_SIDE_LEFT, NVL_SIDE_RIGHT };

/* Drawing target: a logical framebuffer plus the clip (the widget's box). */
struct nvl_ctx {
    uint8_t *fb;
    int w, h, stride; /* logical size of the whole screen */
    int x0, y0, x1, y1;
};

/* A widget's properties from devicetree (JS: the widget object `a`). */
struct nvl_args {
    int16_t x, y, w, h;
    uint8_t font, scale, align, style, half, which;
    bool frame, inverse;
    const char *text;     /* "" when unset */
    const char *custom;   /* custom widget name, NULL for built-ins */
    const int32_t *params; /* `params = <...>` cells */
    uint8_t param_count;
};

/* All coordinates are logical screen pixels; everything is clipped to the box. */
void nvl_fill_rect(const struct nvl_ctx *g, int x, int y, int w, int h);
void nvl_stroke_rect(const struct nvl_ctx *g, int x, int y, int w, int h);
void nvl_line(const struct nvl_ctx *g, int x0, int y0, int x1, int y1);
/* rows: MSB-first bytes, `stride` bytes per row; each set bit becomes an s x s block. */
void nvl_blit(const struct nvl_ctx *g, const uint8_t *rows, int stride, int bw, int bh, int x,
              int y, int s);
/* Like nvl_blit, but flips pixels instead of setting them, so a mark stays
 * visible over both ink and background. */
void nvl_blit_xor(const struct nvl_ctx *g, const uint8_t *rows, int stride, int bw, int bh, int x,
                  int y, int s);
void nvl_invert(const struct nvl_ctx *g);

int nvl_font_height(int font, int s);
int nvl_text_width(int font, const char *str, int s);
void nvl_draw_text(const struct nvl_ctx *g, int font, const char *str, int x, int y, int s);

int nvl_icon_width(int icon, int s);
int nvl_icon_height(int icon, int s);
void nvl_draw_icon(const struct nvl_ctx *g, int icon, int x, int y, int s);

int nvl_align_x(const struct nvl_args *a, int content_w);
int nvl_center_y(const struct nvl_args *a, int content_h);
/* Text in the widget's font/scale, aligned in the box and centred vertically. */
void nvl_text_box(const struct nvl_ctx *g, const struct nvl_args *a, const char *str);

int32_t nvl_param(const struct nvl_args *a, int i, int32_t def);

/* Ask for another redraw in ms (for widgets that change with st->now_ms).
 * Static layouts never redraw on a timer, so time-based custom widgets must call this. */
void nvl_redraw_in(int32_t ms);

int nvl_layer_count(void);
/* Name for a layer index, or its number written into buf. */
const char *nvl_layer_name(uint8_t idx, char *buf, size_t len);

/* Integer division that truncates like JS Math.trunc (it is plain C `/`). */
static inline int nvl_idiv(int a, int b) { return a / b; }

/*
 * Defines a custom widget. Use the same name as `custom = "<name>"` in the
 * layout and as NVL_RENDER.registerCustom('<name>', ...) in docs/widgets/.
 *
 *   NVL_CUSTOM_WIDGET(my_widget) {
 *       nvl_stroke_rect(g, a->x, a->y, a->w, a->h);
 *   }
 */
#define NVL_CUSTOM_FN(name) _CONCAT(nvl_custom_, name)
#define NVL_CUSTOM_WIDGET(name)                                                                    \
    void NVL_CUSTOM_FN(name)(const struct nvl_ctx *g, const struct nvl_args *a,                    \
                             const struct nvl_state *st)

typedef void (*nvl_custom_fn)(const struct nvl_ctx *g, const struct nvl_args *a,
                              const struct nvl_state *st);
