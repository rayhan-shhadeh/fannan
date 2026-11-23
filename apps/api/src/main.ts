import 'reflect-metadata';
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule, configureHttp } from './app.js';
import { ConfigError, readConfig } from './config.js';

async function main(): Promise<void> {
  const config = readConfig(process.env);
  const logger = new ConsoleLogger({ json: true, logLevels: config.logLevels });
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config), {
    logger,
    abortOnError: false,
  });

  try {
    configureHttp(app, config, logger);
    app.enableShutdownHooks();
    await app.listen(config.port, '0.0.0.0');
  } catch (error) {
    await app.close();
    throw error;
  }
}

void main().catch((error: unknown) => {
  const logger = new ConsoleLogger({ json: true });
  const message = error instanceof ConfigError ? error.message : 'API startup failed';
  logger.error({ event: 'startup_failed', message }, 'Bootstrap');
  process.exitCode = 1;
});
