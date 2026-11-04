#include "nvs_flash.h"
#include "esp_log.h"
#include "sdkconfig.h"
#include "ng_config.h"
#include "net_wifi.h"
#include "ng_register.h"
#include "ng_mqtt.h"
#include "ng_worker.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

static void services(void *unused) {
#ifdef CONFIG_NG_TCP_SELF_TEST
    char ip[16];
    while(!net_wifi_ip(ip)) vTaskDelay(pdMS_TO_TICKS(200));
    for(size_t i=0;i<ng_policy.count;++i) {
        ng_probe_t r=ng_tcp_probe(&ng_policy,ng_policy.ip,ng_policy.ports[i]);
        ESP_LOGI("NG_DIRECT","dst=%s:%u observed=%s diagnostic=%s errno=%d us=%lld",
            ng_policy.ip,ng_policy.ports[i],r.observed,r.diagnostic,r.error,(long long)r.latency_us);
    }
#endif
    ng_register_start(); ng_worker_start(); ng_mqtt_start();
    vTaskDelete(NULL);
}
static void startup(void *unused) {
#ifdef CONFIG_NG_RUN_UNITY
    extern int ng_run_tests(void);
    if (ng_run_tests()) { ESP_LOGE("NG_TEST","Unity fallo: servicios detenidos"); goto done; }
    ESP_LOGI("NG_TEST","startup stack_free=%u",(unsigned)uxTaskGetStackHighWaterMark(NULL));
#endif
    esp_err_t err=nvs_flash_init();
    if (err!=ESP_OK) {
        ESP_LOGE("NG_BOOT","NVS: %s; conservar identidad, recuperar manualmente sin borrado automatico",esp_err_to_name(err)); goto done;
    }
    ESP_ERROR_CHECK(ng_config_init());
    ESP_ERROR_CHECK(net_wifi_start());
    configASSERT(xTaskCreate(services,"ng_services",4096,NULL,4,NULL)==pdPASS);
done:
    vTaskDelete(NULL);
}
void app_main(void) {
    /* Unity adversarial JSON cases exceed main_task's default stack. */
    configASSERT(xTaskCreate(startup,"ng_startup",16384,NULL,4,NULL)==pdPASS);
}
