#pragma once
#include <stddef.h>
#include <stdbool.h>
void ng_worker_start(void);
bool ng_worker_submit(const char *payload,size_t size);
bool ng_worker_busy(void);
