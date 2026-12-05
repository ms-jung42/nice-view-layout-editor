/*
 * SPDX-License-Identifier: MIT
 */

#pragma once

/* This half's USB power: 1 = plugged in, 0 = on battery, -1 = no sensor / not
 * read yet. Without a zmk,nvl-power node a weak fallback returns -1. */
int nvl_power_usb_present(void);
