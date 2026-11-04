import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, finalize, Observable, tap, throwError } from 'rxjs';
import { AuthApiService } from '../data-access/auth-api.service';
import { AuthUser, LoginRequest, LoginResponse } from '../models/auth.model';

export const AUTH_TOKEN_KEY = 'netguard_auth_token';
export const AUTH_USER_KEY = 'netguard_auth_user';

@Injectable({
  providedIn: 'root',
})
export class AuthFacade {
  private readonly api = inject(AuthApiService);
  private readonly router = inject(Router);

  // State Signals
  private readonly currentUserState = signal<AuthUser | null>(null);
  private readonly tokenState = signal<string | null>(null);
  private readonly isLoadingState = signal<boolean>(false);
  private readonly errorState = signal<string | null>(null);

  // Readonly Signals
  readonly currentUser = this.currentUserState.asReadonly();
  readonly token = this.tokenState.asReadonly();
  readonly isLoading = this.isLoadingState.asReadonly();
  readonly error = this.errorState.asReadonly();

  // Computed Signals
  readonly isDemo = signal(sessionStorage.getItem('netguard_demo') === 'true');
  readonly isAuthenticated = computed(() => !!this.tokenState() || this.isDemo());

  enterDemo(): void {
    this.isDemo.set(true);
    sessionStorage.setItem('netguard_demo', 'true');
    this.router.navigate(['/topology']);
  }

  constructor() {
    this.restoreSession();
  }

  login(credentials: LoginRequest): Observable<LoginResponse> {
    this.isLoadingState.set(true);
    this.errorState.set(null);

    return this.api.login(credentials).pipe(
      tap((response) => {
        this.isDemo.set(false);
        sessionStorage.removeItem('netguard_demo');
        const resolvedToken = response.accessToken ?? response.access_token ?? '';
        this.tokenState.set(resolvedToken);
        this.currentUserState.set(response.user);
        this.saveToStorage(resolvedToken, response.user);
      }),
      catchError((err) => {
        const errorMsg =
          err?.status === 401
            ? 'Credenciales inválidas. Por favor verifique usuario y contraseña.'
            : err?.error?.message ?? 'Error de autenticación. Verifique la conexión con el servidor.';
        this.errorState.set(errorMsg);
        return throwError(() => err);
      }),
      finalize(() => {
        this.isLoadingState.set(false);
      })
    );
  }

  logout(): void {
    this.isDemo.set(false);
    sessionStorage.removeItem('netguard_demo');
    this.tokenState.set(null);
    this.currentUserState.set(null);
    this.errorState.set(null);
    this.removeFromStorage();
    this.router.navigate(['/login']);
  }

  restoreSession(): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const savedToken = localStorage.getItem(AUTH_TOKEN_KEY);
        const savedUserStr = localStorage.getItem(AUTH_USER_KEY);

        if (savedToken && savedUserStr) {
          const user = JSON.parse(savedUserStr) as AuthUser;
          this.tokenState.set(savedToken);
          this.currentUserState.set(user);
        }
      }
    } catch {
      // Fallback silently if storage access fails
      this.removeFromStorage();
    }
  }

  private saveToStorage(token: string, user: AuthUser): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.setItem(AUTH_TOKEN_KEY, token);
        localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
      }
    } catch {
      // Ignore storage errors
    }
  }

  private removeFromStorage(): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.removeItem(AUTH_TOKEN_KEY);
        localStorage.removeItem(AUTH_USER_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }
}
