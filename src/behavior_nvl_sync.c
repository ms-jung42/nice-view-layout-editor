/*
 * `nvl_sync` behavior: the receiving end of the status relay. The central
 * invokes it on each peripheral with the packed status (see nvl_proto.h).
 * Halves get the node from dts/behaviors/nvl_sync.dtsi.
 * It is not meant to be bound to a key.
 *
 * SPDX-License-Identifier: MIT
 */

#define DT_DRV_COMPAT zmk_behavior_nvl_sync

#include <zephyr/device.h>
#include <drivers/behavior.h>
#include <zmk/behavior.h>

#include "nvl_state.h"

#if DT_HAS_COMPAT_STATUS_OKAY(DT_DRV_COMPAT)

static int nvl_sync_pressed(struct zmk_behavior_binding *binding,
                            struct zmk_behavior_binding_event event) {
    nvl_state_apply_remote(binding->param1, binding->param2);
    return ZMK_BEHAVIOR_OPAQUE;
}

static int nvl_sync_released(struct zmk_behavior_binding *binding,
                             struct zmk_behavior_binding_event event) {
    return ZMK_BEHAVIOR_OPAQUE;
}

static const struct behavior_driver_api nvl_sync_api = {
    .binding_pressed = nvl_sync_pressed,
    .binding_released = nvl_sync_released,
#if IS_ENABLED(CONFIG_ZMK_BEHAVIOR_METADATA)
    .get_parameter_metadata = zmk_behavior_get_empty_param_metadata,
#endif
};

static int nvl_sync_init(const struct device *dev) { return 0; }

BEHAVIOR_DT_INST_DEFINE(0, nvl_sync_init, NULL, NULL, NULL, POST_KERNEL,
                        CONFIG_KERNEL_INIT_PRIORITY_DEFAULT, &nvl_sync_api);

#endif
