/*
 * nice!view (NVL) renderer. Line-by-line port of docs/render.js: keep the two
 * in step so the web editor preview stays pixel-exact.
 *
 * SPDX-License-Identifier: MIT
 */

#include <stdio.h>
#include <string.h>

#include <zephyr/devicetree.h>
#include <zephyr/sys/util.h>

#include "nvl_draw.h"
#include "nvl_render.h"

#define NVL_LAYOUT_NODE DT_INST(0, zmk_nvl_layout)

#if !DT_NODE_EXISTS(NVL_LAYOUT_NODE)
#error "CONFIG_NVL_SCREEN needs a zmk,nvl-layout devicetree node (see README.md)"
#endif

#define NVL_PORTRAIT (DT_ENUM_IDX(NVL_LAYOUT_NODE, orientation) == 1)
#define NVL_LW (NVL_PORTRAIT ? NVL_PANEL_H : NVL_PANEL_W)
#define NVL_LH (NVL_PORTRAIT ? NVL_PANEL_W : NVL_PANEL_H)
#define NVL_LSTRIDE ((NVL_LW + 7) / 8)

/* Enum orders mirror dts/bindings/zmk,nvl-layout.yaml and docs/render.js. */
enum nvl_widget_type {
    W_TEXT,
    W_LAYER,
    W_LAYERS,
    W_OUTPUT,
    W_LINK,
    W_BATTERY,
    W_INDICATOR,
    W_RECT,
    W_BITMAP,
    W_CUSTOM,
    W_ANIM,
    W_MODS
};
enum nvl_style { S_DEFAULT, S_NAME, S_NUMBER, S_ICON, S_PERCENT, S_BAR, S_FILL, S_ACTIVE };
enum nvl_which { WHICH_CAPS, WHICH_NUM, WHICH_SCROLL };
enum nvl_trigger { T_LOOP, T_KEYS, T_TYPING };

struct nvl_widget {
    uint8_t type;
    struct nvl_args a;
    const uint8_t *bitmap; /* bitmap: one frame; anim: frames back to back */
    uint16_t bitmap_len;
    nvl_custom_fn custom;
    uint8_t trigger;
    uint16_t frame_ms, idle_ms;
};

/* Per-widget static data: bitmap bytes, params, custom widget prototypes. */
#define NVL_BMP_NAME(node) _CONCAT(nvl_bmp_, DT_DEP_ORD(node))
#define NVL_PARAMS_NAME(node) _CONCAT(nvl_params_, DT_DEP_ORD(node))
#define NVL_WIDGET_DATA(node)                                                                      \
    COND_CODE_1(DT_NODE_HAS_PROP(node, bitmap),                                                    \
                (static const uint8_t NVL_BMP_NAME(node)[] = DT_PROP(node, bitmap);), ())          \
    COND_CODE_1(DT_NODE_HAS_PROP(node, params),                                                    \
                (static const int32_t NVL_PARAMS_NAME(node)[] = DT_PROP(node, params);), ())       \
    COND_CODE_1(DT_NODE_HAS_PROP(node, custom),                                                    \
                (NVL_CUSTOM_WIDGET(DT_STRING_TOKEN(node, custom));), ())
DT_FOREACH_CHILD(NVL_LAYOUT_NODE, NVL_WIDGET_DATA)

#define NVL_WIDGET_ENTRY(node)                                                                     \
    {                                                                                              \
        .type = DT_ENUM_IDX(node, widget),                                                         \
        .a =                                                                                       \
            {                                                                                      \
                .x = DT_PROP(node, x),                                                             \
                .y = DT_PROP(node, y),                                                             \
                .w = DT_PROP(node, w),                                                             \
                .h = DT_PROP(node, h),                                                             \
                .font = DT_ENUM_IDX(node, font),                                                   \
                .scale = DT_PROP(node, scale),                                                     \
                .align = DT_ENUM_IDX(node, align),                                                 \
                .style = DT_ENUM_IDX(node, style),                                                 \
                .half = DT_ENUM_IDX(node, half),                                                   \
                .which = DT_ENUM_IDX(node, which),                                                 \
                .frame = DT_PROP(node, frame),                                                     \
                .inverse = DT_PROP(node, inverse),                                                 \
                .text = DT_PROP_OR(node, text, ""),                                                \
                .custom = DT_PROP_OR(node, custom, NULL),                                          \
                .params = COND_CODE_1(DT_NODE_HAS_PROP(node, params), (NVL_PARAMS_NAME(node)),     \
                                      (NULL)),                                                     \
                .param_count = DT_PROP_LEN_OR(node, params, 0),                                    \
            },                                                                                     \
        .bitmap = COND_CODE_1(DT_NODE_HAS_PROP(node, bitmap), (NVL_BMP_NAME(node)), (NULL)),       \
        .bitmap_len = DT_PROP_LEN_OR(node, bitmap, 0),                                             \
        .custom = COND_CODE_1(DT_NODE_HAS_PROP(node, custom),                                      \
                              (NVL_CUSTOM_FN(DT_STRING_TOKEN(node, custom))), (NULL)),             \
        .trigger = DT_ENUM_IDX(node, trigger),                                                     \
        .frame_ms = DT_PROP(node, frame_ms),                                                       \
        .idle_ms = DT_PROP(node, idle_ms),                                                         \
    },

