idf_component_register(SRCS "main.c" "net_wifi.c" "ng_config.c" "ng_register.c"
                            "ng_mqtt.c" "ng_worker.c" "ng_status.c"
    INCLUDE_DIRS "."
    REQUIRES ng_core nvs_flash esp_wifi esp_netif esp_event esp_http_client
             esp_app_format esp_timer esp_system espressif__mqtt)

if(CONFIG_NG_RUN_UNITY)
    target_sources(${COMPONENT_LIB} PRIVATE "../tests/test_core.c")
    idf_component_optional_requires(PRIVATE unity)
endif()

foreach(pair "ca.pem;NG_HAVE_CA" "node.crt;NG_HAVE_CLIENT_CERT" "node.key;NG_HAVE_CLIENT_KEY")
    list(GET pair 0 pem)
    list(GET pair 1 define)
    if(CONFIG_NG_LAB_TOPICS AND NOT pem STREQUAL "ca.pem")
        continue()
    endif()
    if(EXISTS "${CMAKE_CURRENT_LIST_DIR}/../secrets/${pem}")
        target_add_binary_data(${COMPONENT_LIB} "../secrets/${pem}" TEXT)
        target_compile_definitions(${COMPONENT_LIB} PRIVATE ${define}=1)
    endif()
endforeach()
