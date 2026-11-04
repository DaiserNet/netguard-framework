#pragma once
#include <stdbool.h>
void ng_mqtt_start(void);
bool ng_mqtt_connected(void);
int ng_mqtt_result(const char *json);
