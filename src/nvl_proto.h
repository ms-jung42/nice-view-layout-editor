/*
 * Wire format for the central -> peripheral status relay.
 *
 * The central invokes the `nvl_sync` behavior on each peripheral through ZMK's
 * normal split command path (zmk_split_central_invoke_behavior), so it rides
 * whatever split transport is active: BLE today, ESB (damex/zmk-feature-split-esb)
 * or wired later. The whole status fits in the two 32-bit behavior params.
 *
 * SPDX-License-Identifier: MIT
 */

#pragma once

#include <zephyr/toolchain.h>
#include <zephyr/sys/util.h>

/* Must match the node name in dts/behaviors/nvl_sync.dtsi.
 * ZMK's BLE split carries at most 8 characters of behavior name. */
#define NVL_SYNC_BEHAVIOR_NAME "nvl_sync"
BUILD_ASSERT(sizeof(NVL_SYNC_BEHAVIOR_NAME) <= 9, "behavior name too long for the BLE split");

#define NVL_PROTO_VERSION 2 /* 2: modifier panel; dongle and halves must match */
#define NVL_MAX_SOURCES 2
#define NVL_BATTERY_UNKNOWN 0xFF

/* param1 */
#define NVL_P1_LAYER_MASK 0xFFu       /* [7:0]  highest active layer index */
#define NVL_P1_PROFILE_SHIFT 8         /* [11:8] active BLE profile index */
#define NVL_P1_PROFILE_MASK 0xFu
#define NVL_P1_OUT_BLE BIT(12)         /* selected output is BLE (else USB) */
#define NVL_P1_USB_READY BIT(13)       /* USB HID ready (host attached) */
#define NVL_P1_BLE_CONNECTED BIT(14)   /* active BLE profile connected */
#define NVL_P1_BLE_OPEN BIT(15)        /* active BLE profile not bonded yet */
#define NVL_P1_IND_SHIFT 16            /* [18:16] host LEDs: num, caps, scroll */
#define NVL_P1_IND_MASK 0x07u
#define NVL_P1_MODS_ARMED BIT(19)      /* the active modifiers are a sticky key waiting */
                                       /* [20] spare */
#define NVL_P1_TARGET_SHIFT 21         /* [23:21] "you are split source N" */
#define NVL_P1_TARGET_MASK 0x7u
#define NVL_P1_PEERS_SHIFT 24          /* [27:24] connected peripheral mask */
#define NVL_P1_PEERS_MASK 0xFu
#define NVL_P1_VERSION_SHIFT 28        /* [31:28] protocol version */
#define NVL_P1_VERSION_MASK 0xFu

/* param2: byte 0/1 = battery % of split source 0/1 (NVL_BATTERY_UNKNOWN if unknown),
 * byte 2 = running count (mod 256) of key presses on the OTHER halves, for
 * key-driven animations; byte 3 = USB power of the left/right half. */
#define NVL_P2_BATTERY(p2, n) ((uint8_t)(((p2) >> (8 * (n))) & 0xFFu))
#define NVL_P2_KEYS(p2) ((uint8_t)(((p2) >> 16) & 0xFFu))
#define NVL_SIDE_L 0
#define NVL_SIDE_R 1
#define NVL_P2_USB_ON(side) BIT(24 + (side))    /* half is plugged in */
#define NVL_P2_USB_KNOWN(side) BIT(26 + (side)) /* dongle has heard from its sensor */
#define NVL_P2_MODS_SHIFT 28                    /* [31:28] Ctrl, Shift, Alt, GUI/Win */

/* Modifier panel bits (left/right merged) */
#define NVL_MODS_CTRL BIT(0)
#define NVL_MODS_SHIFT BIT(1)
#define NVL_MODS_ALT BIT(2)
#define NVL_MODS_GUI BIT(3)
#define NVL_MODS_MASK 0x0Fu
#define NVL_MODS_ARMED BIT(4) /* central-side only, sent as NVL_P1_MODS_ARMED */

/* Input event the zmk,nvl-power sensor reports: a vendor-specific type
 * (Zephyr reserves INPUT_EV_VENDOR_START 0xf0 .. 0xff), value 1 = plugged in.
 * Nothing in ZMK interprets vendor types, so it never turns into a key or mouse event. */
#define NVL_INPUT_EV_TYPE 0xFE
#define NVL_INPUT_CODE_USB_POWER 0x4E56
