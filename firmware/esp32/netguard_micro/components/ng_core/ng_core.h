#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define NG_MAX_PORTS 8
#define NG_ID_SIZE 65
#define NG_MAX_MESSAGE 2048
#define NG_DEDUP_SIZE 16
#define NG_TCP_TIMEOUT_MS 500

typedef struct {
    char ip[16];
    uint16_t ports[NG_MAX_PORTS];
    size_t count;
} ng_policy_t;

typedef struct {
    char execution_id[NG_ID_SIZE], test_case_id[NG_ID_SIZE];
    char audit_id[101], target_id[101];
    char node_id[51], ip[16];
    bool recon;
    uint16_t ports[NG_MAX_PORTS];
    size_t count;
    int64_t issued_at_ms, expires_at_ms;
    int64_t started_at_ms, completed_at_ms, duration_us;
} ng_command_t;

typedef struct {
    char ids[NG_DEDUP_SIZE][NG_ID_SIZE];
    uint32_t next;
} ng_dedup_t;

typedef struct {
    char current[16], registered[16], rejected[16];
    unsigned attempt;
    int64_t due_ms;
} ng_registration_state_t;
bool ng_registration_due(ng_registration_state_t *s, const char *ip, int64_t now_ms);
uint32_t ng_registration_complete(ng_registration_state_t *s, int status, int64_t now_ms, uint32_t random);

typedef struct {
    const char *observed;
    const char *diagnostic;
    int error;
    int64_t latency_us;
} ng_probe_t;

bool ng_private_ipv4(const char *ip);
bool ng_policy_init(ng_policy_t *out, const char *ip, const char *csv);
bool ng_authorized(const ng_policy_t *policy, const char *ip, uint16_t port);
bool ng_command_parse(const char *json, const char *node, const ng_policy_t *policy,
                      ng_command_t *out, const char **reason);
/* Reference extraction is for reporting rejections ONLY, never authorizes probes. */
bool ng_command_reference(const char *json, const char *node, ng_command_t *out);
bool ng_command_fresh(const ng_command_t *command, int64_t now_ms);
bool ng_seen(const ng_dedup_t *state, const char *id);
void ng_remember(ng_dedup_t *state, const char *id);
uint32_t ng_backoff_ms(unsigned attempt, uint32_t random);
char *ng_registration_json(const char *id, const char *version, const char *ip, const char *segment);
char *ng_lite_registration_json(const char *id, const char *version, const char *ip,
                                 const char *segment, int64_t timestamp_ms);
bool ng_registration_response(const char *json, const char *id, const char *version,
                              const char *ip, const char *segment);
char *ng_result_json(const ng_command_t *cmd, const ng_probe_t *results);
/* Native NestJS TCP telemetry uses technical status and integer durationMs. */
char *ng_backend_result_json(const ng_command_t *cmd, const ng_probe_t *results);
char *ng_event_json(const ng_command_t *cmd, const char *status,
                    const char *error_code, int64_t timestamp_ms);
/* Enforces allowlist again immediately before creating a socket. */
ng_probe_t ng_tcp_probe(const ng_policy_t *policy, const char *ip, uint16_t port);
