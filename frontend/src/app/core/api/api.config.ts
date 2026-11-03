import { DOCUMENT, inject, InjectionToken, isDevMode } from '@angular/core';

export interface ApiConfig {
  readonly restBaseUrl: string;
  readonly wsUrl: string;
}

export const DEFAULT_API_CONFIG: ApiConfig = {
  restBaseUrl: 'http://localhost:3000/api/v1',
  wsUrl: 'ws://localhost:3000/ws',
};

export function resolveApiConfig(
  development: boolean,
  location: Pick<Location, 'protocol' | 'host'>,
): ApiConfig {
  if (development) {
    return DEFAULT_API_CONFIG;
  }

  const wsProtocol = location.protocol === 'https:' ? 'wss:' : 'ws:';

  return {
    restBaseUrl: '/api/v1',
    wsUrl: `${wsProtocol}//${location.host}/ws`,
  };
}

export const API_CONFIG = new InjectionToken<ApiConfig>('API_CONFIG', {
  providedIn: 'root',
  factory: () =>
    resolveApiConfig(isDevMode(), inject(DOCUMENT).location),
});