import 'reflect-metadata';
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule, configureHttp } from './app.js';
import { ConfigError, readConfig } from './config.js';
import { readIdentityConfig } from './identity/policy.js';
import { readEvidenceSettings } from './artist/evidence-infrastructure.js';

async function main(): Promise<void> {
  const config = readConfig(process.env);
  const identity = readIdentityConfig(process.env, config.corsOrigins);
  const evidence = readEvidenceSettings(process.env);
  const logger = new ConsoleLogger({ json: true, logLevels: config.logLevels });
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config, identity, evidence), {
    logger,
    abortOnError: false,
  });

  try {
    configureHttp(app, config, logger, identity);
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
