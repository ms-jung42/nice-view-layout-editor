/*
 * Central (dongle) side: collects layer / output / indicator / battery state
 * and pushes it to every split peripheral, on change and periodically.
 *
 * SPDX-License-Identifier: MIT
 */

#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>

#include <drivers/behavior.h>
#include <zmk/behavior.h>
#include <zmk/endpoints.h>
#include <zmk/event_manager.h>
#include <zmk/keymap.h>
#include <zmk/split/central.h>
#include <zmk/events/endpoint_changed.h>
#include <zmk/events/layer_state_changed.h>

#if IS_ENABLED(CONFIG_ZMK_BLE)
#include <zmk/ble.h>
#include <zmk/events/ble_active_profile_changed.h>
#endif

#if IS_ENABLED(CONFIG_ZMK_USB)
#include <zmk/usb.h>
#endif
#if IS_ENABLED(CONFIG_USB_DEVICE_STACK)
#include <zmk/events/usb_conn_state_changed.h>
#endif

#if IS_ENABLED(CONFIG_ZMK_HID_INDICATORS)
#include <zmk/hid_indicators.h>
#include <zmk/events/hid_indicators_changed.h>
#endif

#if IS_ENABLED(CONFIG_ZMK_BATTERY_REPORTING)
#include <zmk/events/battery_state_changed.h>
#endif

#if IS_ENABLED(CONFIG_ZMK_SPLIT_ESB)
#include <zmk/events/split_esb_peripheral_changed.h>
#endif

#include <zmk/hid.h>
#include <zmk/events/keycode_state_changed.h>
#include <zmk/events/position_state_changed.h>

#if IS_ENABLED(CONFIG_ZMK_INPUT_SPLIT)
#include <zephyr/input/input.h>
#endif

#include "nvl_proto.h"

LOG_MODULE_REGISTER(nvl_sync, CONFIG_ZMK_LOG_LEVEL);

/* BLE/wired centrals know their slot count; an ESB-only central reports 0. */
#if ZMK_SPLIT_CENTRAL_PERIPHERAL_COUNT > 0
#define NVL_SOURCES MIN(MIN(CONFIG_NVL_SYNC_PERIPHERALS, ZMK_SPLIT_CENTRAL_PERIPHERAL_COUNT), NVL_MAX_SOURCES)
#else
#define NVL_SOURCES MIN(CONFIG_NVL_SYNC_PERIPHERALS, NVL_MAX_SOURCES)
#endif

static uint8_t battery[NVL_MAX_SOURCES] = {NVL_BATTERY_UNKNOWN, NVL_BATTERY_UNKNOWN};
/* Per target: presses that happened on any other half (it can't see those). */
static uint8_t others_keys[NVL_MAX_SOURCES];
static uint8_t usb_bits; /* NVL_P2_USB_ON / _KNOWN bits, already shifted down by 24 */
static uint8_t connected_mask; /* peripherals we have seen alive */
static uint8_t known_down_mask; /* peripherals we positively saw drop */

/* The output the user chose. ("Selected" reads "none" while nothing is
 * connected; "preferred" keeps the chosen USB / BT profile.) */
static struct zmk_endpoint_instance chosen_endpoint(void) { return zmk_endpoint_get_preferred(); }

/* Modifier panel. Explicit mods are the ones the user holds or has armed with a
 * sticky key (not implicit ones a keycode like LC(C) adds). A modifier that is
 * active while no key is physically down can only be a sticky key waiting for
 * the next press: that is the "armed" state. */
static atomic_t keys_down;
static uint8_t mods_sent = 0xFF; /* NVL_MODS_* bits as last sent; 0xFF = never */

static uint8_t current_mods(void) {
    zmk_mod_flags_t m = zmk_hid_get_explicit_mods();
    /* left/right merged: bit0 Ctrl, bit1 Shift, bit2 Alt, bit3 GUI/Win */
    uint8_t v = (m | (m >> 4)) & NVL_MODS_MASK;
    if (v && atomic_get(&keys_down) <= 0) {
        v |= NVL_MODS_ARMED;
    }
    return v;
}

