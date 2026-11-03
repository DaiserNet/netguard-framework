idf_component_register(SRCS "ng_core.c" "ng_tcp.c" INCLUDE_DIRS "."
                       REQUIRES espressif__cjson lwip esp_timer)
