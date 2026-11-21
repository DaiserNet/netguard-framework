import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { API_CONFIG } from '../../api/api.config';
import { AuthFacade } from '../facades/auth.facade';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const authFacade = inject(AuthFacade);
  const config = inject(API_CONFIG);
  const origin = globalThis.location?.origin ?? 'http://localhost';
  const base = new URL(config.restBaseUrl, origin);
  const url = new URL(req.url, origin);
  const apiPath = base.pathname.replace(/\/$/, '') + '/';
  const isApiRequest = url.origin === base.origin && url.pathname.startsWith(apiPath);
  if (!isApiRequest) return next(req);
  if (authFacade.isDemo()) return throwError(() => new Error('Esta sección requiere backend. La demostración del formulario está en Topología.'));
  const token = authFacade.token();

  const isLoginRequest = url.pathname === apiPath + 'auth/login';

  let authReq = req;
  if (token && !isLoginRequest) {
    authReq = req.clone({
      setHeaders: {
        Authorization: `Bearer ${token}`,
      },
    });
  }

  return next(authReq).pipe(
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && error.status === 401 && !isLoginRequest) {
        // Token expired or invalid on protected endpoint
        authFacade.logout();
      }
      return throwError(() => error);
    })
  );
};
