
#include <string.h>
#include <stdio.h>
#include <stdatomic.h>
#include <time.h>
#include "net_wifi.h"
#include "ng_status.h"
#include "sdkconfig.h"
#include "esp_netif_sntp.h"

#include "freertos/FreeRTOS.h"
#include "freertos/event_groups.h"

#include "esp_wifi.h"
#include "esp_netif.h"
#include "esp_event.h"
#include "esp_log.h"

// BIT0 representa que tenemos una IPv4 válida.
#define WIFI_CONNECTED_BIT BIT0

static EventGroupHandle_t wifi_events;
static esp_netif_t *sta;
static atomic_uint generation;
static atomic_bool clock_synchronized;
static void time_synchronized(struct timeval *tv) {
    (void)tv;
    atomic_store(&clock_synchronized,true);
    ESP_LOGI("NG_WIFI","Hora sincronizada con NTP local");
}
bool net_wifi_time_ready(void) {
    return time(NULL)>=1704067200 &&
        (!CONFIG_NG_NTP_SERVER[0] || atomic_load(&clock_synchronized));
}
unsigned net_wifi_generation(void) { return atomic_load(&generation); }
static const char *WIFI_TAG = "NG_WIFI";

// Callback invocado por el sistema de eventos de ESP-IDF.
static void wifi_event_handler(
    void *arg,
    esp_event_base_t event_base,
    int32_t event_id,
    void *event_data
) {
    if (event_base == WIFI_EVENT &&
        event_id == WIFI_EVENT_STA_START) {

        // Inicia el intento de conexión.
        esp_wifi_connect();
    }

    if (event_base == WIFI_EVENT &&
        event_id == WIFI_EVENT_STA_DISCONNECTED) {

        // Ya no debemos asumir que existe conectividad.
        xEventGroupClearBits(
            wifi_events,
            WIFI_CONNECTED_BIT
        );
        ng_status_registration_lost();

        ESP_LOGW(WIFI_TAG, "Wi-Fi desconectado");

        // Reintento sencillo para esta primera etapa.
        esp_wifi_connect();
    }

    if (event_base == IP_EVENT &&
        event_id == IP_EVENT_STA_LOST_IP) {
        xEventGroupClearBits(wifi_events,WIFI_CONNECTED_BIT);
        ng_status_registration_lost();
    }

    if (event_base == IP_EVENT &&
        event_id == IP_EVENT_STA_GOT_IP) {

        ip_event_got_ip_t *event =
            (ip_event_got_ip_t *)event_data;
        atomic_fetch_add(&generation,1);
        /* Start/restart only once the route exists, not before Wi-Fi DHCP. */
        if (CONFIG_NG_NTP_SERVER[0]) ESP_ERROR_CHECK(esp_netif_sntp_start());

        ESP_LOGI(
            WIFI_TAG,
            "IPv4 obtenida: " IPSTR,
            IP2STR(&event->ip_info.ip)
        );

        // Notifica a otras tareas que existe conectividad.
        xEventGroupSetBits(
            wifi_events,
            WIFI_CONNECTED_BIT
        );
    }
}

esp_err_t net_wifi_start(void)
{
    if (!CONFIG_NG_WIFI_SSID[0] || strlen(CONFIG_NG_WIFI_SSID)>32 || strlen(CONFIG_NG_WIFI_PASSWORD)>63)
        return ESP_ERR_INVALID_ARG;
    wifi_events = xEventGroupCreate();
    configASSERT(wifi_events != NULL);

    // Inicializa la pila TCP/IP.
    ESP_ERROR_CHECK(esp_netif_init());

    // Crea el loop de eventos de ESP-IDF.
    ESP_ERROR_CHECK(esp_event_loop_create_default());

    // Crea la interfaz Wi-Fi estación con DHCP.
    sta=esp_netif_create_default_wifi_sta();
    if (!sta) return ESP_ERR_NO_MEM;
    if (CONFIG_NG_NTP_SERVER[0]) {
        esp_sntp_config_t sntp=ESP_NETIF_SNTP_DEFAULT_CONFIG(CONFIG_NG_NTP_SERVER);
        sntp.start=false;
        sntp.sync_cb=time_synchronized;
        ESP_ERROR_CHECK(esp_netif_sntp_init(&sntp));
    }

    wifi_init_config_t init_cfg = WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&init_cfg));

    // Registra callbacks Wi-Fi y de obtención de IP.
    ESP_ERROR_CHECK(esp_event_handler_register(
        WIFI_EVENT,
        ESP_EVENT_ANY_ID,
        wifi_event_handler,
        NULL
    ));

    ESP_ERROR_CHECK(esp_event_handler_register(
        IP_EVENT,
        ESP_EVENT_ANY_ID,
        wifi_event_handler,
        NULL
    ));

    wifi_config_t config = {0};

    strncpy(
        (char *)config.sta.ssid,
        CONFIG_NG_WIFI_SSID,
        sizeof(config.sta.ssid)
    );

    strncpy(
        (char *)config.sta.password,
        CONFIG_NG_WIFI_PASSWORD,
        sizeof(config.sta.password) - 1
    );

    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));
    ESP_ERROR_CHECK(esp_wifi_set_storage(WIFI_STORAGE_RAM));
    ESP_ERROR_CHECK(esp_wifi_set_config(
        WIFI_IF_STA,
        &config
    ));

    ESP_ERROR_CHECK(esp_wifi_start());
    return ESP_OK;
}

bool net_wifi_ip(char out[16]) {
    if (!wifi_events || !(xEventGroupGetBits(wifi_events)&WIFI_CONNECTED_BIT)) return false;
    esp_netif_ip_info_t info;
    if (esp_netif_get_ip_info(sta,&info)!=ESP_OK || !info.ip.addr) return false;
    snprintf(out,16,IPSTR,IP2STR(&info.ip));
    return true;
}
