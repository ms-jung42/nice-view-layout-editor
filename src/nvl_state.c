/*
 * Peripheral side status store: what the dongle last told us, plus what this
 * half knows locally (own battery, own link).
 *
 * SPDX-License-Identifier: MIT
 */

#include <zephyr/kernel.h>
#include <zephyr/spinlock.h>

#include <zmk/event_manager.h>

#if IS_ENABLED(CONFIG_ZMK_BATTERY_REPORTING)
#include <zmk/battery.h>
#include <zmk/events/battery_state_changed.h>
#endif

#if IS_ENABLED(CONFIG_ZMK_SPLIT_BLE) && !IS_ENABLED(CONFIG_ZMK_SPLIT_ROLE_CENTRAL)
#include <zmk/split/bluetooth/peripheral.h>
#define NVL_HAVE_BLE_LINK 1
#endif

#if IS_ENABLED(CONFIG_ZMK_SPLIT)
#include <zmk/events/split_peripheral_status_changed.h>
#endif

#include <zmk/activity.h>
#include <zmk/events/activity_state_changed.h>
#include <zmk/events/position_state_changed.h>

#include "nvl_power.h"
#include "nvl_proto.h"
#include "nvl_state.h"

static struct k_spinlock lock;
static uint32_t rx_p1, rx_p2;
static bool have_remote;
static bool stale = true;

static uint32_t keys;
static uint32_t last_key_ms;
static uint8_t last_remote_keys;
static bool active = true;

static void key_pressed(uint32_t count) {
    k_spinlock_key_t key = k_spin_lock(&lock);
    keys += count;
    last_key_ms = k_uptime_get_32();
    k_spin_unlock(&lock, key);
}

__weak void nvl_screen_request_redraw(void) {}
__weak int nvl_power_usb_present(void) { return -1; }

static void stale_work_cb(struct k_work *work) {
    k_spinlock_key_t key = k_spin_lock(&lock);
    stale = true;
    k_spin_unlock(&lock, key);
    nvl_screen_request_redraw();
}
static K_WORK_DELAYABLE_DEFINE(stale_work, stale_work_cb);

void nvl_state_apply_remote(uint32_t param1, uint32_t param2) {
    if (((param1 >> NVL_P1_VERSION_SHIFT) & NVL_P1_VERSION_MASK) != NVL_PROTO_VERSION) {
        return; /* dongle and half are running different firmware versions */
    }

    k_spinlock_key_t key = k_spin_lock(&lock);
    bool changed = !have_remote || stale || param1 != rx_p1 || param2 != rx_p2;
    uint8_t remote_keys = NVL_P2_KEYS(param2);
    uint8_t new_keys = have_remote ? (uint8_t)(remote_keys - last_remote_keys) : 0;
    last_remote_keys = remote_keys;
    rx_p1 = param1;
    rx_p2 = param2;
    have_remote = true;
    stale = false;
    k_spin_unlock(&lock, key);

    if (new_keys) {
        key_pressed(new_keys);
    }
    k_work_reschedule(&stale_work, K_MSEC(CONFIG_NVL_STALE_TIMEOUT_MS));
    if (changed) {
        nvl_screen_request_redraw();
    }
}

