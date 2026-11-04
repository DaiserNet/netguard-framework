#pragma once
#include "ng_presence.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

void ng_status_connected(bool connected);
void ng_status_registered(bool registered,const char *error);
void ng_status_registration_lost(void);
void ng_status_subscribed(bool subscribed,const char *error);
void ng_status_worker_ready(bool ready,const char *error);
void ng_status_fault(ng_fault_t source,const char *reason);
bool ng_status_begin(void);
void ng_status_finish(const char *error);
void ng_status_snapshot(ng_presence_t *out);
void ng_status_watch(TaskHandle_t task);
void ng_status_notify(void);
