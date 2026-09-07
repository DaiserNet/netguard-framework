import { InjectionToken } from '@angular/core';

export interface ApiConfig {
  readonly restBaseUrl: string;
  readonly wsUrl: string;
}

export const DEFAULT_API_CONFIG: ApiConfig = {
  restBaseUrl: 'http://localhost:3000/api/v1',
  wsUrl: 'ws://localhost:3000/ws',
};

export const API_CONFIG = new InjectionToken<ApiConfig>('API_CONFIG', {
  providedIn: 'root',
  factory: () => DEFAULT_API_CONFIG,
});
