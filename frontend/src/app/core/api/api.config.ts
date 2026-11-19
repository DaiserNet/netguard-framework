import { InjectionToken, isDevMode } from '@angular/core';

export interface ApiConfig {
  readonly restBaseUrl: string;
  readonly wsUrl: string;
}

export const DEFAULT_API_CONFIG: ApiConfig = {
  restBaseUrl: 'http://localhost:3000/api/v1',
  wsUrl: 'ws://localhost:3000/ws',
};

export function resolveApiConfig(development: boolean, location: {protocol: string; host: string}): ApiConfig {
  return development ? DEFAULT_API_CONFIG : {
    restBaseUrl: '/api/v1',
    wsUrl: `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`,
  };
}

export const API_CONFIG = new InjectionToken<ApiConfig>('API_CONFIG', {
  providedIn: 'root',
  factory: () => typeof window === 'undefined' ? DEFAULT_API_CONFIG : resolveApiConfig(isDevMode(), window.location),
});
