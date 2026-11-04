#include "ng_core.h"
#include <errno.h>
#include <string.h>
#ifdef NG_TCP_TEST
#include "fake_socket.h"
#elif defined(ESP_PLATFORM)
#include "lwip/sockets.h"
#include "lwip/inet.h"
#include "esp_timer.h"
#include <fcntl.h>
#define ng_close close
static int64_t now_us(void) { return esp_timer_get_time(); }
#else
#include <unistd.h>
#include <fcntl.h>
#include <sys/socket.h>
#include <sys/select.h>
#include <arpa/inet.h>
#include <time.h>
#define ng_close close
static int64_t now_us(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC,&t); return (int64_t)t.tv_sec*1000000+t.tv_nsec/1000; }
#endif

ng_probe_t ng_tcp_probe(const ng_policy_t *policy,const char *ip,uint16_t port) {
    ng_probe_t r = {.observed="ERROR",.diagnostic="UNAUTHORIZED_TARGET",.error=EACCES};
    if (!ng_authorized(policy,ip,port)) return r;
    int64_t start=now_us(), deadline=start+NG_TCP_TIMEOUT_MS*1000;
    int fd=socket(AF_INET,SOCK_STREAM,IPPROTO_TCP), err=0;
    if (fd<0) { err=errno; goto done; }
    int flags=fcntl(fd,F_GETFL,0);
    if (flags<0 || fcntl(fd,F_SETFL,flags|O_NONBLOCK)<0) { err=errno; goto done; }
    struct sockaddr_in addr={.sin_family=AF_INET,.sin_port=htons(port)};
    if (inet_pton(AF_INET,ip,&addr.sin_addr)!=1) { err=EINVAL; goto done; }
    if (connect(fd,(struct sockaddr *)&addr,sizeof(addr))<0) {
        err=errno;
        if (err!=EINPROGRESS && err!=EWOULDBLOCK && err!=EINTR) goto done;
        for (;;) {
            int64_t remaining=deadline-now_us();
            if (remaining<=0) { err=ETIMEDOUT; break; }
            fd_set wr,ex; FD_ZERO(&wr); FD_ZERO(&ex); FD_SET(fd,&wr); FD_SET(fd,&ex);
            struct timeval tv={.tv_sec=(long)(remaining/1000000),.tv_usec=(long)(remaining%1000000)};
            int rc=select(fd+1,NULL,&wr,&ex,&tv);
            if (rc<0 && errno==EINTR) continue;
            if (rc<0) { err=errno; break; }
            if (!rc) { err=ETIMEDOUT; break; }
            socklen_t len=sizeof(err);
            if (getsockopt(fd,SOL_SOCKET,SO_ERROR,&err,&len)<0) err=errno;
            break;
        }
    }
done:
    if (fd>=0) ng_close(fd);
    r.error=err; r.latency_us=now_us()-start;
    if (!err) { r.observed="ALLOWED"; r.diagnostic="CONNECTED"; }
    else if (err==ECONNREFUSED || err==ECONNRESET) { r.observed="BLOCKED"; r.diagnostic=err==ECONNREFUSED?"CONNECTION_REFUSED":"CONNECTION_RESET"; }
    else if (err==ETIMEDOUT) { r.observed="BLOCKED"; r.diagnostic="TIMEOUT"; }
    else r.diagnostic="SOCKET_ERROR";
    return r;
}
