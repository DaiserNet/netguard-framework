#pragma once
#include "esp_err.h"
#include "ng_core.h"
extern char ng_node_id[51];
extern ng_policy_t ng_policy;
esp_err_t ng_config_init(void);
const char *ng_version(void);
const char *ng_ca(void);
const char *ng_client_cert(void);
const char *ng_client_key(void);
