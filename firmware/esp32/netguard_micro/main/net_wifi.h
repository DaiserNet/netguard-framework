#pragma once
#include <stdbool.h>
#include "esp_err.h"
esp_err_t net_wifi_start(void);
bool net_wifi_ip(char out[16]);
unsigned net_wifi_generation(void);
