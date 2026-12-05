# SPDX-License-Identifier: MIT

if(CONFIG_NVL_STATUS_SYNC OR CONFIG_NVL_SCREEN OR CONFIG_NVL_SYNC_RECEIVER OR CONFIG_NVL_POWER)
  zephyr_library()
  zephyr_library_include_directories(${APPLICATION_SOURCE_DIR}/include)
  zephyr_library_include_directories(${CMAKE_CURRENT_SOURCE_DIR}/src)

  zephyr_library_sources_ifdef(CONFIG_NVL_STATUS_SYNC src/nvl_sync_central.c)

  if(CONFIG_NVL_SCREEN OR CONFIG_NVL_SYNC_RECEIVER OR CONFIG_NVL_POWER)
    zephyr_library_sources(src/nvl_state.c)
  endif()
  zephyr_library_sources_ifdef(CONFIG_NVL_POWER src/nvl_power.c)
  zephyr_library_sources_ifdef(CONFIG_NVL_SYNC_RECEIVER src/behavior_nvl_sync.c)

  if(CONFIG_NVL_SCREEN)
    zephyr_library_sources(src/nvl_assets.c src/nvl_render.c src/nvl_screen.c)
    # Custom widgets (see CUSTOM_WIDGETS.md): this module's widgets/ plus
    # nvl_widgets/ in the user's zmk-config folder.
    file(GLOB NVL_CUSTOM_WIDGETS ${CMAKE_CURRENT_SOURCE_DIR}/widgets/*.c)
    if(DEFINED ZMK_CONFIG AND EXISTS ${ZMK_CONFIG}/nvl_widgets)
      file(GLOB NVL_USER_WIDGETS ${ZMK_CONFIG}/nvl_widgets/*.c)
      list(APPEND NVL_CUSTOM_WIDGETS ${NVL_USER_WIDGETS})
    endif()
    if(NVL_CUSTOM_WIDGETS)
      zephyr_library_sources(${NVL_CUSTOM_WIDGETS})
    endif()
  endif()
endif()
