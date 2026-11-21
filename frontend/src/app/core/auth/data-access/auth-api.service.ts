import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { API_CONFIG } from '../../api/api.config';
import { LoginRequest, LoginResponse } from '../models/auth.model';

@Injectable({
  providedIn: 'root',
})
export class AuthApiService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(API_CONFIG);

  login(credentials: LoginRequest): Observable<LoginResponse> {
    return this.http.post<LoginResponse>(
      `${this.config.restBaseUrl}/auth/login`,
      credentials
    ).pipe(map((response) => {
      const token = response.accessToken ?? response.access_token;
      if (!token) throw new Error('El servidor no devolvió un token de acceso.');
      return { ...response, accessToken: token, tokenType: response.tokenType ?? 'Bearer' };
    }));
  }
}
