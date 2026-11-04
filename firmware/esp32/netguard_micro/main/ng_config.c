#include "ng_config.h"
#include "ng_status.h"
#include "sdkconfig.h"
#include "esp_app_desc.h"
#include "esp_mac.h"
#include "esp_log.h"
#include "nvs.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/time.h>

char ng_node_id[51];
ng_policy_t ng_policy;
const char *ng_version(void) { return esp_app_get_description()->version; }
#ifdef NG_HAVE_CA
extern const char ca_start[] asm("_binary_ca_pem_start");
#endif
#ifdef NG_HAVE_CLIENT_CERT
extern const char cert_start[] asm("_binary_node_crt_start");
#endif
#ifdef NG_HAVE_CLIENT_KEY
extern const char key_start[] asm("_binary_node_key_start");
#endif
const char *ng_ca(void) {
#ifdef NG_HAVE_CA
    return ca_start;
#else
    return NULL;
#endif
}
const char *ng_client_cert(void) {
#ifdef NG_HAVE_CLIENT_CERT
    return cert_start;
#else
    return NULL;
#endif
}
const char *ng_client_key(void) {
#ifdef NG_HAVE_CLIENT_KEY
    return key_start;
#else
    return NULL;
#endif
}
static bool valid_id(const char *s) {
    if (!*s || strlen(s)>50) return false;
    for (;*s;++s) if (!((*s>='a'&&*s<='z')||(*s>='A'&&*s<='Z')||
                       (*s>='0'&&*s<='9')||*s=='-'||*s=='_')) return false;
    return true;
}
esp_err_t ng_config_init(void) {
#ifdef CONFIG_NG_LAB_TOPICS
    /* Lite owns a distinct ACL namespace. Never overwrite the native NVS ID. */
    if(!valid_id(CONFIG_NG_NODE_ID)) return ESP_ERR_INVALID_ARG;
    strcpy(ng_node_id,CONFIG_NG_NODE_ID);
#else
    nvs_handle_t h; esp_err_t err=nvs_open("netguard",NVS_READWRITE,&h);
    if (err!=ESP_OK) return err;
    size_t len=sizeof(ng_node_id);
    err=nvs_get_str(h,"node_id",ng_node_id,&len);
    if (err==ESP_ERR_NVS_NOT_FOUND) {
        if (CONFIG_NG_NODE_ID[0]) {
            if (!valid_id(CONFIG_NG_NODE_ID)) { nvs_close(h); return ESP_ERR_INVALID_ARG; }
            strcpy(ng_node_id,CONFIG_NG_NODE_ID);
        } else {
            uint8_t mac[6]; err=esp_read_mac(mac,ESP_MAC_WIFI_STA);
            if (err!=ESP_OK) { nvs_close(h); return err; }
            snprintf(ng_node_id,sizeof(ng_node_id),"esp32-%02x%02x%02x%02x%02x%02x",
                     mac[0],mac[1],mac[2],mac[3],mac[4],mac[5]);
        }
        err=nvs_set_str(h,"node_id",ng_node_id);
        if (err==ESP_OK) err=nvs_commit(h);
    }
    nvs_close(h);
    if (err!=ESP_OK || !valid_id(ng_node_id)) return ESP_ERR_INVALID_STATE;
#endif
    if (!CONFIG_NG_SEGMENT_ID[0] || strlen(CONFIG_NG_SEGMENT_ID)>100 || strlen(ng_version())>50)
        return ESP_ERR_INVALID_ARG;
    if (!ng_policy_init(&ng_policy,CONFIG_NG_ALLOWED_TARGET,CONFIG_NG_ALLOWED_PORTS)) {
        ng_status_fault(NG_FAULT_POLICY,"INVALID_AUDIT_POLICY");
        ESP_LOGW("NG_CONFIG","Allowlist vacia/invalida: auditorias deshabilitadas");
    }
    char *end=NULL; long long epoch=strtoll(CONFIG_NG_INITIAL_UNIX_TIME,&end,10);
    if (end && !*end && epoch>=1704067200LL) {
        struct timeval tv={.tv_sec=(time_t)epoch}; settimeofday(&tv,NULL);
    }
    ESP_LOGI("NG_CONFIG","node=%s firmware=%s puertos_autorizados=%u",
             ng_node_id,ng_version(),(unsigned)ng_policy.count);
    return ESP_OK;
}
