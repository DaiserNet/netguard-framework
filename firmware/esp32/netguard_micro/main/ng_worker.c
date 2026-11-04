#include "ng_worker.h"
#include "ng_config.h"
#include "ng_mqtt.h"
#include "ng_status.h"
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
bool ng_worker_busy(void) { ng_presence_t p; ng_status_snapshot(&p); return p.executing; }
void ng_worker_health(char status[16],char reason[64]) {
    ng_presence_t p; const char *error; ng_status_snapshot(&p);
    strcpy(status,ng_presence_state(&p,&error));
    snprintf(reason,64,"%s",error?error:"");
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
    nvs_handle_t h; esp_err_t opened=nvs_open("ng_commands",NVS_READWRITE,&h);
    if(opened!=ESP_OK) {
        ng_status_worker_ready(false,"DEDUP_STORAGE_OPEN_FAILED");
        ESP_LOGE("NG_WORK","No se pudo abrir NVS; worker detenido"); vTaskDelete(NULL); return;
    }
    size_t size=sizeof(dedup); esp_err_t err=nvs_get_blob(h,"recent_v1",&dedup,&size);
    if (err!=ESP_ERR_NVS_NOT_FOUND && (err!=ESP_OK || size!=sizeof(dedup) || dedup.next>=NG_DEDUP_SIZE)) {
        ESP_LOGE("NG_WORK","Deduplicacion NVS invalida: ejecucion detenida");
        ng_status_worker_ready(false,"INVALID_DEDUP_STORAGE"); nvs_close(h); vTaskDelete(NULL); return;
    }
    ng_status_worker_ready(true,NULL);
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
        ng_presence_t health; const char *health_reason; ng_status_snapshot(&health);
        if(strcmp(ng_presence_state(&health,&health_reason),"ACTIVE")) {
            (void)report(&cmd,"ERROR","NODE_NOT_READY"); continue;
        }
        if(!ng_command_fresh(&cmd,utc_now_ms())) {
            ESP_LOGW("NG_WORK","Comando caducado/futuro %s (sin sockets)",cmd.execution_id);
            (void)report(&cmd,"ERROR","STALE_COMMAND"); continue;
        }
        char ip[16];
        if (!net_wifi_ip(ip)) { ng_status_finish("NETWORK_UNAVAILABLE"); (void)report(&cmd,"ERROR","NETWORK_UNAVAILABLE"); continue; }
        ng_dedup_t next=dedup; ng_remember(&next,cmd.execution_id);
        err=nvs_set_blob(h,"recent_v1",&next,sizeof(next));
        if (err==ESP_OK) err=nvs_commit(h);
        if (err!=ESP_OK) { ng_status_finish("DEDUP_STORAGE_ERROR"); (void)report(&cmd,"ERROR","DEDUP_STORAGE_ERROR"); continue; }
        dedup=next;
        if(!ng_status_begin()) { (void)report(&cmd,"ERROR","NODE_NOT_READY"); continue; }
        if(!report(&cmd,"RECEIVED",NULL) || !report(&cmd,"RUNNING",NULL)) {
            ng_status_finish("EVENT_DELIVERY_FAILED"); continue;
        }
        /* Recheck after queueing events: reconnect/output backpressure can consume TTL. */
        if(!ng_command_fresh(&cmd,utc_now_ms())) {
            (void)report(&cmd,"ERROR","STALE_COMMAND"); ng_status_finish(NULL); continue;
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
#ifdef CONFIG_NG_LAB_TOPICS
        char *result=ng_result_json(&cmd,results);
#else
        char *result=ng_backend_result_json(&cmd,results);
#endif
        if(!publish_json(result)) ng_status_finish("RESULT_DELIVERY_FAILED");
        else ng_status_finish(probe_error?"PROBE_ERROR":NULL);
        ESP_LOGI("NG_WORK","heap=%lu min_heap=%lu stack_free=%u",(unsigned long)esp_get_free_heap_size(),
            (unsigned long)esp_get_minimum_free_heap_size(),(unsigned)uxTaskGetStackHighWaterMark(NULL));
    }
}
void ng_worker_start(void) {
    if(queue) return;
    queue=xQueueCreate(4,sizeof(message_t));
    if(!queue) { ng_status_worker_ready(false,"WORKER_QUEUE_INIT_FAILED"); return; }
    if(xTaskCreate(worker,"ng_worker",8192,NULL,3,NULL)!=pdPASS) {
        vQueueDelete(queue); queue=NULL;
        ng_status_worker_ready(false,"WORKER_TASK_INIT_FAILED");
    }
}