static const struct nvl_widget widgets[] = {DT_FOREACH_CHILD(NVL_LAYOUT_NODE, NVL_WIDGET_ENTRY)};

/* Layer names: layout override first, else the keymap's display-name/label/node name. */
#if DT_NODE_HAS_PROP(NVL_LAYOUT_NODE, layer_names)
static const char *const layer_names[] = DT_PROP(NVL_LAYOUT_NODE, layer_names);
#define NVL_LAYER_COUNT ARRAY_SIZE(layer_names)
#elif DT_HAS_COMPAT_STATUS_OKAY(zmk_keymap)
#define NVL_LAYER_NAME(node)                                                                       \
    DT_PROP_OR(node, display_name, DT_PROP_OR(node, label, DT_NODE_FULL_NAME(node))),
/* Disabled layers are not keymap layers (ZMK skips them unless Studio reorders). */
static const char *const layer_names[] = {
    DT_FOREACH_CHILD_STATUS_OKAY(DT_INST(0, zmk_keymap), NVL_LAYER_NAME)};
#define NVL_LAYER_COUNT ARRAY_SIZE(layer_names)
#else
static const char *const layer_names[] = {""};
#define NVL_LAYER_COUNT 0
#endif

bool nvl_layout_portrait(void) { return NVL_PORTRAIT; }
bool nvl_layout_rotate_180(void) { return DT_PROP(NVL_LAYOUT_NODE, rotate_180); }
bool nvl_layout_invert(void) { return DT_PROP(NVL_LAYOUT_NODE, invert); }

/* ---- drawing API (JS: the `g` object) -------------------------------- */

void nvl_fill_rect(const struct nvl_ctx *g, int x, int y, int w, int h) {
    int xa = MAX(x, g->x0), ya = MAX(y, g->y0);
    int xb = MIN(x + w, g->x1), yb = MIN(y + h, g->y1);
    for (int yy = ya; yy < yb; yy++) {
        for (int xx = xa; xx < xb; xx++) {
            g->fb[yy * g->stride + (xx >> 3)] |= 0x80 >> (xx & 7);
        }
    }
}

void nvl_stroke_rect(const struct nvl_ctx *g, int x, int y, int w, int h) {
    if (w <= 0 || h <= 0) {
        return;
    }
    nvl_fill_rect(g, x, y, w, 1);
    nvl_fill_rect(g, x, y + h - 1, w, 1);
    nvl_fill_rect(g, x, y, 1, h);
    nvl_fill_rect(g, x + w - 1, y, 1, h);
}

void nvl_line(const struct nvl_ctx *g, int x0, int y0, int x1, int y1) {
    int dx = x1 > x0 ? x1 - x0 : x0 - x1;
    int sx = x0 < x1 ? 1 : -1;
    int dy = -(y1 > y0 ? y1 - y0 : y0 - y1);
    int sy = y0 < y1 ? 1 : -1;
    int err = dx + dy;
    for (;;) {
        nvl_fill_rect(g, x0, y0, 1, 1);
        if (x0 == x1 && y0 == y1) {
            break;
        }
        int e2 = 2 * err;
        if (e2 >= dy) {
            err += dy;
            x0 += sx;
        }
        if (e2 <= dx) {
            err += dx;
            y0 += sy;
        }
    }
}

