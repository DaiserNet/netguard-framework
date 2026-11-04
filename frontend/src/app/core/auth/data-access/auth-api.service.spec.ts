import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { API_CONFIG } from '../../api/api.config';
import { LoginRequest, LoginResponse } from '../models/auth.model';
import { AuthApiService } from './auth-api.service';

describe('AuthApiService', () => {
  let service: AuthApiService;
  let httpMock: HttpTestingController;

  const mockRequest: LoginRequest = {
    username: 'operator-1',
    password: 'SafePassword123!',
  };

  const mockResponse: LoginResponse = {
    accessToken: 'jwt-token-xyz',
    tokenType: 'Bearer',
    expiresIn: 3600,
    user: {
      id: 'usr-1',
      username: 'operator-1',
    },
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        AuthApiService,
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: API_CONFIG,
          useValue: {
            restBaseUrl: 'http://localhost:3000',
            wsUrl: 'ws://localhost:3000/ws',
          },
        },
      ],
    });

    service = TestBed.inject(AuthApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    TestBed.resetTestingModule();
  });

  it('should call POST /auth/login and return LoginResponse', () => {
    service.login(mockRequest).subscribe((response) => {
      expect(response).toEqual(mockResponse);
      expect(response.accessToken).toBe('jwt-token-xyz');
      expect(response.user.username).toBe('operator-1');
    });

    const req = httpMock.expectOne('http://localhost:3000/auth/login');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(mockRequest);
    req.flush(mockResponse);
  });
  it('normalizes the backend access_token and string lifetime', () => {
    service.login(mockRequest).subscribe(response => {
      expect(response.accessToken).toBe('new-jwt');
      expect(response.tokenType).toBe('Bearer');
      expect(response.expiresIn).toBe(28800);
    });
    httpMock.expectOne('http://localhost:3000/auth/login').flush({
      access_token: 'new-jwt', expiresIn: '8h', user: mockResponse.user,
    });
  });

});
