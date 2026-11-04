#include "ng_register.h"
#include "ng_config.h"
#include "ng_status.h"
#include "net_wifi.h"
#include "sdkconfig.h"
#include "esp_http_client.h"
#include "esp_log.h"
#include "esp_random.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include <stdlib.h>
#include <string.h>

typedef struct { char text[2048]; size_t used; bool overflow; } response_t;
static response_t response;
static esp_err_t http_event(esp_http_client_event_t *e) {
    response_t *r=e->user_data;
    if (e->event_id==HTTP_EVENT_ON_DATA && e->data_len>0) {
        if ((size_t)e->data_len >= sizeof(r->text)-r->used) { r->overflow=true; return ESP_FAIL; }
        memcpy(r->text+r->used,e->data,e->data_len); r->used+=e->data_len; r->text[r->used]=0;
    }
    return ESP_OK;
}
static int register_once(const char *ip) {
    char *json=ng_registration_json(ng_node_id,ng_version(),ip,CONFIG_NG_SEGMENT_ID);
    if (!json) return -1;
    memset(&response,0,sizeof(response));
    esp_http_client_config_t cfg={.url=CONFIG_NG_REGISTER_URL,.method=HTTP_METHOD_POST,
        .timeout_ms=3000,.event_handler=http_event,.user_data=&response,
        .disable_auto_redirect=true,.buffer_size=1024};
    esp_http_client_handle_t client=esp_http_client_init(&cfg);
    if (!client) { free(json); return -1; }
    esp_err_t err=esp_http_client_set_header(client,"Content-Type","application/json");
    if (err==ESP_OK) err=esp_http_client_set_post_field(client,json,(int)strlen(json));
    if (err==ESP_OK) err=esp_http_client_perform(client);
    int status=esp_http_client_get_status_code(client);
    esp_http_client_cleanup(client); free(json);
    if (status==400) { ESP_LOGE("NG_REG","HTTP 400: datos suspendidos, cuerpo conservado (%u bytes)",(unsigned)response.used); return 400; }
    if (err!=ESP_OK) { ESP_LOGW("NG_REG","Fallo transporte: %s",esp_err_to_name(err)); return -1; }
    if (status>=200 && status<300) {
        if (!response.overflow && ng_registration_response(response.text,ng_node_id,ng_version(),ip,CONFIG_NG_SEGMENT_ID)) return 200;
        ESP_LOGE("NG_REG","Respuesta HTTP exitosa no cumple contrato"); return 422;
    }
    ESP_LOGW("NG_REG","Registro HTTP status=%d",status);
    return status;
}
static void registration_task(void *unused) {
    char current[16];
    ng_registration_state_t state={0};
    unsigned generation=0;
    for (;;) {
        if (net_wifi_ip(current)) {
            unsigned current_generation=net_wifi_generation();
            if(current_generation!=generation) {
                memset(&state,0,sizeof(state)); generation=current_generation;
                ng_status_registered(false,NULL);
            }
            if (ng_registration_due(&state,current,esp_timer_get_time()/1000)) {
                int status=register_once(current);
                char latest[16];
                if(status==200 && (generation!=net_wifi_generation() || !net_wifi_ip(latest) || strcmp(latest,current))) status=-1;
                uint32_t delay=ng_registration_complete(&state,status,esp_timer_get_time()/1000,esp_random());
                if (status==200) { ng_status_registered(true,NULL); ESP_LOGI("NG_REG","Registro validado ip=%s",current); }
                else if (status>=300 && status<500 && status!=408 && status!=429) {
                    ng_status_registered(false,"REGISTRATION_REJECTED");
                    ESP_LOGE("NG_REG","Error permanente %d; sin reintento de estos datos hasta cambio IP/reinicio",status);
                } else {
                    ng_status_registered(false,"REGISTRATION_UNAVAILABLE");
                    ESP_LOGW("NG_REG","Reintento en %lu ms",(unsigned long)delay);
                }
            }
        }
        else ng_status_registration_lost();
        vTaskDelay(pdMS_TO_TICKS(200));
    }
}
void ng_register_start(void) {
#ifdef CONFIG_NG_LAB_TOPICS
    /* Lite has MQTT registration, not NestJS POST /nodes/register. */
    ng_status_registered(false,NULL);
    return;
#endif
    if (!CONFIG_NG_REGISTER_URL[0]) { ng_status_registered(false,"REGISTRATION_DISABLED"); return; }
    if (strncmp(CONFIG_NG_REGISTER_URL,"http://",7) || strstr(CONFIG_NG_REGISTER_URL,"localhost") ||
        strstr(CONFIG_NG_REGISTER_URL,"127.0.0.1") || strstr(CONFIG_NG_REGISTER_URL,"@")) {
        ng_status_registered(false,"INVALID_REGISTRATION_URL");
        ESP_LOGE("NG_REG","Configurar URL HTTP accesible desde LAN, sin credenciales"); return;
    }
    if(xTaskCreate(registration_task,"ng_register",6144,NULL,4,NULL)!=pdPASS)
        ng_status_registered(false,"REGISTRATION_TASK_INIT_FAILED");
}
