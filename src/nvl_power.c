/*
 * USB power sensor for a split half. The nRF52's POWER peripheral detects
 * VBUS even with the USB stack off, so polling one register tells us whether
 * the half is plugged in. The result goes two ways:
 *   - to this half's own screen (nvl_power_usb_present()),
 *   - to the dongle as an input event that ZMK's input-split forwards.
 *
 * SPDX-License-Identifier: MIT
 */

#define DT_DRV_COMPAT zmk_nvl_power

#include <zephyr/device.h>
#include <zephyr/input/input.h>
#include <zephyr/kernel.h>
#include <hal/nrf_power.h>

#include <zmk/event_manager.h>
#if IS_ENABLED(CONFIG_ZMK_SPLIT)
#include <zmk/events/split_peripheral_status_changed.h>
#endif

#include "nvl_power.h"
#include "nvl_proto.h"
#include "nvl_state.h"

#if !NRF_POWER_HAS_USBREG
#error "zmk,nvl-power needs an nRF52 with USB (VBUS detection)"
#endif

BUILD_ASSERT(DT_NUM_INST_STATUS_OKAY(DT_DRV_COMPAT) <= 1, "only one zmk,nvl-power node");

struct nvl_power_config {
    uint32_t poll_ms;
    uint32_t resend_ms;
};

struct nvl_power_data {
    const struct device *dev;
    struct k_work_delayable work;
    int64_t last_sent;
    bool force_send;
};

static atomic_t usb_present = ATOMIC_INIT(-1);
static struct nvl_power_data *instance;

int nvl_power_usb_present(void) { return (int)atomic_get(&usb_present); }

static void poll_cb(struct k_work *work) {
    struct k_work_delayable *dw = k_work_delayable_from_work(work);
    struct nvl_power_data *data = CONTAINER_OF(dw, struct nvl_power_data, work);
    const struct nvl_power_config *cfg = data->dev->config;

    int now_present = nrf_power_usbregstatus_vbusdet_get(NRF_POWER) ? 1 : 0;
    int64_t now = k_uptime_get();
    bool changed = atomic_set(&usb_present, now_present) != now_present;

    if (changed || data->force_send || now - data->last_sent >= cfg->resend_ms) {
        input_report(data->dev, NVL_INPUT_EV_TYPE, NVL_INPUT_CODE_USB_POWER, now_present, true,
                     K_NO_WAIT);
        data->last_sent = now;
        data->force_send = false;
    }
    if (changed) {
        nvl_screen_request_redraw();
    }

    k_work_schedule(dw, K_MSEC(cfg->poll_ms));
}

static int nvl_power_init(const struct device *dev) {
    struct nvl_power_data *data = dev->data;

    data->dev = dev;
    data->force_send = true;
    instance = data;
    k_work_init_delayable(&data->work, poll_cb);
    k_work_schedule(&data->work, K_MSEC(500));
    return 0;
}

#if IS_ENABLED(CONFIG_ZMK_SPLIT) && !IS_ENABLED(CONFIG_ZMK_SPLIT_ROLE_CENTRAL)
/* Tell a (re)connected dongle right away instead of waiting for the resend. */
static int nvl_power_listener(const zmk_event_t *eh) {
    const struct zmk_split_peripheral_status_changed *ev =
        as_zmk_split_peripheral_status_changed(eh);
    if (ev && ev->connected && instance) {
        instance->force_send = true;
        k_work_reschedule(&instance->work, K_MSEC(1000));
    }
    return ZMK_EV_EVENT_BUBBLE;
}

ZMK_LISTENER(nvl_power, nvl_power_listener);
ZMK_SUBSCRIPTION(nvl_power, zmk_split_peripheral_status_changed);
#endif

#define NVL_POWER_INST(n)                                                                          \
    static struct nvl_power_data nvl_power_data_##n;                                               \
    static const struct nvl_power_config nvl_power_config_##n = {                                  \
        .poll_ms = DT_INST_PROP(n, poll_ms),                                                       \
        .resend_ms = DT_INST_PROP(n, resend_ms),                                                   \
    };                                                                                             \
    DEVICE_DT_INST_DEFINE(n, nvl_power_init, NULL, &nvl_power_data_##n, &nvl_power_config_##n,     \
                          POST_KERNEL, CONFIG_INPUT_INIT_PRIORITY, NULL);

DT_INST_FOREACH_STATUS_OKAY(NVL_POWER_INST)
