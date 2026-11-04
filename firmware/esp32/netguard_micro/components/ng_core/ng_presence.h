#pragma once
#include <stdbool.h>
#include <stdint.h>

typedef enum {
    NG_FAULT_REGISTRATION, NG_FAULT_SUBSCRIPTION, NG_FAULT_WORKER,
    NG_FAULT_DELIVERY, NG_FAULT_POLICY, NG_FAULT_COUNT
} ng_fault_t;
typedef struct {
    bool connected, registered, subscribed, worker_ready, executing;
    char faults[NG_FAULT_COUNT][64];
    uint32_t revision;
} ng_presence_t;
typedef struct {
    bool queued;
    uint32_t revision;
    int64_t queued_at_ms;
} ng_heartbeat_schedule_t;

/* Pure state model. The platform wrapper must serialize concurrent access. */
void ng_presence_init(ng_presence_t *p);
void ng_presence_fault(ng_presence_t *p, ng_fault_t source, const char *reason);
void ng_presence_connected(ng_presence_t *p, bool connected);
void ng_presence_registered(ng_presence_t *p, bool registered, const char *error);
void ng_presence_registration_lost(ng_presence_t *p);
void ng_presence_subscribed(ng_presence_t *p, bool subscribed, const char *error);
void ng_presence_worker_ready(ng_presence_t *p, bool ready, const char *error);
const char *ng_presence_state(const ng_presence_t *p, const char **reason);
bool ng_presence_begin(ng_presence_t *p);
void ng_presence_finish(ng_presence_t *p, const char *error);
bool ng_heartbeat_due(const ng_presence_t *p, const ng_heartbeat_schedule_t *s,
                      int64_t now_ms, int interval_ms, bool outbox_empty);
void ng_heartbeat_queued(ng_heartbeat_schedule_t *s, uint32_t revision, int64_t now_ms);
char *ng_presence_json(const ng_presence_t *p, const char *node, const char *version,
                       uint32_t sequence, int64_t uptime_ms);