static uint32_t build_param1(uint8_t target) {
    uint32_t p1 = zmk_keymap_highest_layer_active() & NVL_P1_LAYER_MASK;

    struct zmk_endpoint_instance ep = chosen_endpoint();
    if (ep.transport == ZMK_TRANSPORT_BLE) {
        p1 |= NVL_P1_OUT_BLE;
        p1 |= (ep.ble.profile_index & NVL_P1_PROFILE_MASK) << NVL_P1_PROFILE_SHIFT;
    }

#if IS_ENABLED(CONFIG_ZMK_BLE)
    if (zmk_ble_active_profile_is_connected()) {
        p1 |= NVL_P1_BLE_CONNECTED;
    }
    if (zmk_ble_active_profile_is_open()) {
        p1 |= NVL_P1_BLE_OPEN;
    }
#endif

#if IS_ENABLED(CONFIG_ZMK_USB)
    if (zmk_usb_is_hid_ready()) {
        p1 |= NVL_P1_USB_READY;
    }
#endif

#if IS_ENABLED(CONFIG_ZMK_HID_INDICATORS)
    p1 |= ((uint32_t)zmk_hid_indicators_get_current_profile() & NVL_P1_IND_MASK)
          << NVL_P1_IND_SHIFT;
#endif
    if (mods_sent != 0xFF && (mods_sent & NVL_MODS_ARMED)) {
        p1 |= NVL_P1_MODS_ARMED;
    }

    p1 |= ((uint32_t)target & NVL_P1_TARGET_MASK) << NVL_P1_TARGET_SHIFT;
    p1 |= ((uint32_t)connected_mask & NVL_P1_PEERS_MASK) << NVL_P1_PEERS_SHIFT;
    p1 |= ((uint32_t)NVL_PROTO_VERSION & NVL_P1_VERSION_MASK) << NVL_P1_VERSION_SHIFT;
    return p1;
}

static uint32_t build_param2(uint8_t target) {
    uint32_t p2 = 0;
    for (int i = 0; i < NVL_MAX_SOURCES; i++) {
        p2 |= (uint32_t)battery[i] << (8 * i);
    }
    p2 |= (uint32_t)others_keys[target] << 16;
    p2 |= (uint32_t)usb_bits << 24;
    if (mods_sent != 0xFF) {
        p2 |= ((uint32_t)mods_sent & NVL_MODS_MASK) << NVL_P2_MODS_SHIFT;
    }
    return p2;
}

static void sync_work_cb(struct k_work *work);
static K_WORK_DELAYABLE_DEFINE(sync_work, sync_work_cb);

static void sync_work_cb(struct k_work *work) {
    mods_sent = current_mods();
    for (uint8_t i = 0; i < NVL_SOURCES; i++) {
        if (known_down_mask & BIT(i)) {
            continue; /* don't queue commands for a half we know is gone */
        }

        struct zmk_behavior_binding binding = {
            .behavior_dev = NVL_SYNC_BEHAVIOR_NAME,
            .param1 = build_param1(i),
            .param2 = build_param2(i),
        };
        struct zmk_behavior_binding_event event = {
            .position = 0,
            .timestamp = k_uptime_get(),
#if IS_ENABLED(CONFIG_ZMK_SPLIT)
            .source = i,
#endif
        };

        int err = zmk_split_central_invoke_behavior(i, &binding, event, true);
        if (err < 0) {
            LOG_DBG("status sync to source %d failed (%d)", i, err);
        }
    }

    /* Periodic refresh so a half that (re)connects or missed a packet catches up. */
    k_work_schedule(&sync_work, K_MSEC(CONFIG_NVL_SYNC_INTERVAL_MS));
}

static void request_sync(uint32_t delay_ms) { k_work_reschedule(&sync_work, K_MSEC(delay_ms)); }

/* Runs after the event that triggered it has been fully handled (HID updated),
 * and only sends when the modifier panel would actually change. */
static void mods_check_cb(struct k_work *work) {
    if (current_mods() != mods_sent) {
        request_sync(CONFIG_NVL_SYNC_DEBOUNCE_MS);
    }
}
static K_WORK_DEFINE(mods_check_work, mods_check_cb);

/* Counts physically held keys on all halves. Named to sort before ZMK's combo
 * and hold-tap listeners (listeners run in name order), so it sees every raw
 * press and release before anything captures them. */
static int nvl_keys_listener(const zmk_event_t *eh) {
    const struct zmk_position_state_changed *pos = as_zmk_position_state_changed(eh);
    if (pos) {
        if (pos->state) {
            atomic_inc(&keys_down);
        } else if (atomic_dec(&keys_down) <= 0) {
            atomic_set(&keys_down, 0); /* never below zero */
        }
    }
    k_work_submit(&mods_check_work);
    return ZMK_EV_EVENT_BUBBLE;
}

ZMK_LISTENER(a_nvl_keys, nvl_keys_listener);
ZMK_SUBSCRIPTION(a_nvl_keys, zmk_position_state_changed);
ZMK_SUBSCRIPTION(a_nvl_keys, zmk_keycode_state_changed);

static void peripheral_seen(uint8_t source, bool up) {
    if (source >= NVL_MAX_SOURCES) {
        return;
    }
    bool was_up = connected_mask & BIT(source);
    WRITE_BIT(connected_mask, source, up);
    WRITE_BIT(known_down_mask, source, !up);
    if (up && !was_up) {
        /* Give the transport a moment to finish discovery before the first push. */
        request_sync(CONFIG_NVL_SYNC_CONNECT_DELAY_MS);
    } else {
        request_sync(CONFIG_NVL_SYNC_DEBOUNCE_MS);
    }
}

