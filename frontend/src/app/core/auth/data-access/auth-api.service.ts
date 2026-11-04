import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable, map } from 'rxjs';
import { API_CONFIG } from '../../api/api.config';
import { LoginRequest, LoginResponse } from '../models/auth.model';

@Injectable({
  providedIn: 'root',
})
export class AuthApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(API_CONFIG);

  private durationSeconds(value: string): number {
    const match = /^(\d+)([smhd]?)$/.exec(value);
    if (!match) throw new Error('Invalid token lifetime');
    const factors: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
    return Number(match[1]) * (factors[match[2]] ?? 1);
  }

  login(credentials: LoginRequest): Observable<LoginResponse> {
    return this.http.post<Omit<LoginResponse, 'accessToken' | 'expiresIn' | 'tokenType'> & { accessToken?: string; access_token?: string; expiresIn: number | string; tokenType?: string }>(
      `${this.config.restBaseUrl}/auth/login`,
      credentials
    ).pipe(map(response => ({
      ...response,
      accessToken: response.accessToken ?? response.access_token ?? '',
      tokenType: response.tokenType ?? 'Bearer',
      expiresIn: typeof response.expiresIn === 'number' ? response.expiresIn : this.durationSeconds(response.expiresIn),
    })));
  }
}
