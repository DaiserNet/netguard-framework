import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthApiService } from '../data-access/auth-api.service';
import { LoginResponse } from '../models/auth.model';
import { AUTH_TOKEN_KEY, AUTH_USER_KEY, AuthFacade } from './auth.facade';

describe('AuthFacade', () => {
  let facade: AuthFacade;
  let mockApiService: { login: ReturnType<typeof vi.fn> };
  let mockRouter: { navigate: ReturnType<typeof vi.fn> };

  const sampleResponse: LoginResponse = {
    accessToken: 'valid-jwt-token',
    tokenType: 'Bearer',
    expiresIn: 3600,
    user: {
      id: 'usr-10',
      username: 'netguard-op',
    },
  };

  beforeEach(() => {
    localStorage.clear();

    mockApiService = {
      login: vi.fn().mockReturnValue(of(sampleResponse)),
    };

    mockRouter = {
      navigate: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        AuthFacade,
        { provide: AuthApiService, useValue: mockApiService },
        { provide: Router, useValue: mockRouter },
      ],
    });

    facade = TestBed.inject(AuthFacade);
  });

  afterEach(() => {
    localStorage.clear();
    TestBed.resetTestingModule();
  });

  it('should initialize unauthenticated when storage is empty', () => {
    expect(facade.isAuthenticated()).toBe(false);
    expect(facade.token()).toBeNull();
    expect(facade.currentUser()).toBeNull();
  });

  it('should successfully log in and persist user session', () => {
    facade.login({ username: 'netguard-op', password: 'secretPassword' }).subscribe();

    expect(mockApiService.login).toHaveBeenCalledWith({
      username: 'netguard-op',
      password: 'secretPassword',
    });
    expect(facade.isAuthenticated()).toBe(true);
    expect(facade.token()).toBe('valid-jwt-token');
    expect(facade.currentUser()?.username).toBe('netguard-op');
    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBe('valid-jwt-token');
  });

  it('should handle 401 login error with friendly message', () => {
    mockApiService.login.mockReturnValue(
      throwError(() => ({ status: 401, error: { message: 'Invalid credentials' } }))
    );

    facade.login({ username: 'wrong', password: 'wrong' }).subscribe({
      error: (error: unknown) => {
        expect(error).toMatchObject({ status: 401 });
      },
    });

    expect(facade.isAuthenticated()).toBe(false);
    expect(facade.token()).toBeNull();
    expect(facade.error()).toContain('Credenciales inválidas');
  });

  it('should log out, clear storage, and redirect to /login', () => {
    facade.login({ username: 'netguard-op', password: 'secretPassword' }).subscribe();
    expect(facade.isAuthenticated()).toBe(true);

    facade.logout();

    expect(facade.isAuthenticated()).toBe(false);
    expect(facade.token()).toBeNull();
    expect(facade.currentUser()).toBeNull();
    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBeNull();
    expect(mockRouter.navigate).toHaveBeenCalledWith(['/login']);
  });

  it('should restore session from localStorage on initialization', () => {
    localStorage.setItem(AUTH_TOKEN_KEY, 'stored-jwt-token');
    localStorage.setItem(
      AUTH_USER_KEY,
      JSON.stringify({ id: 'stored-usr', username: 'stored-op' })
    );

    const newFacade = TestBed.inject(AuthFacade);
    newFacade.restoreSession();

    expect(newFacade.isAuthenticated()).toBe(true);
    expect(newFacade.token()).toBe('stored-jwt-token');
    expect(newFacade.currentUser()?.username).toBe('stored-op');
  });
});
