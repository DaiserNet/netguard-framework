idf_component_register(SRCS "ng_core.c" "ng_tcp.c" "ng_presence.c" INCLUDE_DIRS "."
                       REQUIRES espressif__cjson lwip esp_timer)