void nvl_blit(const struct nvl_ctx *g, const uint8_t *rows, int stride, int bw, int bh, int x,
              int y, int s) {
    for (int by = 0; by < bh; by++) {
        for (int bx = 0; bx < bw; bx++) {
            if (rows[by * stride + (bx >> 3)] & (0x80 >> (bx & 7))) {
                nvl_fill_rect(g, x + bx * s, y + by * s, s, s);
            }
        }
    }
}

void nvl_blit_xor(const struct nvl_ctx *g, const uint8_t *rows, int stride, int bw, int bh, int x,
                  int y, int s) {
    for (int by = 0; by < bh; by++) {
        for (int bx = 0; bx < bw; bx++) {
            if (!(rows[by * stride + (bx >> 3)] & (0x80 >> (bx & 7)))) {
                continue;
            }
            int xa = MAX(x + bx * s, g->x0), ya = MAX(y + by * s, g->y0);
            int xb = MIN(x + bx * s + s, g->x1), yb = MIN(y + by * s + s, g->y1);
            for (int yy = ya; yy < yb; yy++) {
                for (int xx = xa; xx < xb; xx++) {
                    g->fb[yy * g->stride + (xx >> 3)] ^= 0x80 >> (xx & 7);
                }
            }
        }
    }
}

void nvl_invert(const struct nvl_ctx *g) {
    for (int yy = g->y0; yy < g->y1; yy++) {
        for (int xx = g->x0; xx < g->x1; xx++) {
            g->fb[yy * g->stride + (xx >> 3)] ^= 0x80 >> (xx & 7);
        }
    }
}

static const struct nvl_font *font_of(int font) {
    return &nvl_fonts[font >= 0 && font < NVL_FONT_COUNT ? font : 0];
}

static int glyph_index(char ch) {
    unsigned char code = (unsigned char)ch;
    return code >= 0x20 && code <= 0x7e ? code - 0x20 : 0x3f - 0x20;
}

int nvl_font_height(int font, int s) { return font_of(font)->gh * s; }

int nvl_text_width(int font, const char *str, int s) {
    const struct nvl_font *f = font_of(font);
    int n = strlen(str);
    return n ? (n * f->adv - (f->adv - f->gw)) * s : 0;
}

void nvl_draw_text(const struct nvl_ctx *g, int font, const char *str, int x, int y, int s) {
    const struct nvl_font *f = font_of(font);
    for (; *str; str++) {
        nvl_blit(g, f->glyphs + glyph_index(*str) * f->gh, 1, f->gw, f->gh, x, y, s);
        x += f->adv * s;
    }
}

static const struct nvl_icon *icon_of(int icon) {
    return &nvl_icons[icon >= 0 && icon < NVL_ICON_COUNT ? icon : 0];
}

int nvl_icon_width(int icon, int s) { return icon_of(icon)->w * s; }
int nvl_icon_height(int icon, int s) { return icon_of(icon)->h * s; }

void nvl_draw_icon(const struct nvl_ctx *g, int icon, int x, int y, int s) {
    const struct nvl_icon *ic = icon_of(icon);
    nvl_blit(g, ic->rows, 1, ic->w, ic->h, x, y, s);
}

int nvl_align_x(const struct nvl_args *a, int content_w) {
    switch (a->align) {
    case NVL_ALIGN_CENTER:
        return a->x + nvl_idiv(a->w - content_w, 2);
    case NVL_ALIGN_RIGHT:
        return a->x + a->w - content_w;
    default:
        return a->x;
    }
}

int nvl_center_y(const struct nvl_args *a, int content_h) {
    return a->y + nvl_idiv(a->h - content_h, 2);
}

void nvl_text_box(const struct nvl_ctx *g, const struct nvl_args *a, const char *str) {
    int s = a->scale;
    nvl_draw_text(g, a->font, str, nvl_align_x(a, nvl_text_width(a->font, str, s)),
                  nvl_center_y(a, nvl_font_height(a->font, s)), s);
}

int32_t nvl_param(const struct nvl_args *a, int i, int32_t def) {
    return a->params && i < a->param_count ? a->params[i] : def;
}

int nvl_layer_count(void) { return NVL_LAYER_COUNT; }

const char *nvl_layer_name(uint8_t idx, char *buf, size_t len) {
    if (idx < NVL_LAYER_COUNT && layer_names[idx] && layer_names[idx][0]) {
        return layer_names[idx];
    }
    snprintf(buf, len, "%u", (unsigned int)idx);
    return buf;
}

