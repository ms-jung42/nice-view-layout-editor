/*
 * nice!view (160x68 Sharp memory LCD) status screen: renders the layout,
 * rotates it into the panel (portrait and/or 180 degrees), hands it to LVGL.
 *
 * One 8-bit (L8) LVGL 9 canvas, the format ZMK's own nice!view widget uses;
 * each pixel is 0x00 or 0xFF. Needs ZMK main (Zephyr 4.1, LVGL 9).
 *
 * SPDX-License-Identifier: MIT
 */

#include <string.h>

#include <zephyr/kernel.h>
#include <lvgl.h>

#include <zmk/display.h>
#include <zmk/display/status_screen.h>

#include "nvl_render.h"
#include "nvl_state.h"

#if IS_ENABLED(CONFIG_NICE_VIEW_WIDGET_STATUS)
#error "CONFIG_NVL_SCREEN replaces the stock widget: set CONFIG_NICE_VIEW_WIDGET_STATUS=n"
#endif

#if LVGL_VERSION_MAJOR < 9
#error "nice-view-layout needs LVGL 9 (ZMK main). For ZMK v0.3 use module commit 17356ab."
#endif

static uint8_t cbuf[LV_CANVAS_BUF_SIZE(NVL_PANEL_W, NVL_PANEL_H, 8, LV_DRAW_BUF_STRIDE_ALIGN)];

static lv_obj_t *canvas;
static uint8_t logical[NVL_LOGICAL_BYTES];
static uint8_t panel[NVL_PANEL_BYTES];
static uint8_t shown[NVL_PANEL_BYTES];
static bool shown_valid;

static void to_panel(int lw, int lh, int lstride) {
    bool portrait = nvl_layout_portrait();
    bool flip = nvl_layout_rotate_180();

    memset(panel, 0, sizeof(panel));
    for (int y = 0; y < lh; y++) {
        for (int x = 0; x < lw; x++) {
            if (!(logical[y * lstride + (x >> 3)] & (0x80 >> (x & 7)))) {
                continue;
            }
            /* The panel's own orientation is landscape with the pins on the left.
             * Portrait turns the logical image 90 degrees counter-clockwise into
             * it, so the pins end up at the top. */
            int px = portrait ? y : x;
            int py = portrait ? NVL_PANEL_H - 1 - x : y;
            if (flip) {
                px = NVL_PANEL_W - 1 - px;
                py = NVL_PANEL_H - 1 - py;
            }
            panel[py * NVL_PANEL_STRIDE + (px >> 3)] |= 0x80 >> (px & 7);
        }
    }
}

static void push_to_canvas(void) {
    lv_draw_buf_t *db = lv_canvas_get_draw_buf(canvas);
    uint8_t ink = nvl_layout_invert() ? 0xFF : 0x00;
    uint8_t bg = ink ^ 0xFF;
    for (int y = 0; y < NVL_PANEL_H; y++) {
        uint8_t *row = db->data + y * db->header.stride;
        for (int x = 0; x < NVL_PANEL_W; x++) {
            row[x] = (panel[y * NVL_PANEL_STRIDE + (x >> 3)] & (0x80 >> (x & 7))) ? ink : bg;
        }
    }
    lv_obj_invalidate(canvas);
}

static void redraw_work_cb(struct k_work *work);
static K_WORK_DELAYABLE_DEFINE(redraw_work, redraw_work_cb);

static void redraw(void) {
    struct nvl_state st;
    int lw, lh, lstride;

    nvl_state_get(&st);
    int32_t next = nvl_render(logical, &st, &lw, &lh, &lstride);
    to_panel(lw, lh, lstride);

    if (!shown_valid || memcmp(shown, panel, sizeof(panel)) != 0) {
        memcpy(shown, panel, sizeof(panel));
        shown_valid = true;
        push_to_canvas();
    }

    /* Animations ask for their next frame; static layouts never tick. */
    if (next >= 0) {
        k_work_reschedule_for_queue(zmk_display_work_q(), &redraw_work, K_MSEC(next));
    }
}

static void redraw_work_cb(struct k_work *work) {
    if (canvas) {
        redraw();
    }
}

/* Overrides the weak no-op in nvl_state.c. LVGL is only touched from the
 * display work queue. */
void nvl_screen_request_redraw(void) {
    if (canvas && zmk_display_is_initialized()) {
        k_work_reschedule_for_queue(zmk_display_work_q(), &redraw_work, K_NO_WAIT);
    }
}

lv_obj_t *zmk_display_status_screen(void) {
    lv_obj_t *screen = lv_obj_create(NULL);

    canvas = lv_canvas_create(screen);
    lv_obj_align(canvas, LV_ALIGN_TOP_LEFT, 0, 0);
    lv_canvas_set_buffer(canvas, cbuf, NVL_PANEL_W, NVL_PANEL_H, LV_COLOR_FORMAT_L8);

    shown_valid = false;
    redraw(); /* we are already on the display work queue here */

    return screen;
}
