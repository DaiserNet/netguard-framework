import { describe, expect, it } from 'vitest';
import { resolveApiConfig } from './api.config';

describe('resolveApiConfig', () => {
  it('mantiene las conexiones locales en desarrollo', () => {
    const config = resolveApiConfig(true, {
      protocol: 'http:',
      host: 'localhost:4200',
    });

    expect(config).toEqual({
      restBaseUrl: 'http://localhost:3000/api/v1',
      wsUrl: 'ws://localhost:3000/ws',
    });
  });

  it('usa el origen de la página en producción con HTTP', () => {
    const config = resolveApiConfig(false, {
      protocol: 'http:',
      host: 'localhost:8080',
    });

    expect(config).toEqual({
      restBaseUrl: '/api/v1',
      wsUrl: 'ws://localhost:8080/ws',
    });
  });

  it('usa WebSocket seguro en producción con HTTPS', () => {
    const config = resolveApiConfig(false, {
      protocol: 'https:',
      host: 'netguard.example',
    });

    expect(config).toEqual({
      restBaseUrl: '/api/v1',
      wsUrl: 'wss://netguard.example/ws',
    });
  });

  it('conserva un puerto explícito con HTTPS', () => {
    const config = resolveApiConfig(false, {
      protocol: 'https:',
      host: 'netguard.example:8443',
    });

    expect(config.wsUrl).toBe('wss://netguard.example:8443/ws');
  });
});