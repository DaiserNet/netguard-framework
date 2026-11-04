#include "ng_presence.h"
#include "cJSON.h"
#include <stdio.h>
#include <string.h>

static void flag(ng_presence_t *p, bool *field, bool value) {
    if (*field!=value) { *field=value; ++p->revision; }
}
void ng_presence_init(ng_presence_t *p) { memset(p,0,sizeof(*p)); }
void ng_presence_fault(ng_presence_t *p, ng_fault_t source, const char *reason) {
    if ((unsigned)source>=NG_FAULT_COUNT) return;
    char text[64]; snprintf(text,sizeof(text),"%s",reason?reason:"");
    if (strcmp(text,p->faults[source])) { strcpy(p->faults[source],text); ++p->revision; }
}
void ng_presence_connected(ng_presence_t *p, bool value) {
    flag(p,&p->connected,value);
    if(!value) flag(p,&p->subscribed,false);
}
void ng_presence_registered(ng_presence_t *p, bool value, const char *error) {
    flag(p,&p->registered,value);
    ng_presence_fault(p,NG_FAULT_REGISTRATION,error);
}
void ng_presence_registration_lost(ng_presence_t *p) { flag(p,&p->registered,false); }
void ng_presence_subscribed(ng_presence_t *p, bool value, const char *error) {
    flag(p,&p->subscribed,value);
    ng_presence_fault(p,NG_FAULT_SUBSCRIPTION,error);
}
void ng_presence_worker_ready(ng_presence_t *p, bool value, const char *error) {
    flag(p,&p->worker_ready,value);
    ng_presence_fault(p,NG_FAULT_WORKER,error);
}
const char *ng_presence_state(const ng_presence_t *p, const char **reason) {
    *reason=NULL;
    if(!p->connected) return "INACTIVE";
    for(int i=0;i<NG_FAULT_COUNT;++i) if(p->faults[i][0]) {
        *reason=p->faults[i]; return "ERROR";
    }
    if(!p->registered) { *reason="REGISTRATION_PENDING"; return "ERROR"; }
    if(!p->subscribed) { *reason="COMMAND_SUBSCRIPTION_PENDING"; return "ERROR"; }
    if(!p->worker_ready) { *reason="WORKER_INITIALIZING"; return "ERROR"; }
    return p->executing?"EXECUTING":"ACTIVE";
}
bool ng_presence_begin(ng_presence_t *p) {
    const char *reason;
    if(strcmp(ng_presence_state(p,&reason),"ACTIVE")) return false;
    flag(p,&p->executing,true); return true;
}
void ng_presence_finish(ng_presence_t *p, const char *error) {
    flag(p,&p->executing,false);
    ng_presence_fault(p,NG_FAULT_WORKER,error);
}
bool ng_heartbeat_due(const ng_presence_t *p,const ng_heartbeat_schedule_t *s,
                      int64_t now,int interval,bool empty) {
    bool reportable=p->registered && p->subscribed && p->worker_ready;
    for(int i=0;i<NG_FAULT_COUNT;++i) if(p->faults[i][0]) reportable=true;
    /* Pending initialization is not yet an operational sample. Explicit
     * initialization failures, however, must be reported as ERROR. */
    return p->connected && reportable && empty && (!s->queued || s->revision!=p->revision ||
                                     now-s->queued_at_ms>=interval);
}
void ng_heartbeat_queued(ng_heartbeat_schedule_t *s,uint32_t revision,int64_t now) {
    s->queued=true; s->revision=revision; s->queued_at_ms=now;
}
char *ng_presence_json(const ng_presence_t *p,const char *node,const char *version,
                       uint32_t sequence,int64_t uptime) {
    if(!node||!*node||strlen(node)>50||!version||!*version||strlen(version)>50||uptime<0)
        return NULL;
    const char *reason,*state=ng_presence_state(p,&reason);
    cJSON *j=cJSON_CreateObject(); if(!j) return NULL;
    bool ok=cJSON_AddStringToObject(j,"nodeId",node) &&
        cJSON_AddStringToObject(j,"firmwareVersion",version) &&
        cJSON_AddStringToObject(j,"status",state) &&
        cJSON_AddNumberToObject(j,"uptimeMs",(double)uptime) &&
        cJSON_AddNumberToObject(j,"sequence",sequence);
    /* Omitting errorReason on healthy states is required by the current consumer. */
    if(reason) ok=ok && cJSON_AddStringToObject(j,"errorReason",reason);
    char *text=ok?cJSON_PrintUnformatted(j):NULL; cJSON_Delete(j); return text;
}
