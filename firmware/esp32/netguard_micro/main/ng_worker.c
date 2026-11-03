#include "ng_worker.h"
#include "ng_config.h"
#include "ng_mqtt.h"
#include "net_wifi.h"
#include "nvs.h"
#include "esp_log.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include <stdlib.h>
#include <stdio.h>
#include <string.h>
#include <sys/time.h>

typedef struct { char json[NG_MAX_MESSAGE+1]; } message_t;
static QueueHandle_t queue;
static portMUX_TYPE busy_lock=portMUX_INITIALIZER_UNLOCKED;
static bool busy;
static char failure[64];
static void set_health(bool value,const char *error) {
    portENTER_CRITICAL(&busy_lock); busy=value;
    snprintf(failure,sizeof(failure),"%s",error?error:""); portEXIT_CRITICAL(&busy_lock);
}
bool ng_worker_busy(void) { portENTER_CRITICAL(&busy_lock); bool value=busy; portEXIT_CRITICAL(&busy_lock); return value; }
void ng_worker_health(char status[16],char reason[64]) {
    portENTER_CRITICAL(&busy_lock);
    strcpy(status,busy?"EXECUTING":failure[0]?"ERROR":"ACTIVE"); strcpy(reason,failure);
    portEXIT_CRITICAL(&busy_lock);
}
static int64_t utc_now_ms(void) { struct timeval tv; gettimeofday(&tv,NULL); return (int64_t)tv.tv_sec*1000+tv.tv_usec/1000; }
static bool publish_json(char *json) {
    if(!json) return false;
    int64_t until=esp_timer_get_time()+30000000;
    while(ng_mqtt_result(json)<0) {
        if(esp_timer_get_time()>=until) { free(json); return false; }
        vTaskDelay(pdMS_TO_TICKS(100));
    }
    free(json); return true;
}
static bool report(const ng_command_t *cmd,const char *status,const char *error) {
    return publish_json(ng_event_json(cmd,status,error,utc_now_ms()));
}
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
        ESP_LOGE("NG_WORK","Deduplicacion NVS invalida: ejecucion detenida");
        set_health(false,"INVALID_DEDUP_STORAGE"); nvs_close(h); vTaskDelete(NULL); return;
    }
    for (;;) {
        xQueueReceive(queue,&message,portMAX_DELAY);
        ng_command_t cmd; const char *reason;
        if (!ng_command_parse(message.json,ng_node_id,&ng_policy,&cmd,&reason)) {
            ESP_LOGW("NG_WORK","Comando rechazado: %s (sin sockets)",reason);
            if(ng_command_reference(message.json,ng_node_id,&cmd) && !ng_seen(&dedup,cmd.execution_id))
                (void)report(&cmd,"ERROR",reason);
            continue;
        }
        if (ng_seen(&dedup,cmd.execution_id)) { ESP_LOGW("NG_WORK","Duplicado %s",cmd.execution_id); continue; }
        if(!ng_command_fresh(&cmd,utc_now_ms())) {
            ESP_LOGW("NG_WORK","Comando caducado/futuro %s (sin sockets)",cmd.execution_id);
            (void)report(&cmd,"ERROR","STALE_COMMAND"); continue;
        }
        char ip[16];
        if (!net_wifi_ip(ip)) { set_health(false,"NETWORK_UNAVAILABLE"); (void)report(&cmd,"ERROR","NETWORK_UNAVAILABLE"); continue; }
        ng_dedup_t next=dedup; ng_remember(&next,cmd.execution_id);
        err=nvs_set_blob(h,"recent_v1",&next,sizeof(next));
        if (err==ESP_OK) err=nvs_commit(h);
        if (err!=ESP_OK) { set_health(false,"DEDUP_STORAGE_ERROR"); (void)report(&cmd,"ERROR","DEDUP_STORAGE_ERROR"); continue; }
        dedup=next; set_health(true,NULL);
        if(!report(&cmd,"RECEIVED",NULL) || !report(&cmd,"RUNNING",NULL)) {
            set_health(false,"EVENT_DELIVERY_FAILED"); continue;
        }
        /* Recheck after queueing events: reconnect/output backpressure can consume TTL. */
        if(!ng_command_fresh(&cmd,utc_now_ms())) {
            (void)report(&cmd,"ERROR","STALE_COMMAND"); set_health(false,NULL); continue;
        }
        cmd.started_at_ms=utc_now_ms(); int64_t start=esp_timer_get_time(); bool probe_error=false;
        ng_probe_t results[NG_MAX_PORTS];
        for(size_t i=0;i<cmd.count;++i) {
            results[i]=ng_tcp_probe(&ng_policy,cmd.ip,cmd.ports[i]);
            if(!strcmp(results[i].observed,"ERROR")) probe_error=true;
            ESP_LOGI("NG_TCP","exec=%s dst=%s:%u observed=%s diagnostic=%s errno=%d us=%lld",
                cmd.execution_id,cmd.ip,cmd.ports[i],results[i].observed,results[i].diagnostic,
                results[i].error,(long long)results[i].latency_us);
        }
        cmd.duration_us=esp_timer_get_time()-start; cmd.completed_at_ms=utc_now_ms();
        if(!publish_json(ng_result_json(&cmd,results))) set_health(false,"RESULT_DELIVERY_FAILED");
        else set_health(false,probe_error?"PROBE_ERROR":NULL);
        ESP_LOGI("NG_WORK","heap=%lu min_heap=%lu stack_free=%u",(unsigned long)esp_get_free_heap_size(),
            (unsigned long)esp_get_minimum_free_heap_size(),(unsigned)uxTaskGetStackHighWaterMark(NULL));
    }
}
void ng_worker_start(void) {
    queue=xQueueCreate(4,sizeof(message_t)); configASSERT(queue);
    configASSERT(xTaskCreate(worker,"ng_worker",8192,NULL,3,NULL)==pdPASS);
}
