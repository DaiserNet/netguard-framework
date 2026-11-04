#include "ng_core.h"
#include "cJSON.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

static const cJSON *item(const cJSON *j, const char *name) { return cJSON_GetObjectItemCaseSensitive(j, name); }
static bool eq(const cJSON *j, const char *name, const char *value) {
    const cJSON *v = item(j, name);
    return cJSON_IsString(v) && strcmp(v->valuestring, value) == 0;
}
static bool text_copy(const cJSON *j, const char *name, char *out, size_t cap) {
    const cJSON *v = item(j, name);
    if (!cJSON_IsString(v) || !v->valuestring[0] || strlen(v->valuestring) >= cap) return false;
    for (const unsigned char *p = (const unsigned char *)v->valuestring; *p; ++p)
        if (*p < 32 || *p > 126) return false;
    strcpy(out, v->valuestring);
    return true;
}
static bool number_port(const cJSON *j, uint16_t *out) {
    if (!cJSON_IsNumber(j) || j->valuedouble < 1 || j->valuedouble > 65535 ||
        j->valuedouble != (double)j->valueint) return false;
    *out = (uint16_t)j->valueint;
    return true;
}
/* Canonical dotted IPv4 only: no hostnames, CIDRs, multicast, loopback or public IP. */
bool ng_private_ipv4(const char *ip) {
    if (!ip || strlen(ip) > 15) return false;
    unsigned a, b, c, d; char tail;
    if (sscanf(ip, "%u.%u.%u.%u%c", &a, &b, &c, &d, &tail) != 4 ||
        a > 255 || b > 255 || c > 255 || d > 255) return false;
    char canonical[16];
    snprintf(canonical, sizeof(canonical), "%u.%u.%u.%u", a,b,c,d);
    if (strcmp(canonical, ip) || d == 0 || d == 255) return false;
    return a == 10 || (a == 172 && b >= 16 && b <= 31) || (a == 192 && b == 168);
}
bool ng_policy_init(ng_policy_t *out, const char *ip, const char *csv) {
    if (!out) return false;
    memset(out, 0, sizeof(*out));
    if (!ng_private_ipv4(ip) || !csv || !*csv) return false;
    ng_policy_t p = {0}; strcpy(p.ip, ip);
    const char *s = csv;
    while (*s) {
        if (p.count == NG_MAX_PORTS || *s < '0' || *s > '9') return false;
        char *end; unsigned long n = strtoul(s, &end, 10);
        if (n < 1 || n > 65535 || (end[0] && end[0] != ',')) return false;
        for (size_t i = 0; i < p.count; ++i) if (p.ports[i] == n) return false;
        p.ports[p.count++] = (uint16_t)n;
        if (!*end) break;
        s = end + 1; if (!*s) return false;
    }
    *out = p;
    return true;
}
bool ng_authorized(const ng_policy_t *p, const char *ip, uint16_t port) {
    if (!p || !ip || strcmp(p->ip, ip) || !ng_private_ipv4(ip)) return false;
    for (size_t i = 0; i < p->count && i < NG_MAX_PORTS; ++i) if (p->ports[i] == port) return true;
    return false;
}
/* Reject duplicate JSON keys anywhere, including nested parameters. */
static bool unique_keys(const cJSON *j) {
    if (!j) return false;
    for (const cJSON *a = j->child; a; a = a->next) {
        if (cJSON_IsObject(j)) for (const cJSON *b = a->next; b; b = b->next)
            if (a->string && b->string && !strcmp(a->string, b->string)) return false;
        if ((cJSON_IsObject(a) || cJSON_IsArray(a)) && !unique_keys(a)) return false;
    }
    return true;
}
/* Bound parser recursion before cJSON allocates/traverses an untrusted message. */
static cJSON *bounded_json(const char *s) {
    if (!s || strlen(s)>NG_MAX_MESSAGE || strstr(s,"\\u0000")) return NULL;
    unsigned depth=0; bool quoted=false, escaped=false;
    for (const char *p=s;*p;++p) {
        if (quoted) {
            if (escaped) escaped=false;
            else if (*p=='\\') escaped=true;
            else if (*p=='\"') quoted=false;
        } else if (*p=='\"') quoted=true;
        else if (*p=='{' || *p=='[') { if (++depth>8) return NULL; }
        else if (*p=='}' || *p==']') { if (!depth) return NULL; --depth; }
    }
    if (quoted || depth) return NULL;
    return cJSON_ParseWithOpts(s,NULL,true);
}
/* UTC ISO8601, including the millisecond form emitted by NestJS. No local TZ. */
static bool utc_ms(const char *s, int64_t *out) {
    size_t n=strlen(s);
    if (n!=20 && n!=24) return false;
    const int separators[]={4,7,10,13,16};
    const char expected[]="--T::";
    for(size_t i=0;i<5;++i) if(s[separators[i]]!=expected[i]) return false;
    if(s[n-1]!='Z' || (n==24 && s[19]!='.')) return false;
    for(size_t i=0;i<n-1;++i) {
        if(i==4||i==7||i==10||i==13||i==16||(n==24&&i==19)) continue;
        if(s[i]<'0'||s[i]>'9') return false;
    }
    int y,mo,d,h,mi,se;
    if(sscanf(s,"%4d-%2d-%2dT%2d:%2d:%2d",&y,&mo,&d,&h,&mi,&se)!=6 ||
       y<2024 || y>2099 || mo<1 || mo>12 || d<1 || h>23 || mi>59 || se>59) return false;
    const int months[]={31,28,31,30,31,30,31,31,30,31,30,31};
    bool leap=(y%4==0 && (y%100!=0 || y%400==0));
    if(d>months[mo-1]+(mo==2&&leap)) return false;
    int64_t days=0;
    for(int year=1970;year<y;++year) days+=365+(year%4==0&&(year%100!=0||year%400==0));
    for(int month=1;month<mo;++month) days+=months[month-1]+(month==2&&leap);
    days+=d-1;
    int ms=n==24?(s[20]-'0')*100+(s[21]-'0')*10+s[22]-'0':0;
    *out=(((days*24+h)*60+mi)*60+se)*1000+ms;
    return true;
}
static bool reference(const cJSON *j,const char *node,ng_command_t *c) {
    return cJSON_IsObject(j) && unique_keys(j) && eq(j,"command","RUN_AUDIT") &&
        eq(j,"nodeId",node) && text_copy(j,"nodeId",c->node_id,sizeof(c->node_id)) &&
        text_copy(j,"executionId",c->execution_id,sizeof(c->execution_id)) &&
        text_copy(j,"testCaseId",c->test_case_id,sizeof(c->test_case_id)) &&
        text_copy(j,"auditId",c->audit_id,sizeof(c->audit_id)) &&
        text_copy(j,"targetId",c->target_id,sizeof(c->target_id));
}
bool ng_command_reference(const char *json,const char *node,ng_command_t *out) {
    cJSON *j=bounded_json(json); ng_command_t c={0};
    bool ok=reference(j,node,&c); cJSON_Delete(j);
    if(ok) *out=c;
    return ok;
}
bool ng_command_fresh(const ng_command_t *c,int64_t now) {
    return now>=1704067200000LL && c->issued_at_ms<=now+5000 && now<c->expires_at_ms;
}
bool ng_command_parse(const char *json, const char *node, const ng_policy_t *policy,
                      ng_command_t *out, const char **reason) {
    *reason = "INVALID_SCHEMA";
    if (!json || strlen(json) > NG_MAX_MESSAGE) return false;
    cJSON *j = bounded_json(json);
    ng_command_t c = {0}; bool ok = false;
    if (!cJSON_IsObject(j) || !unique_keys(j)) goto done;
    if (!reference(j,node,&c) || !eq(j,"protocol","TCP") ||
        !text_copy(j,"targetIp",c.ip,sizeof(c.ip))) goto done;
    if (item(j,"schemaVersion") && !eq(j,"schemaVersion","1.0")) goto done;
    const cJSON *params = item(j,"parameters");
    const cJSON *budget = item(params,"timeoutMs");
    if (!cJSON_IsObject(params) || !cJSON_IsNumber(budget) ||
        budget->valuedouble != budget->valueint || budget->valueint < NG_TCP_TIMEOUT_MS ||
        budget->valueint > 60000) goto done;
    char stamp[40];
    if (!text_copy(j,"timestamp",stamp,sizeof(stamp)) || !utc_ms(stamp,&c.issued_at_ms)) goto done;
    c.expires_at_ms=c.issued_at_ms+60000;
    if(item(j,"expiresAt")) {
        if(!text_copy(j,"expiresAt",stamp,sizeof(stamp)) || !utc_ms(stamp,&c.expires_at_ms) ||
           c.expires_at_ms<=c.issued_at_ms || c.expires_at_ms>c.issued_at_ms+60000) goto done;
    }
    if (eq(j,"vector","CONNECTIVITY")) {
        if (!number_port(item(j,"port"), &c.ports[0])) goto done;
        c.count = 1;
    } else if (eq(j,"vector","RECONNAISSANCE")) {
        c.recon = true;
        const cJSON *ports = item(params,"ports");
        int n = cJSON_GetArraySize(ports);
        *reason = "EXPLICIT_PORTS_REQUIRED";
        if (!cJSON_IsArray(ports) || n < 1 || n > NG_MAX_PORTS) goto done;
        c.count = (size_t)n;
        for (int i=0;i<n;++i) {
            if (!number_port(cJSON_GetArrayItem(ports,i), &c.ports[i])) goto done;
            for (int k=0;k<i;++k) if (c.ports[k] == c.ports[i]) goto done;
        }
        if (budget->valueint < (int)c.count * NG_TCP_TIMEOUT_MS) goto done;
    } else { *reason = "UNSUPPORTED_VECTOR"; goto done; }
    *reason = "UNAUTHORIZED_TARGET";
    for (size_t i=0;i<c.count;++i) if (!ng_authorized(policy,c.ip,c.ports[i])) goto done;
    *out = c; *reason = "OK"; ok = true;
done:
    cJSON_Delete(j); return ok;
}
bool ng_seen(const ng_dedup_t *s, const char *id) {
    for (size_t i=0;i<NG_DEDUP_SIZE;++i) if (!strcmp(s->ids[i],id)) return true;
    return false;
}
void ng_remember(ng_dedup_t *s, const char *id) {
    if (!id || !*id || strlen(id) >= NG_ID_SIZE || ng_seen(s,id)) return;
    strcpy(s->ids[s->next % NG_DEDUP_SIZE], id);
    s->next = (s->next + 1) % NG_DEDUP_SIZE;
}
uint32_t ng_backoff_ms(unsigned n, uint32_t r) {
    uint32_t base = n >= 4 ? 30000 : (2000U << n);
    uint32_t jitter = r % (base / 5 + 1);
    return base == 30000 ? base - jitter : base + jitter;
}
bool ng_registration_due(ng_registration_state_t *s,const char *ip,int64_t now) {
    if (!ip || !*ip || strlen(ip)>=sizeof(s->current)) return false;
    if (strcmp(s->current,ip)) {
        strcpy(s->current,ip); s->attempt=0; s->due_ms=0;
    }
    return strcmp(s->registered,ip) && strcmp(s->rejected,ip) && now>=s->due_ms;
}
uint32_t ng_registration_complete(ng_registration_state_t *s,int status,int64_t now,uint32_t random) {
    if (status==200) { strcpy(s->registered,s->current); s->attempt=0; return 0; }
    if (status>=300 && status<500 && status!=408 && status!=429) {
        strcpy(s->rejected,s->current); return 0;
    }
    uint32_t delay=ng_backoff_ms(s->attempt,random);
    if (s->attempt<4) ++s->attempt;
    s->due_ms=now+delay; return delay;
}
char *ng_registration_json(const char *id,const char *ver,const char *ip,const char *seg) {
    if (!id || !*id || strlen(id)>50 || !ver || !*ver || strlen(ver)>50 ||
        !ip || !*ip || !seg || !*seg || strlen(seg)>100) return NULL;
    cJSON *j = cJSON_CreateObject();
    if (!j) return NULL;
    bool ok = cJSON_AddStringToObject(j,"nodeId",id) &&
        cJSON_AddStringToObject(j,"firmwareVersion",ver) &&
        cJSON_AddStringToObject(j,"ipAddress",ip) && cJSON_AddStringToObject(j,"logicalSegment",seg);
    char *s = ok ? cJSON_PrintUnformatted(j) : NULL; cJSON_Delete(j); return s;
}
bool ng_registration_response(const char *json,const char *id,const char *ver,const char *ip,const char *seg) {
    cJSON *j = bounded_json(json);
    bool ok = cJSON_IsObject(j) && unique_keys(j) && eq(j,"nodeId",id) &&
        eq(j,"firmwareVersion",ver) && eq(j,"ip",ip) && eq(j,"logicalSegment",seg) &&
        eq(j,"status","ACTIVE") && cJSON_IsNull(item(j,"errorReason"));
    const char *dates[] = {"lastActivityAt","registeredAt","createdAt","updatedAt"};
    for (size_t i=0;i<4;++i) {
        const cJSON *v = item(j,dates[i]);
        if (!cJSON_IsString(v) || strlen(v->valuestring)<20 ||
            v->valuestring[10]!='T' || v->valuestring[strlen(v->valuestring)-1]!='Z') ok=false;
    }
    cJSON_Delete(j); return ok;
}
static bool timestamp(cJSON *j,const char *key,int64_t ms) {
    if(ms<1704067200000LL) return false;
    time_t sec=(time_t)(ms/1000); struct tm utc; char base[24],stamp[32];
    if(!gmtime_r(&sec,&utc) || !strftime(base,sizeof(base),"%Y-%m-%dT%H:%M:%S",&utc)) return false;
    snprintf(stamp,sizeof(stamp),"%s.%03dZ",base,(int)(ms%1000));
    return cJSON_AddStringToObject(j,key,stamp)!=NULL;
}
char *ng_event_json(const ng_command_t *c,const char *status,const char *error,int64_t ms) {
    cJSON *j=cJSON_CreateObject(); if(!j) return NULL;
    bool ok=cJSON_AddStringToObject(j,"schemaVersion","1.0") &&
        cJSON_AddStringToObject(j,"executionId",c->execution_id) &&
        cJSON_AddStringToObject(j,"testCaseId",c->test_case_id) &&
        cJSON_AddStringToObject(j,"auditId",c->audit_id) &&
        cJSON_AddStringToObject(j,"nodeId",c->node_id) &&
        cJSON_AddStringToObject(j,"targetId",c->target_id) &&
        cJSON_AddStringToObject(j,"status",status) && timestamp(j,"timestamp",ms);
    if(error) ok=ok && cJSON_AddStringToObject(j,"errorCode",error) &&
        cJSON_AddStringToObject(j,"error",error);
    char *s=ok?cJSON_PrintUnformatted(j):NULL; cJSON_Delete(j); return s;
}
char *ng_lite_registration_json(const char *id,const char *version,const char *ip,const char *segment,int64_t ms) {
    if(!id||!*id||strlen(id)>50||!version||!*version||!ng_private_ipv4(ip)||!segment||!*segment) return NULL;
    cJSON *j=cJSON_CreateObject(); if(!j) return NULL;
    bool ok=cJSON_AddStringToObject(j,"schema_version","1.0") &&
        cJSON_AddStringToObject(j,"node_id",id) && cJSON_AddStringToObject(j,"node_type","MICRO") &&
        cJSON_AddStringToObject(j,"agent_version",version) && cJSON_AddStringToObject(j,"ip_address",ip) &&
        cJSON_AddStringToObject(j,"site_id","HOME-LAB") && cJSON_AddStringToObject(j,"segment_id",segment) &&
        timestamp(j,"registered_at",ms) && cJSON_AddArrayToObject(j,"capabilities");
    cJSON *limits=cJSON_AddObjectToObject(j,"limits");
    ok=ok && limits && cJSON_AddNumberToObject(limits,"max_concurrent_tests",1);
    char *s=ok?cJSON_PrintUnformatted(j):NULL; cJSON_Delete(j); return s;
}
static char *result_json(const ng_command_t *c,const ng_probe_t *results,bool backend) {
    cJSON *j=cJSON_CreateObject(), *ports=cJSON_CreateArray();
    if (!j || !ports) { cJSON_Delete(j); cJSON_Delete(ports); return NULL; }
    bool error=false;
    for(size_t i=0;i<c->count;++i) if(!strcmp(results[i].observed,"ERROR")) error=true;
    const char *status=error?"ERROR":"COMPLETED";
    if(backend && !error) {
        status="SUCCESS";
        if(c->count==1) {
            if(!strcmp(results[0].observed,"UNREACHABLE")) status="UNREACHABLE";
            else if(!strcmp(results[0].diagnostic,"TIMEOUT")) status="TIMEOUT";
            else if(!strcmp(results[0].diagnostic,"CONNECTION_REFUSED") ||
                    !strcmp(results[0].diagnostic,"CONNECTION_RESET")) status="REFUSED";
        }
    }
    bool ok = cJSON_AddStringToObject(j,"schemaVersion","1.0") &&
        cJSON_AddStringToObject(j,"executionId",c->execution_id) &&
        cJSON_AddStringToObject(j,"nodeId",c->node_id) &&
        cJSON_AddStringToObject(j,"testCaseId",c->test_case_id) &&
        cJSON_AddStringToObject(j,"auditId",c->audit_id) &&
        cJSON_AddStringToObject(j,"targetId",c->target_id) &&
        cJSON_AddStringToObject(j,"targetIp",c->ip) &&
        cJSON_AddStringToObject(j,"vector",c->recon?"RECONNAISSANCE":"CONNECTIVITY") &&
        cJSON_AddStringToObject(j,"operation",c->recon?"LIMITED_RECON":"TCP_CONNECT") &&
        cJSON_AddStringToObject(j,"status",status) &&
        timestamp(j,"timestamp",c->completed_at_ms) && timestamp(j,"startedAt",c->started_at_ms) &&
        cJSON_AddNumberToObject(j,"durationMs",backend?(double)(c->duration_us/1000):(double)c->duration_us/1000.0);
    if(c->count==1) {
        /* ERROR is a technical state, not a valid native observedResult. */
        if(!backend || !error) ok=ok && cJSON_AddStringToObject(j,"observedResult",results[0].observed);
        ok=ok && cJSON_AddNumberToObject(j,"latencyMs",(double)results[0].latency_us/1000.0);
    }
    if(backend) {
        ok=ok && cJSON_AddStringToObject(j,"executionStatus",error?"ERROR":"COMPLETED") &&
            cJSON_AddNumberToObject(j,"durationUs",(double)c->duration_us);
        if(error) ok=ok && cJSON_AddStringToObject(j,"error","PROBE_ERROR");
    }
    if(error) ok=ok && cJSON_AddStringToObject(j,"errorCode","PROBE_ERROR");
    if (!cJSON_AddItemToObject(j,"ports",ports)) { cJSON_Delete(ports); cJSON_Delete(j); return NULL; }
    for(size_t i=0;i<c->count && ok;++i) {
        cJSON *p=cJSON_CreateObject();
        if (!p) { ok=false; break; }
        ok = cJSON_AddNumberToObject(p,"port",c->ports[i]) &&
            cJSON_AddStringToObject(p,"observed",results[i].observed) &&
            cJSON_AddStringToObject(p,"observedResult",results[i].observed) &&
            cJSON_AddStringToObject(p,"diagnostic",results[i].diagnostic) &&
            cJSON_AddNumberToObject(p,"errno",results[i].error) &&
            cJSON_AddNumberToObject(p,"latencyUs",(double)results[i].latency_us) &&
            cJSON_AddNumberToObject(p,"latencyMs",(double)results[i].latency_us/1000.0);
        if (!cJSON_AddItemToArray(ports,p)) { cJSON_Delete(p); ok=false; }
    }
    char *s=ok?cJSON_PrintUnformatted(j):NULL; cJSON_Delete(j); return s;
}
char *ng_result_json(const ng_command_t *c,const ng_probe_t *results) {
    return result_json(c,results,false);
}
char *ng_backend_result_json(const ng_command_t *c,const ng_probe_t *results) {
    /* The backend only evaluates a scalar outcome. Preserve scan evidence until
     * it supports per-port evaluation; never fabricate ALLOWED for a mixed scan. */
    return result_json(c,results,!c->recon);
}
