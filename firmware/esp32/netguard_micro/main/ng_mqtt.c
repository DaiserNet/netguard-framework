#include "ng_mqtt.h"
#include "ng_worker.h"
#include "ng_status.h"
#include "ng_config.h"
#include "net_wifi.h"
#include "sdkconfig.h"
#include "mqtt_client.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/event_groups.h"
#include "freertos/task.h"
#include <stdio.h>
#include <string.h>
#include <time.h>
#include <sys/time.h>
#include <stdlib.h>

static esp_mqtt_client_handle_t client;
static EventGroupHandle_t events;
static char command_topic[120],heartbeat_topic[120],result_topic[120];
static char assembled[NG_MAX_MESSAGE+1];
static int used,total;
static bool receiving;
static int subscription_id=-1;
static int lite_registration_id=-1;
bool ng_mqtt_connected(void) { return events && (xEventGroupGetBits(events)&BIT0); }
int ng_mqtt_result(const char *json) {
    if (!ng_mqtt_connected()) return -1;
    int id=esp_mqtt_client_enqueue(client,result_topic,json,0,1,0,true);
    if (id<0) ESP_LOGW("NG_MQTT","Resultado no encolado id=%d",id);
    return id;
}
static void event(void *arg,esp_event_base_t base,int32_t id,void *data) {
    esp_mqtt_event_handle_t e=data;
    switch ((esp_mqtt_event_id_t)id) {
    case MQTT_EVENT_CONNECTED:
        xEventGroupSetBits(events,BIT0);
        ng_status_connected(true);
        ng_status_subscribed(false,NULL);
        receiving=false;
        subscription_id=esp_mqtt_client_subscribe(client,command_topic,1);
        if (subscription_id<0) {
            ng_status_subscribed(false,"COMMAND_SUBSCRIPTION_FAILED");
            ESP_LOGE("NG_MQTT","No se pudo solicitar suscripcion");
        }
#ifdef CONFIG_NG_LAB_TOPICS
        ng_status_registered(false,NULL);
        char ip[16],topic[120]; struct timeval tv; gettimeofday(&tv,NULL);
        char *registration=net_wifi_ip(ip)?ng_lite_registration_json(ng_node_id,ng_version(),ip,
            CONFIG_NG_SEGMENT_ID,(int64_t)tv.tv_sec*1000+tv.tv_usec/1000):NULL;
        snprintf(topic,sizeof(topic),"netguard/v1/nodes/%s/register",ng_node_id);
        lite_registration_id=registration?esp_mqtt_client_enqueue(client,topic,registration,0,1,0,true):-1;
        free(registration);
        if(lite_registration_id<0) ng_status_registered(false,"LITE_REGISTRATION_FAILED");
#endif
        ESP_LOGI("NG_MQTT","Conectado MQTT5/TLS"); break;
    case MQTT_EVENT_DISCONNECTED:
        xEventGroupClearBits(events,BIT0); receiving=false;
        subscription_id=-1; ng_status_connected(false);
        lite_registration_id=-1;
#ifdef CONFIG_NG_LAB_TOPICS
        ng_status_registered(false,NULL);
#endif
        ESP_LOGW("NG_MQTT","Desconectado; reconexion automatica"); break;
    case MQTT_EVENT_ERROR:
        xEventGroupClearBits(events,BIT0); receiving=false;
        ng_status_connected(false);
        if (e->error_handle) ESP_LOGW("NG_MQTT","Error tipo=%d tls=%d verify=0x%x errno=%d",
            e->error_handle->error_type,e->error_handle->esp_tls_last_esp_err,
            e->error_handle->esp_tls_cert_verify_flags,e->error_handle->esp_transport_sock_errno);
        break;
    case MQTT_EVENT_SUBSCRIBED:
        if(e->msg_id!=subscription_id) break;
        if (!e->data || e->data_len!=1 || (unsigned char)e->data[0]!=1) {
            ng_status_subscribed(false,"COMMAND_SUBSCRIPTION_REJECTED");
            ESP_LOGE("NG_MQTT","Broker no concedio comando QoS1; revisar ACL");
        } else {
            ng_status_subscribed(true,NULL);
            ESP_LOGI("NG_MQTT","Comando suscrito QoS1");
        }
        break;
    case MQTT_EVENT_DELETED:
        ng_status_fault(NG_FAULT_DELIVERY,"MQTT_OUTBOX_EXPIRED");
        ESP_LOGE("NG_MQTT","Outbox expiro sin confirmar id=%d: resultado/heartbeat no garantizado",e->msg_id);
        break;
    case MQTT_EVENT_PUBLISHED:
#ifdef CONFIG_NG_LAB_TOPICS
        if(e->msg_id==lite_registration_id) {
            bool accepted=!(e->data && e->data_len==1 && (unsigned char)e->data[0]>=0x80);
            ng_status_registered(accepted,accepted?NULL:"LITE_REGISTRATION_REJECTED");
            ESP_LOGI("NG_REG","Lite REGISTER PUBACK accepted=%d",accepted);
        }
#endif
        if(e->data && e->data_len==1 && (unsigned char)e->data[0]>=0x80)
            ng_status_fault(NG_FAULT_DELIVERY,"MQTT_PUBLISH_REJECTED");
        ng_status_notify();
        ESP_LOGD("NG_MQTT","PUBACK id=%d",e->msg_id); break;
    case MQTT_EVENT_DATA:
        if (e->current_data_offset==0) {
            receiving=false; used=0; total=e->total_data_len;
            if (e->retain || e->qos!=1 || total<=0 || total>NG_MAX_MESSAGE ||
                e->topic_len!=(int)strlen(command_topic) || !e->topic ||
                memcmp(e->topic,command_topic,e->topic_len)) {
                ESP_LOGW("NG_MQTT","Mensaje rechazado topic/retain/tamano"); break;
            }
            receiving=true;
        }
        if (!receiving || e->total_data_len!=total || e->current_data_offset!=used ||
            e->data_len<=0 || e->data_len>total-used) { receiving=false; break; }
        memcpy(assembled+used,e->data,e->data_len); used+=e->data_len;
        if (used==total) {
            assembled[used]=0; receiving=false;
            if (!ng_worker_submit(assembled,(size_t)used)) {
                ESP_LOGW("NG_MQTT","Cola llena/payload invalido: no ejecutado");
                ng_command_t rejected;
                if(!memchr(assembled,0,(size_t)used) && ng_command_reference(assembled,ng_node_id,&rejected)) {
                    struct timeval tv; gettimeofday(&tv,NULL);
                    char *json=ng_event_json(&rejected,"ERROR","COMMAND_QUEUE_FULL",
                        (int64_t)tv.tv_sec*1000+tv.tv_usec/1000);
                    if(json) { (void)ng_mqtt_result(json); free(json); }
                }
            }
        }
        break;
    default: break;
    }
}
static void heartbeat(void *unused) {
    ng_heartbeat_schedule_t schedule={0}; unsigned sent=0,failed=0;
    ng_status_watch(xTaskGetCurrentTaskHandle());
    for (;;) {
        ng_presence_t snapshot; ng_status_snapshot(&snapshot);
        int64_t now=esp_timer_get_time()/1000;
        /* Do not accumulate old heartbeats behind unacknowledged telemetry.
         * store=false does NOT disable QoS1 persistence in ESP-MQTT. */
        if (ng_heartbeat_due(&snapshot,&schedule,now,CONFIG_NG_HEARTBEAT_INTERVAL_MS,
                             esp_mqtt_client_get_outbox_size(client)==0)) {
            char *payload=ng_presence_json(&snapshot,ng_node_id,ng_version(),sent+1,now);
            if(!payload) {
                ng_status_fault(NG_FAULT_DELIVERY,"HEARTBEAT_ENCODING_FAILED");
                ++failed;
                ulTaskNotifyTake(pdTRUE,pdMS_TO_TICKS(250));
                continue;
            }
            int msg=ng_mqtt_connected()?esp_mqtt_client_enqueue(client,heartbeat_topic,payload,0,1,0,true):-1;
            free(payload);
            if(msg<0) ++failed; else ++sent;
            if(msg>=0) ng_heartbeat_queued(&schedule,snapshot.revision,now);
            ESP_LOGI("NG_HB","queued=%u failed=%u stack_free=%u",sent,failed,(unsigned)uxTaskGetStackHighWaterMark(NULL));
        }
        /* State notifications wake immediately; polling also retries a full outbox.
         * No socket, HTTP request or audit is executed by this task. */
        ulTaskNotifyTake(pdTRUE,pdMS_TO_TICKS(250));
    }
}
static void mqtt_start_task(void *unused) {
    char ip[16]; unsigned waits=0;
    while (!net_wifi_ip(ip) || !net_wifi_time_ready()) {
        if (!(waits++%15)) ESP_LOGW("NG_MQTT","Esperando Wi-Fi/hora valida para TLS; usar NTP local o epoch configurado");
        vTaskDelay(pdMS_TO_TICKS(1000));
    }
    esp_mqtt_client_config_t cfg={
        .broker.address.uri=CONFIG_NG_MQTT_URI,
        .broker.verification.certificate=ng_ca(),
        .credentials.client_id=ng_node_id,
        .credentials.username=CONFIG_NG_MQTT_USERNAME,
        .credentials.authentication.password=CONFIG_NG_MQTT_PASSWORD,
        .credentials.authentication.certificate=ng_client_cert(),
        .credentials.authentication.key=ng_client_key(),
        .session.protocol_ver=MQTT_PROTOCOL_V_5,
        .session.keepalive=12,
        .network.reconnect_timeout_ms=2000,
        .network.timeout_ms=3000,
        .buffer.size=1024,
        .task.stack_size=6144,
        .outbox.limit=16384,
    };
    client=esp_mqtt_client_init(&cfg); configASSERT(client);
    ESP_ERROR_CHECK(esp_mqtt_client_register_event(client,ESP_EVENT_ANY_ID,event,NULL));
    ESP_ERROR_CHECK(esp_mqtt_client_start(client));
    configASSERT(xTaskCreate(heartbeat,"ng_heartbeat",4096,NULL,5,NULL)==pdPASS);
    vTaskDelete(NULL);
}
void ng_mqtt_start(void) {
    if(events) return; /* A single client and heartbeat task across reconnections. */
    if (!CONFIG_NG_MQTT_URI[0]) return;
    if (strncmp(CONFIG_NG_MQTT_URI,"mqtts://",8) || !ng_ca()) {
        ESP_LOGE("NG_MQTT","Se requiere mqtts:// y secrets/ca.pem"); return;
    }
#ifndef CONFIG_NG_LAB_TOPICS
    if (!ng_client_cert() || !ng_client_key() || strcmp(CONFIG_NG_MQTT_USERNAME,ng_node_id)) {
        ESP_LOGE("NG_MQTT","Backend requiere cert/key cliente CN y username iguales al nodeId"); return;
    }
#endif
#ifdef CONFIG_NG_LAB_TOPICS
    const char *prefix="netguard/v1/nodes",*suffix="commands",*result="results";
#else
    const char *prefix="netguard/nodes",*suffix="command",*result="telemetry";
#endif
    snprintf(command_topic,sizeof(command_topic),"%s/%s/%s",prefix,ng_node_id,suffix);
    snprintf(heartbeat_topic,sizeof(heartbeat_topic),"%s/%s/heartbeat",prefix,ng_node_id);
    snprintf(result_topic,sizeof(result_topic),"%s/%s/%s",prefix,ng_node_id,result);
    events=xEventGroupCreate(); configASSERT(events);
    configASSERT(xTaskCreate(mqtt_start_task,"ng_mqtt_init",4096,NULL,4,NULL)==pdPASS);
}