static int nvl_sync_listener(const zmk_event_t *eh) {
#if IS_ENABLED(CONFIG_ZMK_BATTERY_REPORTING)
    const struct zmk_peripheral_battery_state_changed *bat =
        as_zmk_peripheral_battery_state_changed(eh);
    if (bat) {
        if (bat->source < NVL_MAX_SOURCES) {
            /* ZMK's BLE central reports level 0 when a peripheral disconnects. */
            battery[bat->source] = bat->state_of_charge;
            peripheral_seen(bat->source, bat->state_of_charge > 0);
        }
        return ZMK_EV_EVENT_BUBBLE;
    }
#endif

#if IS_ENABLED(CONFIG_ZMK_SPLIT_ESB)
    const struct zmk_split_esb_peripheral_changed *esb = as_zmk_split_esb_peripheral_changed(eh);
    if (esb) {
        if (!esb->connected && esb->source < NVL_MAX_SOURCES) {
            battery[esb->source] = NVL_BATTERY_UNKNOWN;
        }
        peripheral_seen(esb->source, esb->connected);
        return ZMK_EV_EVENT_BUBBLE;
    }
#endif

#if IS_ENABLED(CONFIG_NVL_SYNC_KEYPRESSES)
    const struct zmk_position_state_changed *pos = as_zmk_position_state_changed(eh);
    if (pos) {
        if (!pos->state) {
            return ZMK_EV_EVENT_BUBBLE;
        }
        for (uint8_t i = 0; i < NVL_MAX_SOURCES; i++) {
            if (pos->source != i) {
                others_keys[i]++;
            }
        }
    }
#endif

    /* Layer, endpoint, profile, USB, indicator, key changes: coalesce and push. */
    request_sync(CONFIG_NVL_SYNC_DEBOUNCE_MS);
    return ZMK_EV_EVENT_BUBBLE;
}

/* USB power reports from the halves' zmk,nvl-power sensors, forwarded by
 * ZMK's input-split to these proxy devices (dts/nvl/power_dongle.dtsi). */
#if IS_ENABLED(CONFIG_ZMK_INPUT_SPLIT)
static void power_event(int side, struct input_event *evt) {
    if (evt->type != NVL_INPUT_EV_TYPE || evt->code != NVL_INPUT_CODE_USB_POWER) {
        return;
    }
    uint8_t before = usb_bits;
    WRITE_BIT(usb_bits, side, evt->value != 0);
    usb_bits |= BIT(2 + side);
    if (usb_bits != before) {
        request_sync(CONFIG_NVL_SYNC_DEBOUNCE_MS);
    }
}

#if DT_NODE_HAS_STATUS(DT_NODELABEL(nvl_power_left), okay)
static void power_left_cb(struct input_event *evt, void *user_data) { power_event(NVL_SIDE_L, evt); }
INPUT_CALLBACK_DEFINE(DEVICE_DT_GET(DT_NODELABEL(nvl_power_left)), power_left_cb, NULL);
#endif
#if DT_NODE_HAS_STATUS(DT_NODELABEL(nvl_power_right), okay)
static void power_right_cb(struct input_event *evt, void *user_data) { power_event(NVL_SIDE_R, evt); }
INPUT_CALLBACK_DEFINE(DEVICE_DT_GET(DT_NODELABEL(nvl_power_right)), power_right_cb, NULL);
#endif
#endif

ZMK_LISTENER(nvl_sync, nvl_sync_listener);
ZMK_SUBSCRIPTION(nvl_sync, zmk_layer_state_changed);
ZMK_SUBSCRIPTION(nvl_sync, zmk_endpoint_changed);
#if IS_ENABLED(CONFIG_ZMK_BLE)
ZMK_SUBSCRIPTION(nvl_sync, zmk_ble_active_profile_changed);
#endif
#if IS_ENABLED(CONFIG_USB_DEVICE_STACK)
ZMK_SUBSCRIPTION(nvl_sync, zmk_usb_conn_state_changed);
#endif
#if IS_ENABLED(CONFIG_ZMK_HID_INDICATORS)
ZMK_SUBSCRIPTION(nvl_sync, zmk_hid_indicators_changed);
#endif
#if IS_ENABLED(CONFIG_ZMK_BATTERY_REPORTING)
ZMK_SUBSCRIPTION(nvl_sync, zmk_peripheral_battery_state_changed);
#endif
#if IS_ENABLED(CONFIG_ZMK_SPLIT_ESB)
ZMK_SUBSCRIPTION(nvl_sync, zmk_split_esb_peripheral_changed);
#endif
#if IS_ENABLED(CONFIG_NVL_SYNC_KEYPRESSES)
ZMK_SUBSCRIPTION(nvl_sync, zmk_position_state_changed);
#endif

static int nvl_sync_init(void) {
    request_sync(CONFIG_NVL_SYNC_INTERVAL_MS);
    return 0;
}

SYS_INIT(nvl_sync_init, APPLICATION, CONFIG_APPLICATION_INIT_PRIORITY);
