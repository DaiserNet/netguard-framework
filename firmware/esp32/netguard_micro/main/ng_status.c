#include "ng_status.h"

static ng_presence_t presence;
static portMUX_TYPE lock=portMUX_INITIALIZER_UNLOCKED;
static TaskHandle_t watcher;
void ng_status_notify(void) {
    portENTER_CRITICAL(&lock); TaskHandle_t task=watcher; portEXIT_CRITICAL(&lock);
    if(task) xTaskNotifyGive(task);
}
void ng_status_watch(TaskHandle_t task) {
    portENTER_CRITICAL(&lock); watcher=task; portEXIT_CRITICAL(&lock);
}
#define UPDATE(call) do { \
    portENTER_CRITICAL(&lock); uint32_t before=presence.revision; \
    call; bool changed=before!=presence.revision; portEXIT_CRITICAL(&lock); \
    if(changed) ng_status_notify(); \
} while(0)
void ng_status_connected(bool value) { UPDATE(ng_presence_connected(&presence,value)); }
void ng_status_registered(bool value,const char *error) { UPDATE(ng_presence_registered(&presence,value,error)); }
void ng_status_registration_lost(void) { UPDATE(ng_presence_registration_lost(&presence)); }
void ng_status_subscribed(bool value,const char *error) { UPDATE(ng_presence_subscribed(&presence,value,error)); }
void ng_status_worker_ready(bool value,const char *error) { UPDATE(ng_presence_worker_ready(&presence,value,error)); }
void ng_status_fault(ng_fault_t source,const char *reason) { UPDATE(ng_presence_fault(&presence,source,reason)); }
void ng_status_finish(const char *error) { UPDATE(ng_presence_finish(&presence,error)); }
bool ng_status_begin(void) {
    portENTER_CRITICAL(&lock); bool ok=ng_presence_begin(&presence); portEXIT_CRITICAL(&lock);
    if(ok) ng_status_notify();
    return ok;
}
void ng_status_snapshot(ng_presence_t *out) {
    portENTER_CRITICAL(&lock); *out=presence; portEXIT_CRITICAL(&lock);
}
