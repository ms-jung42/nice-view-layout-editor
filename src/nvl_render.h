/*
 * SPDX-License-Identifier: MIT
 */

#pragma once

#include <stdbool.h>
#include <stdint.h>

#include "nvl_state.h"

/* The panel as wired: 160x68, 1 bpp, MSB-first rows of 20 bytes. */
#define NVL_PANEL_W 160
#define NVL_PANEL_H 68
#define NVL_PANEL_STRIDE (NVL_PANEL_W / 8)
#define NVL_PANEL_BYTES (NVL_PANEL_STRIDE * NVL_PANEL_H)

/* Big enough for the logical buffer in either orientation (portrait: 9 x 160). */
#define NVL_LOGICAL_BYTES (((NVL_PANEL_H + 7) / 8) * NVL_PANEL_W)

/* Renders the devicetree layout into a logical 1 bpp buffer (1 = ink, global
 * invert NOT applied). Sets *w, *h and *stride to the logical geometry.
 * Returns ms until an animation needs the next redraw, or -1. */
int32_t nvl_render(uint8_t *fb, const struct nvl_state *st, int *w, int *h, int *stride);

bool nvl_layout_portrait(void);
bool nvl_layout_rotate_180(void);
bool nvl_layout_invert(void);
