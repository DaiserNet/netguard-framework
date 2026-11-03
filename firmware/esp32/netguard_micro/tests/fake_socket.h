#pragma once
#include <stdint.h>
typedef unsigned socklen_t;
typedef struct { int dummy; } fd_set;
struct timeval { long tv_sec, tv_usec; };
struct in_addr { uint32_t s_addr; };
struct sockaddr { unsigned short family; };
struct sockaddr_in { unsigned short sin_family,sin_port; struct in_addr sin_addr; };
#define AF_INET 2
#define SOCK_STREAM 1
#define IPPROTO_TCP 6
#define SOL_SOCKET 1
#define SO_ERROR 4
#define F_GETFL 3
#define F_SETFL 4
#define O_NONBLOCK 2048
#define FD_ZERO(p) ((p)->dummy=0)
#define FD_SET(fd,p) ((p)->dummy=(fd))
#define htons(n) (n)
#define socket fake_socket
#define fcntl fake_fcntl
#define connect fake_connect
#define select fake_select
#define getsockopt fake_getsockopt
#define inet_pton fake_inet_pton
#define ng_close fake_close
#define now_us fake_now_us
int fake_socket(int a,int b,int c);
int fake_fcntl(int fd,int op,...);
int fake_connect(int fd,const struct sockaddr *addr,socklen_t n);
int fake_select(int fd,fd_set *a,fd_set *b,fd_set *c,struct timeval *t);
int fake_getsockopt(int fd,int level,int op,int *err,socklen_t *n);
int fake_inet_pton(int af,const char *ip,void *out);
int fake_close(int fd);
int64_t fake_now_us(void);
