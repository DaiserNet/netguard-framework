import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { AuthFacade } from '../facades/auth.facade';
import { isEdgeMockEnabled } from '../../mocks/edge-mock.data';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const authFacade = inject(AuthFacade);
  if (authFacade.isDemo() && !isEdgeMockEnabled()) return throwError(() => new Error('Esta sección requiere backend. La demostración del formulario está en Topología.'));
  const token = authFacade.token();

  const isLoginRequest = req.url.includes('/auth/login');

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