/* ---- built-in widgets ------------------------------------------------ */

/* An item is an icon (icon >= 0) or a text run. */
struct item {
    int icon;
    const char *text;
};

static void item_run(const struct nvl_ctx *g, const struct nvl_args *a, const struct item *items,
                     int n) {
    int s = a->scale;
    int gap = 2 * s;
    int total = 0;
    for (int i = 0; i < n; i++) {
        total += items[i].icon >= 0 ? nvl_icon_width(items[i].icon, s)
                                    : nvl_text_width(a->font, items[i].text, s);
        if (i) {
            total += gap;
        }
    }
    int x = nvl_align_x(a, total);
    for (int i = 0; i < n; i++) {
        if (items[i].icon >= 0) {
            nvl_draw_icon(g, items[i].icon, x, nvl_center_y(a, nvl_icon_height(items[i].icon, s)),
                          s);
            x += nvl_icon_width(items[i].icon, s) + gap;
        } else {
            nvl_draw_text(g, a->font, items[i].text, x,
                          nvl_center_y(a, nvl_font_height(a->font, s)), s);
            x += nvl_text_width(a->font, items[i].text, s) + gap;
        }
    }
}

/* Plugged in: a bolt while charging, a check once it reads 100%. */
static int usb_mark(uint8_t pct) { return pct != 0xFF && pct >= 100 ? NVL_ICON_CHECK : NVL_ICON_BOLT; }

static void battery_icon(const struct nvl_ctx *g, const struct nvl_args *a, uint8_t pct,
                         bool with_tip, bool usb) {
    int x = a->x, y = a->y, w = a->w, h = a->h;
    int tip_w = with_tip ? MAX(2, nvl_idiv(h, 4)) : 0;
    int tip_h = MAX(2, nvl_idiv(h, 2));
    int body_w = w - tip_w;
    nvl_stroke_rect(g, x, y, body_w, h);
    if (with_tip) {
        nvl_fill_rect(g, x + body_w, y + nvl_idiv(h - tip_h, 2), tip_w, tip_h);
    }
    int ix = x + 2, iy = y + 2, iw = body_w - 4, ih = h - 4;
    if (iw <= 0 || ih <= 0) {
        return;
    }
    if (pct != 0xFF) {
        nvl_fill_rect(g, ix, iy, nvl_idiv(iw * MIN(pct, 100), 100), ih);
    } else if (!usb) {
        nvl_line(g, ix, iy, ix + iw - 1, iy + ih - 1);
        nvl_line(g, ix, iy + ih - 1, ix + iw - 1, iy);
    }
    if (usb) {
        const struct nvl_icon *ic = &nvl_icons[usb_mark(pct)];
        int s = MAX(1, MIN(nvl_idiv(ih, ic->h), nvl_idiv(iw, ic->w)));
        nvl_blit_xor(g, ic->rows, 1, ic->w, ic->h, ix + nvl_idiv(iw - ic->w * s, 2),
                     iy + nvl_idiv(ih - ic->h * s, 2), s);
    }
}

/* Milliseconds until some animation needs a redraw; -1 = none. */
static int32_t next_redraw;

static void want_redraw_in(int32_t ms) {
    if (ms > 0 && (next_redraw < 0 || ms < next_redraw)) {
        next_redraw = ms;
    }
}

void nvl_redraw_in(int32_t ms) { want_redraw_in(ms); }

/* Which frame an animation shows now (JS: animFrame in docs/render.js).
 * Frame 0 is the idle frame for the keys and typing triggers. */
static int anim_frame(const struct nvl_widget *wd, const struct nvl_state *st, int n) {
    int32_t fm = MAX(1, wd->frame_ms);
    uint32_t since = st->now_ms - st->last_key_ms;
    bool typing = st->keys > 0 && since <= wd->idle_ms;
    if (typing) {
        want_redraw_in((int32_t)(wd->idle_ms - since) + 1); /* back to the idle frame */
    }
    switch (wd->trigger) {
    case T_KEYS:
        return typing && n > 1 ? 1 + (int)(st->keys % (uint32_t)(n - 1)) : 0;
    case T_TYPING:
        if (!typing || n < 2) {
            return 0;
        }
        want_redraw_in(fm - (int32_t)(st->now_ms % fm));
        return 1 + (int)((st->now_ms / fm) % (uint32_t)(n - 1));
    default:
        if (!st->active || n < 2) {
            return 0;
        }
        want_redraw_in(fm - (int32_t)(st->now_ms % fm));
        return (int)((st->now_ms / fm) % (uint32_t)n);
    }
}

