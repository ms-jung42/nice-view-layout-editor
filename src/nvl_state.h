/*
 * Display-facing status, as seen from the half that carries the screen.
 * Field meanings match the `st` object in docs/render.js.
 *
 * SPDX-License-Identifier: MIT
 */

#pragma once

#include <stdbool.h>
#include <stdint.h>

struct nvl_state {
    bool fresh; /* dongle status received recently */
    uint8_t layer;
    bool out_ble;
    uint8_t profile;
    bool usb_ready;
    bool ble_connected;
    bool ble_open;
    uint8_t indicators;
    uint8_t battery_left; /* percent, 0xFF unknown */
    uint8_t battery_right;
    bool link_left; /* half <-> dongle link up */
    bool link_right;
    bool usb_left; /* half is plugged into USB (charging, or full at 100%) */
    bool usb_right;
    uint8_t mods;     /* bit0 Ctrl, bit1 Shift, bit2 Alt, bit3 GUI/Win (held or sticky) */
    bool mods_armed;  /* those modifiers are a sticky key waiting for the next key */

    /* For animations */
    uint32_t now_ms;      /* uptime when this snapshot was taken */
    uint32_t keys;        /* key presses seen (this half + relayed), wraps */
    uint32_t last_key_ms; /* uptime of the latest press; valid when keys > 0 */
    bool active;          /* keyboard not idle/asleep */
};

/* Snapshot of the current status. Safe from any thread. */
void nvl_state_get(struct nvl_state *out);

/* Called by the nvl_sync behavior with the two params the central sent. */
void nvl_state_apply_remote(uint32_t param1, uint32_t param2);

/* Ask the screen to redraw (no-op when no screen is built). */
void nvl_screen_request_redraw(void);
