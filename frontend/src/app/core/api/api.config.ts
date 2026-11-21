import { InjectionToken, isDevMode } from '@angular/core';

export interface ApiConfig {
  readonly restBaseUrl: string;
  readonly wsUrl: string;
}

export const DEFAULT_API_CONFIG: ApiConfig = {
  restBaseUrl: 'http://localhost:3000/api/v1',
  wsUrl: 'ws://localhost:3000/ws',
};

export function resolveApiConfig(
  devMode: boolean = isDevMode(),
  loc: Pick<Location, 'protocol' | 'host'> | null = typeof window !== 'undefined'
    ? window.location
    : null
): ApiConfig {
  void devMode;
  if (!loc) {
    return DEFAULT_API_CONFIG;
  }

  const wsProtocol = loc.protocol === 'https:' ? 'wss:' : 'ws:';
  return {
    restBaseUrl: '/api/v1',
    wsUrl: `${wsProtocol}//${loc.host}/ws`,
  };
}

export const API_CONFIG = new InjectionToken<ApiConfig>('API_CONFIG', {
  providedIn: 'root',
  factory: () => resolveApiConfig(),
});