static void draw_widget(uint8_t *fb, const struct nvl_widget *wd, const struct nvl_state *st) {
    const struct nvl_args *a = &wd->a;
    const struct nvl_ctx gc = {
        .fb = fb,
        .w = NVL_LW,
        .h = NVL_LH,
        .stride = NVL_LSTRIDE,
        .x0 = MAX(0, a->x),
        .y0 = MAX(0, a->y),
        .x1 = MIN(NVL_LW, a->x + a->w),
        .y1 = MIN(NVL_LH, a->y + a->h),
    };
    const struct nvl_ctx *g = &gc;
    if (g->x0 >= g->x1 || g->y0 >= g->y1) {
        return;
    }
    char buf[8];

    switch (wd->type) {
    case W_TEXT:
        nvl_text_box(g, a, a->text);
        break;

    case W_LAYER: {
        const char *str;
        if (!st->fresh) {
            str = "--";
        } else if (a->style == S_NUMBER) {
            snprintf(buf, sizeof(buf), "%u", (unsigned int)st->layer);
            str = buf;
        } else {
            str = nvl_layer_name(st->layer, buf, sizeof(buf));
        }
        nvl_text_box(g, a, str);
        break;
    }

    case W_LAYERS: {
        int n = nvl_layer_count();
        int size = a->h;
        int total = n ? n * size + (n - 1) * 2 : 0;
        int x = nvl_align_x(a, total);
        for (int i = 0; i < n; i++) {
            nvl_stroke_rect(g, x, a->y, size, size);
            if (st->fresh && i == st->layer) {
                nvl_fill_rect(g, x, a->y, size, size);
            }
            x += size + 2;
        }
        break;
    }

    case W_OUTPUT: {
        struct item items[3];
        int n;
        if (!st->fresh) {
            items[0] = (struct item){.icon = -1, .text = "--"};
            n = 1;
        } else if (a->style == S_NAME) {
            if (st->out_ble) {
                snprintf(buf, sizeof(buf), "BT%u", (unsigned int)st->profile + 1);
            } else {
                strcpy(buf, "USB");
            }
            items[0] = (struct item){.icon = -1, .text = buf};
            n = 1;
        } else if (!st->out_ble) {
            items[0] = (struct item){.icon = NVL_ICON_USB};
            items[1] = (struct item){.icon = st->usb_ready ? NVL_ICON_CHECK : NVL_ICON_CROSS};
            n = 2;
        } else {
            snprintf(buf, sizeof(buf), "%u", (unsigned int)st->profile + 1);
            items[0] = (struct item){.icon = NVL_ICON_BT};
            items[1] = (struct item){.icon = -1, .text = buf};
            items[2] = (struct item){.icon = st->ble_connected ? NVL_ICON_CHECK
                                             : st->ble_open    ? NVL_ICON_OPEN
                                                               : NVL_ICON_CROSS};
            n = 3;
        }
        item_run(g, a, items, n);
        break;
    }

    case W_LINK: {
        bool ok = a->half == NVL_SIDE_RIGHT ? st->link_right : st->link_left;
        struct item items[2] = {{.icon = NVL_ICON_ANTENNA},
                                {.icon = ok ? NVL_ICON_CHECK : NVL_ICON_CROSS}};
        item_run(g, a, items, 2);
        break;
    }

    case W_BATTERY: {
        uint8_t pct = a->half == NVL_SIDE_RIGHT ? st->battery_right : st->battery_left;
        bool usb = a->half == NVL_SIDE_RIGHT ? st->usb_right : st->usb_left;
        if (a->style == S_PERCENT) {
            if (pct == 0xFF) {
                strcpy(buf, "--");
            } else {
                snprintf(buf, sizeof(buf), "%u%%", (unsigned int)MIN(pct, 100));
            }
            if (usb) {
                struct item items[2] = {{.icon = -1, .text = buf}, {.icon = usb_mark(pct)}};
                item_run(g, a, items, 2);
            } else {
                nvl_text_box(g, a, buf);
            }
        } else {
            battery_icon(g, a, pct, a->style != S_BAR, usb);
        }
        break;
    }

    case W_INDICATOR: {
        static const uint8_t bit[] = {[WHICH_CAPS] = 1, [WHICH_NUM] = 0, [WHICH_SCROLL] = 2};
        static const char *const def_text[] = {
            [WHICH_CAPS] = "CAPS", [WHICH_NUM] = "NUM", [WHICH_SCROLL] = "SCRL"};
        uint8_t which = a->which <= WHICH_SCROLL ? a->which : WHICH_CAPS;
        if (!st->fresh || !(st->indicators & BIT(bit[which]))) {
            return; /* nothing at all, not even frame/inverse */
        }
        nvl_text_box(g, a, a->text[0] ? a->text : def_text[which]);
        break;
    }

    case W_RECT:
        if (a->style == S_FILL) {
            nvl_fill_rect(g, a->x, a->y, a->w, a->h);
        } else {
            nvl_stroke_rect(g, a->x, a->y, a->w, a->h);
        }
        break;

    case W_BITMAP: {
        int stride = (a->w + 7) >> 3;
        if (wd->bitmap && wd->bitmap_len >= stride * a->h) {
            nvl_blit(g, wd->bitmap, stride, a->w, a->h, a->x, a->y, 1);
        }
        break;
    }

    case W_CUSTOM:
        if (wd->custom) {
            wd->custom(g, a, st);
        }
        break;

    case W_MODS: {
        /* C S A W tiles: held = inverted, sticky-armed = outlined, inactive = plain. */
        static const char def_text[] = "CSAW"; /* Ctrl, Shift, Alt, Win (GUI) */
        const struct nvl_font *f = font_of(a->font);
        int s = a->scale;
        int pad = s;
        int tile_w = f->gw * s + 2 * pad;
        int tile_h = f->gh * s + 2 * pad;
        int gap = 2 * s;
        uint8_t mods = st->fresh ? st->mods : 0;
        bool armed = st->mods_armed;
        int n = 0;
        for (int i = 0; i < 4; i++) {
            if (a->style != S_ACTIVE || (mods & BIT(i))) {
                n++;
            }
        }
        int total = n ? n * tile_w + (n - 1) * gap : 0;
        int x = nvl_align_x(a, total);
        int y = nvl_center_y(a, tile_h);
        size_t tlen = strlen(a->text);
        for (int i = 0; i < 4; i++) {
            bool on = mods & BIT(i);
            if (a->style == S_ACTIVE && !on) {
                continue;
            }
            char ch = (size_t)i < tlen ? a->text[i] : def_text[i];
            const uint8_t *rows = f->glyphs + glyph_index(ch) * f->gh;
            if (on && !armed) {
                nvl_fill_rect(g, x, y, tile_w, tile_h);
                nvl_blit_xor(g, rows, 1, f->gw, f->gh, x + pad, y + pad, s);
            } else {
                if (on) {
                    nvl_stroke_rect(g, x, y, tile_w, tile_h);
                }
                nvl_blit(g, rows, 1, f->gw, f->gh, x + pad, y + pad, s);
            }
            x += tile_w + gap;
        }
        break;
    }

    case W_ANIM: {
        int stride = (a->w + 7) >> 3;
        int frame_bytes = stride * a->h;
        int n = frame_bytes > 0 && wd->bitmap ? wd->bitmap_len / frame_bytes : 0;
        if (n > 0) {
            nvl_blit(g, wd->bitmap + anim_frame(wd, st, n) * frame_bytes, stride, a->w, a->h,
                     a->x, a->y, 1);
        }
        break;
    }
    }

    if (a->frame) {
        nvl_stroke_rect(g, a->x, a->y, a->w, a->h);
    }
    if (a->inverse) {
        nvl_invert(g);
    }
}

int32_t nvl_render(uint8_t *fb, const struct nvl_state *st, int *w, int *h, int *stride) {
    next_redraw = -1;
    memset(fb, 0, NVL_LSTRIDE * NVL_LH);
    for (size_t i = 0; i < ARRAY_SIZE(widgets); i++) {
        draw_widget(fb, &widgets[i], st);
    }
    *w = NVL_LW;
    *h = NVL_LH;
    *stride = NVL_LSTRIDE;
    return next_redraw;
}
