import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthFacade } from '../facades/auth.facade';
import { authInterceptor } from './auth.interceptor';

describe('authInterceptor', () => {
  let httpClient: HttpClient;
  let httpMock: HttpTestingController;
  let mockAuthFacade: {
    isDemo: ReturnType<typeof vi.fn>;
    token: ReturnType<typeof vi.fn>;
    logout: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mockAuthFacade = {
      isDemo: vi.fn().mockReturnValue(false),
      token: vi.fn().mockReturnValue('test-token-123'),
      logout: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthFacade, useValue: mockAuthFacade },
      ],
    });

    httpClient = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    TestBed.resetTestingModule();
  });

  it('should attach Authorization Bearer header to protected requests', () => {
    httpClient.get('/api/v1/nodes').subscribe();

    const req = httpMock.expectOne('/api/v1/nodes');
    expect(req.request.headers.get('Authorization')).toBe('Bearer test-token-123');
    req.flush([]);
  });

  it('should not attach Authorization header to /auth/login request', () => {
    httpClient.post('/api/v1/auth/login', {}).subscribe();

    const req = httpMock.expectOne('/api/v1/auth/login');
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({});
  });

  it('should call authFacade.logout when a protected request returns 401', () => {
    httpClient.get('/api/v1/audits').subscribe({
      error: (error: unknown) => {
        expect(error).toMatchObject({ status: 401 });
      },
    });

    const req = httpMock.expectOne('/api/v1/audits');
    req.flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });

    expect(mockAuthFacade.logout).toHaveBeenCalled();
  });

  it('should not call authFacade.logout when /auth/login returns 401', () => {
    httpClient.post('/api/v1/auth/login', {}).subscribe({
      error: (error: unknown) => {
        expect(error).toMatchObject({ status: 401 });
      },
    });

    const req = httpMock.expectOne('/api/v1/auth/login');
    req.flush('Invalid credentials', { status: 401, statusText: 'Unauthorized' });

    expect(mockAuthFacade.logout).not.toHaveBeenCalled();
  });
  it.each(['https://external.example/api/v1/nodes', '//external.example/api/v1/nodes'])('does not send the token to external services: %s', (url) => {
    httpClient.get(url).subscribe();
    const req = httpMock.expectOne(url);
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush([]);
  });

});