void nvl_state_get(struct nvl_state *out) {
    k_spinlock_key_t key = k_spin_lock(&lock);
    uint32_t p1 = rx_p1, p2 = rx_p2;
    bool fresh = have_remote && !stale;
    uint32_t k = keys, lk = last_key_ms;
    bool act = active;
    k_spin_unlock(&lock, key);

    *out = (struct nvl_state){0};
    out->now_ms = k_uptime_get_32();
    out->keys = k;
    out->last_key_ms = lk;
    out->active = act;
    out->fresh = fresh;
    out->layer = p1 & NVL_P1_LAYER_MASK;
    out->out_ble = p1 & NVL_P1_OUT_BLE;
    out->profile = (p1 >> NVL_P1_PROFILE_SHIFT) & NVL_P1_PROFILE_MASK;
    out->usb_ready = p1 & NVL_P1_USB_READY;
    out->ble_connected = p1 & NVL_P1_BLE_CONNECTED;
    out->ble_open = p1 & NVL_P1_BLE_OPEN;
    out->indicators = (p1 >> NVL_P1_IND_SHIFT) & NVL_P1_IND_MASK;
    out->mods = fresh ? (p2 >> NVL_P2_MODS_SHIFT) & NVL_MODS_MASK : 0;
    out->mods_armed = fresh && out->mods && (p1 & NVL_P1_MODS_ARMED);

    uint8_t self = (p1 >> NVL_P1_TARGET_SHIFT) & NVL_P1_TARGET_MASK;
    if (self >= NVL_MAX_SOURCES) {
        self = 0;
    }
    uint8_t peer = self == 0 ? 1 : 0;
    uint8_t peers = (p1 >> NVL_P1_PEERS_SHIFT) & NVL_P1_PEERS_MASK;

    uint8_t self_batt = fresh ? NVL_P2_BATTERY(p2, self) : NVL_BATTERY_UNKNOWN;
#if IS_ENABLED(CONFIG_ZMK_BATTERY_REPORTING)
    self_batt = zmk_battery_state_of_charge();
#endif
    uint8_t peer_batt = fresh ? NVL_P2_BATTERY(p2, peer) : NVL_BATTERY_UNKNOWN;
    if (fresh && !(peers & BIT(peer))) {
        peer_batt = NVL_BATTERY_UNKNOWN;
    }

#ifdef NVL_HAVE_BLE_LINK
    bool self_link = zmk_split_bt_peripheral_is_connected();
#else
    bool self_link = fresh; /* connectionless transports: "heard from the dongle" */
#endif
    bool peer_link = fresh && (peers & BIT(peer));

#if IS_ENABLED(CONFIG_NVL_HALF_RIGHT)
    const int self_side = NVL_SIDE_R, peer_side = NVL_SIDE_L;
#else
    const int self_side = NVL_SIDE_L, peer_side = NVL_SIDE_R;
#endif
    /* Own USB from the local sensor; the other half's as relayed by the dongle. */
    int local_usb = nvl_power_usb_present();
    bool self_usb = local_usb >= 0 ? local_usb == 1
                                   : fresh && (p2 & NVL_P2_USB_KNOWN(self_side)) &&
                                         (p2 & NVL_P2_USB_ON(self_side));
    bool peer_usb = peer_link && (p2 & NVL_P2_USB_KNOWN(peer_side)) && (p2 & NVL_P2_USB_ON(peer_side));

#if IS_ENABLED(CONFIG_NVL_HALF_RIGHT)
    out->battery_right = self_batt;
    out->battery_left = peer_batt;
    out->link_right = self_link;
    out->link_left = peer_link;
    out->usb_right = self_usb;
    out->usb_left = peer_usb;
#else
    out->battery_left = self_batt;
    out->battery_right = peer_batt;
    out->link_left = self_link;
    out->link_right = peer_link;
    out->usb_left = self_usb;
    out->usb_right = peer_usb;
#endif
}

static int nvl_state_listener(const zmk_event_t *eh) {
    const struct zmk_position_state_changed *pos = as_zmk_position_state_changed(eh);
    if (pos) {
        if (!pos->state) {
            return ZMK_EV_EVENT_BUBBLE;
        }
        key_pressed(1);
    }
    const struct zmk_activity_state_changed *act = as_zmk_activity_state_changed(eh);
    if (act) {
        k_spinlock_key_t key = k_spin_lock(&lock);
        active = act->state == ZMK_ACTIVITY_ACTIVE;
        k_spin_unlock(&lock, key);
    }
    nvl_screen_request_redraw();
    return ZMK_EV_EVENT_BUBBLE;
}

ZMK_LISTENER(nvl_state, nvl_state_listener);
ZMK_SUBSCRIPTION(nvl_state, zmk_position_state_changed);
ZMK_SUBSCRIPTION(nvl_state, zmk_activity_state_changed);
#if IS_ENABLED(CONFIG_ZMK_BATTERY_REPORTING)
ZMK_SUBSCRIPTION(nvl_state, zmk_battery_state_changed);
#endif
#if IS_ENABLED(CONFIG_ZMK_SPLIT)
ZMK_SUBSCRIPTION(nvl_state, zmk_split_peripheral_status_changed);
#endif
