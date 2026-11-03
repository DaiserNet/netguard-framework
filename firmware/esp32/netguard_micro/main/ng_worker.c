#include "ng_worker.h"
#include "ng_config.h"
#include "ng_mqtt.h"
#include "net_wifi.h"
#include "nvs.h"
#include "esp_log.h"
#include "esp_system.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include <stdlib.h>
#include <string.h>

typedef struct { char json[NG_MAX_MESSAGE+1]; } message_t;
static QueueHandle_t queue;
static portMUX_TYPE busy_lock=portMUX_INITIALIZER_UNLOCKED;
static bool busy;
static void set_busy(bool value) { portENTER_CRITICAL(&busy_lock); busy=value; portEXIT_CRITICAL(&busy_lock); }
bool ng_worker_busy(void) { portENTER_CRITICAL(&busy_lock); bool value=busy; portEXIT_CRITICAL(&busy_lock); return value; }
/* One producer (MQTT event loop), queue owns a complete copy. */
bool ng_worker_submit(const char *data,size_t n) {
    if (!queue || !n || n>NG_MAX_MESSAGE || memchr(data,0,n)) return false;
    static message_t message;
    memcpy(message.json,data,n); message.json[n]=0;
    return xQueueSend(queue,&message,0)==pdTRUE;
}
static void worker(void *unused) {
    static message_t message;
    static ng_dedup_t dedup;
    nvs_handle_t h; ESP_ERROR_CHECK(nvs_open("ng_commands",NVS_READWRITE,&h));
    size_t size=sizeof(dedup); esp_err_t err=nvs_get_blob(h,"recent_v1",&dedup,&size);
    if (err!=ESP_ERR_NVS_NOT_FOUND && (err!=ESP_OK || size!=sizeof(dedup) || dedup.next>=NG_DEDUP_SIZE)) {
        ESP_LOGE("NG_WORK","Deduplicacion NVS invalida: ejecucion detenida"); nvs_close(h); vTaskDelete(NULL); return;
    }
    for (;;) {
        xQueueReceive(queue,&message,portMAX_DELAY);
        ng_command_t cmd; const char *reason;
        if (!ng_command_parse(message.json,ng_node_id,&ng_policy,&cmd,&reason)) {
            ESP_LOGW("NG_WORK","Comando rechazado: %s (sin sockets)",reason); continue;
        }
        if (ng_seen(&dedup,cmd.execution_id)) { ESP_LOGW("NG_WORK","Duplicado %s",cmd.execution_id); continue; }
        char ip[16];
        if (!net_wifi_ip(ip)) { ESP_LOGW("NG_WORK","Sin Wi-Fi: no ejecutado %s",cmd.execution_id); continue; }
        ng_dedup_t next=dedup; ng_remember(&next,cmd.execution_id);
        err=nvs_set_blob(h,"recent_v1",&next,sizeof(next));
        if (err==ESP_OK) err=nvs_commit(h);
        if (err!=ESP_OK) { ESP_LOGE("NG_WORK","No se puede persistir admission: sin trafico"); continue; }
        dedup=next; set_busy(true);
        ng_probe_t results[NG_MAX_PORTS];
        for(size_t i=0;i<cmd.count;++i) {
            results[i]=ng_tcp_probe(&ng_policy,cmd.ip,cmd.ports[i]);
            ESP_LOGI("NG_TCP","exec=%s dst=%s:%u observed=%s diagnostic=%s errno=%d us=%lld",
                cmd.execution_id,cmd.ip,cmd.ports[i],results[i].observed,results[i].diagnostic,
                results[i].error,(long long)results[i].latency_us);
        }
        char *json=ng_result_json(&cmd,results);
        if (json) {
            /* Bounded single pending result; no further probes while output cannot be queued. */
            while (ng_mqtt_result(json)<0) vTaskDelay(pdMS_TO_TICKS(1000));
            free(json);
        } else ESP_LOGE("NG_WORK","Sin memoria para resultado %s",cmd.execution_id);
        set_busy(false);
        ESP_LOGI("NG_WORK","heap=%lu min_heap=%lu stack_free=%u",(unsigned long)esp_get_free_heap_size(),
            (unsigned long)esp_get_minimum_free_heap_size(),(unsigned)uxTaskGetStackHighWaterMark(NULL));
    }
}
void ng_worker_start(void) {
    queue=xQueueCreate(4,sizeof(message_t)); configASSERT(queue);
    configASSERT(xTaskCreate(worker,"ng_worker",8192,NULL,3,NULL)==pdPASS);
}
