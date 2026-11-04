import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { WsAdapter } from '@nestjs/platform-ws';
import { AppModule } from './app.module';
import { Environment, parseOrigins } from './config/environment';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService<Environment, true>);
  const origins = parseOrigins(config.get('CORS_ORIGINS', { infer: true }));

  app.useWebSocketAdapter(new WsAdapter(app));
  app.setGlobalPrefix('api/v1');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.enableCors({ origin: origins, credentials: false });
  app.enableShutdownHooks();

  const host = config.get('HOST', { infer: true });
  const port = config.get('PORT', { infer: true });

  await app.listen(port, host);
  Logger.log(`NetGuard Backend escuchando en http://${host}:${port}/api/v1`, 'Bootstrap');
  Logger.log(`Health check disponible en http://${host}:${port}/api/v1/health`, 'Bootstrap');
}

void bootstrap().catch((err: unknown) => {
  Logger.error('Fallo en el arranque del Backend:', err instanceof Error ? err.stack : err, 'Bootstrap');
  process.exitCode = 1;
});
