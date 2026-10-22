import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { WsAdapter } from '@nestjs/platform-ws';
import { AppModule } from './app.module';
import { Environment, parseOrigins } from './config/environment';

/**
 * Función de arranque del servidor Backend (Bootstrap).
 * Configura prefijos globales, pipeline de validación, CORS y adaptadores de WebSockets.
 */
async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService<Environment, true>);
  const origins = parseOrigins(config.get('CORS_ORIGINS', { infer: true }));

  // Adaptador para soportar conexiones WebSockets en tiempo real (HU-015)
  app.useWebSocketAdapter(new WsAdapter(app));

  // Prefijo global estandarizado para toda la API REST
  app.setGlobalPrefix('api/v1');

  // Pipeline de validación global con class-validator (rechaza campos no permitidos)
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // Habilitación de CORS para el Frontend Angular
  app.enableCors({ origin: origins, credentials: false });

  // Escucha señales del sistema operativo (SIGTERM, SIGINT) para apagado limpio
  app.enableShutdownHooks();

  const host = config.get('HOST', { infer: true });
  const port = config.get('PORT', { infer: true });

  await app.listen(port, host);
  Logger.log(`🚀 NetGuard Backend escuchando en http://${host}:${port}/api/v1`, 'Bootstrap');
  Logger.log(`🩺 Health check disponible en http://${host}:${port}/api/v1/health`, 'Bootstrap');
}

void bootstrap().catch((err: unknown) => {
  Logger.error('Fallo en el arranque del Backend:', err instanceof Error ? err.stack : err, 'Bootstrap');
  process.exitCode = 1;
});
