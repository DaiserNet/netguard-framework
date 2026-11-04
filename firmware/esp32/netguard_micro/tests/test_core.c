#include "unity.h"
#include "ng_core.h"
#include "ng_presence.h"
#include "cJSON.h"
#include <stdlib.h>
#include <string.h>
#include <errno.h>
#ifndef ESP_PLATFORM
#include "fake_socket.h"
static int sockets,closed,mode;
int fake_socket(int a,int b,int c) { ++sockets; return 7; }
int fake_fcntl(int fd,int op,...) { if(mode==4) { errno=EMFILE; return -1; } return 0; }
int fake_connect(int fd,const struct sockaddr *addr,socklen_t n) {
    if(mode==1) return 0;
    errno=EINPROGRESS; return -1;
}
int fake_select(int fd,fd_set *a,fd_set *b,fd_set *c,struct timeval *t) { return mode==3?0:1; }
int fake_getsockopt(int fd,int level,int op,int *err,socklen_t *n) { *err=mode==2?ECONNREFUSED:0; return 0; }
int fake_inet_pton(int af,const char *ip,void *out) { return 1; }
int fake_close(int fd) { ++closed; return 0; }
int64_t fake_now_us(void) { static int64_t t; t+=100; return t; }
#endif
static ng_policy_t policy;
static const char *valid="{\"command\":\"RUN_AUDIT\",\"executionId\":\"exec-1\",\"testCaseId\":\"tc-1\",\"auditId\":\"audit-1\",\"nodeId\":\"esp32-lab-01\",\"vector\":\"CONNECTIVITY\",\"targetId\":\"host\",\"targetIp\":\"192.168.50.10\",\"protocol\":\"TCP\",\"port\":8088,\"parameters\":{\"timeoutMs\":5000},\"timestamp\":\"2026-11-02T12:00:00Z\"}";
void setUp(void) { TEST_ASSERT_TRUE(ng_policy_init(&policy,"192.168.50.10","8088,6553")); }
void tearDown(void) {}
static bool parse(const char *s) { ng_command_t c; const char *reason; return ng_command_parse(s,"esp32-lab-01",&policy,&c,&reason); }
static bool modified(const char *key,cJSON *value) {
    cJSON *j=cJSON_Parse(valid);
    if(!cJSON_ReplaceItemInObjectCaseSensitive(j,key,value)) cJSON_AddItemToObject(j,key,value);
    char *s=cJSON_PrintUnformatted(j); bool ok=parse(s); free(s); cJSON_Delete(j); return ok;
}
static void policy_rejects_unsafe(void) {
    const char *bad[]={"localhost","tcp-target","8.8.8.8","127.0.0.1","192.168.50.0/24","192.168.050.10","192.168.50.255","192.168.50.0","+192.168.50.10"};
    for(size_t i=0;i<sizeof(bad)/sizeof(bad[0]);++i) TEST_ASSERT_FALSE(ng_private_ipv4(bad[i]));
    TEST_ASSERT_TRUE(ng_private_ipv4("10.1.2.3")); TEST_ASSERT_TRUE(ng_private_ipv4("172.16.1.2"));
    TEST_ASSERT_FALSE(ng_policy_init(&policy,"192.168.50.10",""));
    TEST_ASSERT_FALSE(ng_policy_init(&policy,"192.168.50.10","8088,"));
    TEST_ASSERT_FALSE(ng_policy_init(&policy,"192.168.50.10","8088,8088"));
    TEST_ASSERT_FALSE(ng_policy_init(&policy,"192.168.50.10","1,2,3,4,5,6,7,8,9"));
}
static void connectivity_contract(void) { TEST_ASSERT_TRUE(parse(valid)); }
static void wrong_identity_and_scope(void) {
    TEST_ASSERT_FALSE(modified("nodeId",cJSON_CreateString("another")));
    TEST_ASSERT_FALSE(modified("targetIp",cJSON_CreateString("192.168.50.11")));
    TEST_ASSERT_FALSE(modified("port",cJSON_CreateNumber(80)));
    TEST_ASSERT_FALSE(modified("port",cJSON_CreateNumber(8088.5)));
    TEST_ASSERT_FALSE(modified("port",cJSON_CreateNumber(0)));
    TEST_ASSERT_FALSE(modified("command",cJSON_CreateString("SHELL")));
    TEST_ASSERT_FALSE(modified("protocol",cJSON_CreateString("UDP")));
}
static void malformed_and_duplicate_keys(void) {
    TEST_ASSERT_FALSE(parse("{}")); TEST_ASSERT_FALSE(parse("[]")); TEST_ASSERT_FALSE(parse("{no json"));
    TEST_ASSERT_FALSE(parse("{\"command\":\"RUN_AUDIT\",\"command\":\"RUN_AUDIT\"}"));
    TEST_ASSERT_FALSE(parse("[[[[[[[[[[]]]]]]]]]]"));
    TEST_ASSERT_FALSE(modified("nodeId",cJSON_CreateString("esp32-lab-01\\u0000extra")));
    char trailing[NG_MAX_MESSAGE+1]; snprintf(trailing,sizeof(trailing),"%s garbage",valid); TEST_ASSERT_FALSE(parse(trailing));
    char over[NG_MAX_MESSAGE+2]; memset(over,'x',sizeof(over)-1); over[sizeof(over)-1]=0; TEST_ASSERT_FALSE(parse(over));
}
static bool recon_ports(const char *ports) {
    cJSON *j=cJSON_Parse(valid);
    cJSON_ReplaceItemInObjectCaseSensitive(j,"vector",cJSON_CreateString("RECONNAISSANCE"));
    if(ports) cJSON_AddItemToObject(cJSON_GetObjectItemCaseSensitive(j,"parameters"),"ports",cJSON_Parse(ports));
    char *s=cJSON_PrintUnformatted(j); bool ok=parse(s); free(s); cJSON_Delete(j); return ok;
}
static void recon_explicit_bounded(void) {
    TEST_ASSERT_TRUE(recon_ports("[8088,6553]"));
    TEST_ASSERT_FALSE(recon_ports(NULL)); TEST_ASSERT_FALSE(recon_ports("[]"));
    TEST_ASSERT_FALSE(recon_ports("[8088,80]")); TEST_ASSERT_FALSE(recon_ports("[8088,8088]"));
    TEST_ASSERT_FALSE(recon_ports("[1,2,3,4,5,6,7,8,9]")); TEST_ASSERT_FALSE(recon_ports("[\"8088\"]"));
}
static void registration_exact_fields(void) {
    char *s=ng_registration_json("esp32-lab-01","1.0.0","192.168.50.15","lab-b"); TEST_ASSERT_NOT_NULL(s);
    cJSON *j=cJSON_Parse(s); TEST_ASSERT_EQUAL(4,cJSON_GetArraySize(j));
    TEST_ASSERT_EQUAL_STRING("192.168.50.15",cJSON_GetObjectItemCaseSensitive(j,"ipAddress")->valuestring);
    TEST_ASSERT_NULL(cJSON_GetObjectItemCaseSensitive(j,"ip")); cJSON_Delete(j); free(s);
    TEST_ASSERT_NULL(ng_registration_json("","1.0.0","ip","s"));
}
static void lite_registration_contract(void) {
    char *s=ng_lite_registration_json("NG-MICRO-DEV","1.1.1","192.168.50.15","lab",1793678400000LL);
    TEST_ASSERT_NOT_NULL(s); cJSON *j=cJSON_Parse(s);
    TEST_ASSERT_EQUAL_STRING("NG-MICRO-DEV",cJSON_GetObjectItemCaseSensitive(j,"node_id")->valuestring);
    TEST_ASSERT_EQUAL_STRING("1.1.1",cJSON_GetObjectItemCaseSensitive(j,"agent_version")->valuestring);
    TEST_ASSERT_EQUAL_STRING("192.168.50.15",cJSON_GetObjectItemCaseSensitive(j,"ip_address")->valuestring);
    TEST_ASSERT_NULL(cJSON_GetObjectItemCaseSensitive(j,"nodeId"));
    cJSON_Delete(j);free(s);
}
static void registration_validates_response(void) {
    const char *s="{\"nodeId\":\"n\",\"firmwareVersion\":\"1.0.0\",\"ip\":\"192.168.50.15\",\"logicalSegment\":\"s\",\"status\":\"ACTIVE\",\"errorReason\":null,\"lastActivityAt\":\"2026-11-02T12:00:00.000Z\",\"registeredAt\":\"2026-11-02T12:00:00.000Z\",\"createdAt\":\"2026-11-02T12:00:00.000Z\",\"updatedAt\":\"2026-11-02T12:00:00.000Z\"}";
    TEST_ASSERT_TRUE(ng_registration_response(s,"n","1.0.0","192.168.50.15","s"));
    TEST_ASSERT_FALSE(ng_registration_response(s,"other","1.0.0","192.168.50.15","s"));
    TEST_ASSERT_FALSE(ng_registration_response("{}","n","v","ip","s"));
}
static void backoff_bounded(void) {
    unsigned expected[]={2000,4000,8000,16000,30000};
    for(unsigned i=0;i<5;++i) TEST_ASSERT_EQUAL(expected[i],ng_backoff_ms(i,0));
    for(unsigned i=0;i<20;++i) for(unsigned r=0;r<10000;r+=199)
        TEST_ASSERT_TRUE(ng_backoff_ms(i,r)<=30000 && ng_backoff_ms(i,r)>=2000);
    TEST_ASSERT_NOT_EQUAL(ng_backoff_ms(2,1),ng_backoff_ms(2,300));
}
static void registration_400_never_repeats_same_data(void) {
    ng_registration_state_t s={0};
    TEST_ASSERT_TRUE(ng_registration_due(&s,"192.168.50.15",0));
    TEST_ASSERT_EQUAL(0,ng_registration_complete(&s,400,0,0));
    TEST_ASSERT_FALSE(ng_registration_due(&s,"192.168.50.15",600000));
    TEST_ASSERT_TRUE(ng_registration_due(&s,"192.168.50.16",600000));
    ng_registration_complete(&s,200,600000,0);
    TEST_ASSERT_FALSE(ng_registration_due(&s,"192.168.50.16",700000));
}
static void registration_retries_transient_and_resets(void) {
    ng_registration_state_t s={0};
    TEST_ASSERT_TRUE(ng_registration_due(&s,"192.168.50.15",0));
    TEST_ASSERT_EQUAL(2000,ng_registration_complete(&s,-1,0,0));
    TEST_ASSERT_FALSE(ng_registration_due(&s,"192.168.50.15",1999));
    TEST_ASSERT_TRUE(ng_registration_due(&s,"192.168.50.15",2000));
    TEST_ASSERT_EQUAL(4000,ng_registration_complete(&s,503,2000,0));
    TEST_ASSERT_FALSE(ng_registration_due(&s,"192.168.50.15",5999));
    TEST_ASSERT_TRUE(ng_registration_due(&s,"192.168.50.16",2500));
    TEST_ASSERT_EQUAL(2000,ng_registration_complete(&s,429,2500,0));
    ng_registration_state_t reboot={0}; TEST_ASSERT_TRUE(ng_registration_due(&reboot,"192.168.50.16",0));
}
static void dedup_survives_copy_and_evicts(void) {
    ng_dedup_t state={0}; ng_remember(&state,"exec-1"); ng_remember(&state,"exec-1");
    TEST_ASSERT_EQUAL(1,state.next); ng_dedup_t reboot=state; TEST_ASSERT_TRUE(ng_seen(&reboot,"exec-1"));
    for(int i=0;i<NG_DEDUP_SIZE;++i) { char id[32]; snprintf(id,sizeof(id),"new-%d",i); ng_remember(&state,id); }
    TEST_ASSERT_FALSE(ng_seen(&state,"exec-1"));
}
static void result_correlates_ports(void) {
    ng_command_t c; const char *reason; TEST_ASSERT_TRUE(ng_command_parse(valid,"esp32-lab-01",&policy,&c,&reason));
    c.started_at_ms=c.issued_at_ms; c.completed_at_ms=c.issued_at_ms+1; c.duration_us=250;
    ng_probe_t r={"BLOCKED","CONNECTION_REFUSED",111,250}; char *s=ng_result_json(&c,&r); TEST_ASSERT_NOT_NULL(s);
    cJSON *j=cJSON_Parse(s); TEST_ASSERT_EQUAL_STRING("exec-1",cJSON_GetObjectItemCaseSensitive(j,"executionId")->valuestring);
    cJSON *p=cJSON_GetArrayItem(cJSON_GetObjectItemCaseSensitive(j,"ports"),0);
    TEST_ASSERT_EQUAL_STRING("CONNECTION_REFUSED",cJSON_GetObjectItemCaseSensitive(p,"diagnostic")->valuestring);
    TEST_ASSERT_EQUAL_STRING("BLOCKED",cJSON_GetObjectItemCaseSensitive(j,"observedResult")->valuestring);
    TEST_ASSERT_EQUAL_DOUBLE(.25,cJSON_GetObjectItemCaseSensitive(j,"latencyMs")->valuedouble);
    TEST_ASSERT_EQUAL(8088,cJSON_GetObjectItemCaseSensitive(p,"port")->valueint); cJSON_Delete(j); free(s);
}
static void timestamps_and_freshness(void) {
    ng_command_t c; const char *reason;
    TEST_ASSERT_TRUE(ng_command_parse(valid,"esp32-lab-01",&policy,&c,&reason));
    TEST_ASSERT_TRUE(ng_command_fresh(&c,c.issued_at_ms));
    TEST_ASSERT_FALSE(ng_command_fresh(&c,c.expires_at_ms));
    TEST_ASSERT_FALSE(ng_command_fresh(&c,c.issued_at_ms-5001));
    TEST_ASSERT_FALSE(modified("timestamp",cJSON_CreateString("2026-02-30T12:00:00Z")));
    TEST_ASSERT_FALSE(modified("timestamp",cJSON_CreateString("garbage")));
    TEST_ASSERT_FALSE(modified("schemaVersion",cJSON_CreateString("2.0")));
    TEST_ASSERT_TRUE(modified("timestamp",cJSON_CreateString("2026-11-02T12:00:00.123Z")));
    TEST_ASSERT_FALSE(modified("expiresAt",cJSON_CreateString("2026-11-02T12:01:01Z")));
    TEST_ASSERT_FALSE(modified("expiresAt",cJSON_CreateString("2026-11-02T11:59:59Z")));
}
static void native_connectivity_telemetry_contract(void) {
    ng_command_t c; const char *reason;
    TEST_ASSERT_TRUE(ng_command_parse(valid,"esp32-lab-01",&policy,&c,&reason));
    c.started_at_ms=c.issued_at_ms; c.completed_at_ms=c.issued_at_ms+511; c.duration_us=510981;
    const ng_probe_t probes[]={
        {"ALLOWED","CONNECTED",0,100},
        {"BLOCKED","CONNECTION_REFUSED",ECONNREFUSED,100},
        {"BLOCKED","TIMEOUT",ETIMEDOUT,509111},
        {"UNREACHABLE","NETWORK_UNREACHABLE",ENETUNREACH,100},
        {"ERROR","SOCKET_ERROR",EMFILE,100},
        {"BLOCKED","CONNECTION_RESET",ECONNRESET,100}
    };
    const char *states[]={"SUCCESS","REFUSED","TIMEOUT","UNREACHABLE","ERROR","REFUSED"};
    for(size_t i=0;i<sizeof(probes)/sizeof(probes[0]);++i) {
        char *s=ng_backend_result_json(&c,&probes[i]); TEST_ASSERT_NOT_NULL(s);
        cJSON *j=cJSON_Parse(s); TEST_ASSERT_NOT_NULL(j);
        TEST_ASSERT_EQUAL_STRING(states[i],cJSON_GetObjectItemCaseSensitive(j,"status")->valuestring);
        TEST_ASSERT_EQUAL_DOUBLE(510,cJSON_GetObjectItemCaseSensitive(j,"durationMs")->valuedouble);
        TEST_ASSERT_EQUAL_DOUBLE(510981,cJSON_GetObjectItemCaseSensitive(j,"durationUs")->valuedouble);
        TEST_ASSERT_EQUAL_STRING(c.execution_id,cJSON_GetObjectItemCaseSensitive(j,"executionId")->valuestring);
        if(i==4) {
            TEST_ASSERT_NULL(cJSON_GetObjectItemCaseSensitive(j,"observedResult"));
            TEST_ASSERT_EQUAL_STRING("PROBE_ERROR",cJSON_GetObjectItemCaseSensitive(j,"error")->valuestring);
        } else TEST_ASSERT_EQUAL_STRING(probes[i].observed,cJSON_GetObjectItemCaseSensitive(j,"observedResult")->valuestring);
        TEST_ASSERT_EQUAL_DOUBLE((double)probes[i].latency_us/1000,cJSON_GetObjectItemCaseSensitive(j,"latencyMs")->valuedouble);
        cJSON_Delete(j);free(s);
    }
    /* Lite keeps its execution-status contract and fractional measurement. */
    char *s=ng_result_json(&c,&probes[0]);cJSON *j=cJSON_Parse(s);
    TEST_ASSERT_EQUAL_STRING("COMPLETED",cJSON_GetObjectItemCaseSensitive(j,"status")->valuestring);
    TEST_ASSERT_EQUAL_DOUBLE(510.981,cJSON_GetObjectItemCaseSensitive(j,"durationMs")->valuedouble);
    cJSON_Delete(j);free(s);
    c.recon=true;s=ng_backend_result_json(&c,&probes[0]);j=cJSON_Parse(s);
    TEST_ASSERT_EQUAL_STRING("COMPLETED",cJSON_GetObjectItemCaseSensitive(j,"status")->valuestring);
    cJSON_Delete(j);free(s);
}
static void events_and_technical_errors(void) {
    ng_command_t c; const char *reason;
    TEST_ASSERT_TRUE(ng_command_parse(valid,"esp32-lab-01",&policy,&c,&reason));
    char *s=ng_event_json(&c,"RUNNING",NULL,c.issued_at_ms); TEST_ASSERT_NOT_NULL(s);
    cJSON *j=cJSON_Parse(s); TEST_ASSERT_EQUAL_STRING("RUNNING",cJSON_GetObjectItemCaseSensitive(j,"status")->valuestring);
    TEST_ASSERT_EQUAL_STRING("2026-11-02T12:00:00.000Z",cJSON_GetObjectItemCaseSensitive(j,"timestamp")->valuestring);
    cJSON_Delete(j);free(s);
    c.started_at_ms=c.completed_at_ms=c.issued_at_ms;
    ng_probe_t r={"ERROR","SOCKET_ERROR",EMFILE,100};s=ng_result_json(&c,&r);TEST_ASSERT_NOT_NULL(s);
    j=cJSON_Parse(s);TEST_ASSERT_EQUAL_STRING("ERROR",cJSON_GetObjectItemCaseSensitive(j,"status")->valuestring);
    TEST_ASSERT_EQUAL_STRING("PROBE_ERROR",cJSON_GetObjectItemCaseSensitive(j,"errorCode")->valuestring);
    cJSON_Delete(j);free(s);
    TEST_ASSERT_TRUE(ng_command_reference(valid,"esp32-lab-01",&c));
    TEST_ASSERT_FALSE(ng_command_reference(valid,"other-node",&c));
}
static void repeat_parse_serialize(void) {
    for(int i=0;i<1000;++i) { TEST_ASSERT_TRUE(parse(valid)); char *s=ng_registration_json("n","1.0.0","192.168.50.15","s"); TEST_ASSERT_NOT_NULL(s); free(s); }
}
static ng_presence_t operational_presence(void) {
    ng_presence_t p; ng_presence_init(&p);
    ng_presence_connected(&p,true); ng_presence_registered(&p,true,NULL);
    ng_presence_subscribed(&p,true,NULL); ng_presence_worker_ready(&p,true,NULL);
    return p;
}
static void presence_requires_registration_subscription_and_worker(void) {
    ng_presence_t p; const char *reason; ng_presence_init(&p);
    TEST_ASSERT_EQUAL_STRING("INACTIVE",ng_presence_state(&p,&reason));
    TEST_ASSERT_FALSE(ng_presence_begin(&p));
    ng_presence_connected(&p,true);
    ng_heartbeat_schedule_t schedule={0};
    TEST_ASSERT_FALSE(ng_heartbeat_due(&p,&schedule,0,4000,true));
    TEST_ASSERT_EQUAL_STRING("ERROR",ng_presence_state(&p,&reason));
    TEST_ASSERT_EQUAL_STRING("REGISTRATION_PENDING",reason);
    ng_presence_registered(&p,true,NULL);
    TEST_ASSERT_EQUAL_STRING("ERROR",ng_presence_state(&p,&reason));
    TEST_ASSERT_EQUAL_STRING("COMMAND_SUBSCRIPTION_PENDING",reason);
    ng_presence_subscribed(&p,true,NULL);
    TEST_ASSERT_EQUAL_STRING("ERROR",ng_presence_state(&p,&reason));
    TEST_ASSERT_EQUAL_STRING("WORKER_INITIALIZING",reason);
    ng_presence_worker_ready(&p,true,NULL);
    TEST_ASSERT_EQUAL_STRING("ACTIVE",ng_presence_state(&p,&reason));
    TEST_ASSERT_NULL(reason);
    ng_presence_subscribed(&p,false,"COMMAND_SUBSCRIPTION_REJECTED");
    TEST_ASSERT_EQUAL_STRING("ERROR",ng_presence_state(&p,&reason));
    TEST_ASSERT_FALSE(ng_presence_begin(&p));
    TEST_ASSERT_TRUE(ng_heartbeat_due(&p,&schedule,1,4000,true));
}
static void presence_execution_recovery_and_fault_ownership(void) {
    ng_presence_t p=operational_presence(); const char *reason;
    TEST_ASSERT_TRUE(ng_presence_begin(&p));
    TEST_ASSERT_EQUAL_STRING("EXECUTING",ng_presence_state(&p,&reason));
    TEST_ASSERT_FALSE(ng_presence_begin(&p));
    ng_presence_finish(&p,NULL);
    TEST_ASSERT_EQUAL_STRING("ACTIVE",ng_presence_state(&p,&reason));
    TEST_ASSERT_TRUE(ng_presence_begin(&p));
    ng_presence_finish(&p,"PROBE_ERROR");
    TEST_ASSERT_EQUAL_STRING("ERROR",ng_presence_state(&p,&reason));
    TEST_ASSERT_EQUAL_STRING("PROBE_ERROR",reason);
    TEST_ASSERT_FALSE(ng_presence_begin(&p));
    ng_presence_registered(&p,true,NULL); ng_presence_subscribed(&p,true,NULL);
    TEST_ASSERT_EQUAL_STRING("ERROR",ng_presence_state(&p,&reason));
    TEST_ASSERT_EQUAL_STRING("PROBE_ERROR",reason);
    ng_presence_finish(&p,NULL); ng_presence_fault(&p,NG_FAULT_DELIVERY,"MQTT_OUTBOX_EXPIRED");
    ng_presence_finish(&p,NULL); /* A successful worker must not erase lost-delivery evidence. */
    TEST_ASSERT_EQUAL_STRING("ERROR",ng_presence_state(&p,&reason));
    TEST_ASSERT_EQUAL_STRING("MQTT_OUTBOX_EXPIRED",reason);
}
static void presence_disconnect_and_same_session_recovery(void) {
    ng_presence_t p=operational_presence(); const char *reason;
    TEST_ASSERT_TRUE(ng_presence_begin(&p));
    ng_presence_connected(&p,false);
    TEST_ASSERT_EQUAL_STRING("INACTIVE",ng_presence_state(&p,&reason));
    TEST_ASSERT_FALSE(p.subscribed);
    ng_presence_connected(&p,true);
    TEST_ASSERT_EQUAL_STRING("ERROR",ng_presence_state(&p,&reason));
    ng_presence_subscribed(&p,true,NULL);
    TEST_ASSERT_EQUAL_STRING("EXECUTING",ng_presence_state(&p,&reason));
    ng_presence_finish(&p,NULL);
    TEST_ASSERT_EQUAL_STRING("ACTIVE",ng_presence_state(&p,&reason));
    ng_presence_registered(&p,false,"REGISTRATION_REJECTED");
    ng_presence_registration_lost(&p);
    TEST_ASSERT_EQUAL_STRING("ERROR",ng_presence_state(&p,&reason));
    TEST_ASSERT_EQUAL_STRING("REGISTRATION_REJECTED",reason);
    ng_presence_registered(&p,true,NULL);
    TEST_ASSERT_EQUAL_STRING("ACTIVE",ng_presence_state(&p,&reason));
}
static void heartbeat_scheduler_handles_changes_backpressure_and_disconnect(void) {
    ng_presence_t p=operational_presence(); ng_heartbeat_schedule_t s={0};
    TEST_ASSERT_TRUE(ng_heartbeat_due(&p,&s,0,4000,true));
    ng_heartbeat_queued(&s,p.revision,0);
    TEST_ASSERT_FALSE(ng_heartbeat_due(&p,&s,3999,4000,true));
    TEST_ASSERT_TRUE(ng_heartbeat_due(&p,&s,4000,4000,true));
    TEST_ASSERT_TRUE(ng_presence_begin(&p));
    TEST_ASSERT_TRUE(ng_heartbeat_due(&p,&s,1,4000,true));
    TEST_ASSERT_FALSE(ng_heartbeat_due(&p,&s,1,4000,false));
    ng_heartbeat_queued(&s,p.revision,1); ng_presence_finish(&p,NULL);
    TEST_ASSERT_TRUE(ng_heartbeat_due(&p,&s,2,4000,true));
    ng_presence_connected(&p,false);
    TEST_ASSERT_FALSE(ng_heartbeat_due(&p,&s,60000,4000,true));
    ng_presence_connected(&p,true); ng_presence_subscribed(&p,true,NULL);
    TEST_ASSERT_TRUE(ng_heartbeat_due(&p,&s,60001,4000,true));
}
static void heartbeat_payload_matches_consumer_and_escapes_reason(void) {
    ng_presence_t p=operational_presence();
    char *s=ng_presence_json(&p,"esp32-lab-01","1.1.1",1,1234); TEST_ASSERT_NOT_NULL(s);
    cJSON *j=cJSON_Parse(s);
    TEST_ASSERT_EQUAL_STRING("ACTIVE",cJSON_GetObjectItemCaseSensitive(j,"status")->valuestring);
    TEST_ASSERT_EQUAL_STRING("esp32-lab-01",cJSON_GetObjectItemCaseSensitive(j,"nodeId")->valuestring);
    TEST_ASSERT_EQUAL(1234,cJSON_GetObjectItemCaseSensitive(j,"uptimeMs")->valueint);
    TEST_ASSERT_NULL(cJSON_GetObjectItemCaseSensitive(j,"errorReason")); cJSON_Delete(j);free(s);
    ng_presence_fault(&p,NG_FAULT_WORKER,"Fallo \"socket\"\\red");
    s=ng_presence_json(&p,"esp32-lab-01","1.1.1",2,2000); TEST_ASSERT_NOT_NULL(s);
    j=cJSON_Parse(s);TEST_ASSERT_NOT_NULL(j);
    TEST_ASSERT_EQUAL_STRING("ERROR",cJSON_GetObjectItemCaseSensitive(j,"status")->valuestring);
    TEST_ASSERT_EQUAL_STRING("Fallo \"socket\"\\red",cJSON_GetObjectItemCaseSensitive(j,"errorReason")->valuestring);
    cJSON_Delete(j);free(s);
}
static unsigned live_blocks, allocation_calls, fail_after;
static void *test_alloc(size_t n) {
    if(allocation_calls++>=fail_after) return NULL;
    void *p=malloc(n); if(p) ++live_blocks; return p;
}
static void test_free(void *p) { if(p) { --live_blocks; free(p); } }
static void allocation_failure_cleans_up(void) {
    cJSON_Hooks hooks={test_alloc,test_free};
    for(unsigned limit=0;limit<90;++limit) {
        allocation_calls=live_blocks=0; fail_after=limit; cJSON_InitHooks(&hooks);
        ng_command_t c; const char *reason;
        (void)ng_command_parse(valid,"esp32-lab-01",&policy,&c,&reason);
        char *s=ng_registration_json("n","1.0.0","192.168.50.15","s");
        cJSON_free(s);
        ng_presence_t p=operational_presence();
        s=ng_presence_json(&p,"n","1.1.1",1,0);cJSON_free(s);
        cJSON_InitHooks(NULL);
        TEST_ASSERT_EQUAL(0,live_blocks);
    }
}
#ifndef ESP_PLATFORM
static void tcp_success_refused_timeout_cleanup(void) {
    for(mode=1;mode<=4;++mode) {
        sockets=closed=0; ng_probe_t r=ng_tcp_probe(&policy,"192.168.50.10",8088);
        TEST_ASSERT_EQUAL(1,sockets); TEST_ASSERT_EQUAL(1,closed);
        TEST_ASSERT_EQUAL_STRING(mode==1?"ALLOWED":mode==4?"ERROR":"BLOCKED",r.observed);
        if(mode==2) TEST_ASSERT_EQUAL_STRING("CONNECTION_REFUSED",r.diagnostic);
        if(mode==3) TEST_ASSERT_EQUAL(ETIMEDOUT,r.error);
    }
}
static void unauthorized_emits_no_socket(void) {
    sockets=closed=0; ng_probe_t r=ng_tcp_probe(&policy,"192.168.50.11",8088);
    TEST_ASSERT_EQUAL(0,sockets); TEST_ASSERT_EQUAL(0,closed); TEST_ASSERT_EQUAL(EACCES,r.error);
    r=ng_tcp_probe(&policy,"192.168.50.10",80); TEST_ASSERT_EQUAL(0,sockets); TEST_ASSERT_EQUAL(EACCES,r.error);
}
#endif
int ng_run_tests(void) {
    UNITY_BEGIN();
    RUN_TEST(policy_rejects_unsafe); RUN_TEST(connectivity_contract); RUN_TEST(wrong_identity_and_scope);
    RUN_TEST(lite_registration_contract);
    RUN_TEST(malformed_and_duplicate_keys); RUN_TEST(recon_explicit_bounded); RUN_TEST(registration_exact_fields);
    RUN_TEST(registration_validates_response); RUN_TEST(backoff_bounded); RUN_TEST(dedup_survives_copy_and_evicts);
    RUN_TEST(registration_400_never_repeats_same_data); RUN_TEST(registration_retries_transient_and_resets);
    RUN_TEST(result_correlates_ports); RUN_TEST(repeat_parse_serialize);
    RUN_TEST(timestamps_and_freshness); RUN_TEST(events_and_technical_errors);
    RUN_TEST(native_connectivity_telemetry_contract);
    RUN_TEST(allocation_failure_cleans_up);
    RUN_TEST(presence_requires_registration_subscription_and_worker);
    RUN_TEST(presence_execution_recovery_and_fault_ownership);
    RUN_TEST(presence_disconnect_and_same_session_recovery);
    RUN_TEST(heartbeat_scheduler_handles_changes_backpressure_and_disconnect);
    RUN_TEST(heartbeat_payload_matches_consumer_and_escapes_reason);
#ifndef ESP_PLATFORM
    RUN_TEST(tcp_success_refused_timeout_cleanup); RUN_TEST(unauthorized_emits_no_socket);
#endif
    return UNITY_END();
}
#ifndef ESP_PLATFORM
int main(void) { return ng_run_tests(); }
#endif
