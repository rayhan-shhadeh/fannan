import type { LogLevel } from '@nestjs/common';

const logLevels = ['fatal', 'error', 'warn', 'log', 'debug', 'verbose'] as const;
const logLevelIndex = { error: 1, warn: 2, info: 3, debug: 4 } as const;

export const API_CONFIG = Symbol('API_CONFIG');

export interface ApiConfig {
  port: number;
  databaseUrl: string;
  logLevels: LogLevel[];
  corsOrigins: string[];
  swaggerEnabled: boolean;
}

export class ConfigError extends Error {}

function invalid(name: string): never {
  throw new ConfigError(`Invalid or missing configuration: ${name}`);
}

export function readConfig(env: NodeJS.ProcessEnv): ApiConfig {
  const nodeEnv = env.NODE_ENV;
  if (nodeEnv !== 'development' && nodeEnv !== 'test' && nodeEnv !== 'production') {
    invalid('NODE_ENV');
  }

  const port = Number(env.PORT ?? '3000');
  if (!Number.isInteger(port) || port < 1 || port > 65535) invalid('PORT');

  const databaseUrl = env.DATABASE_URL?.trim();
  const parsedUrl = databaseUrl && URL.canParse(databaseUrl) ? new URL(databaseUrl) : null;
  if (!databaseUrl || !parsedUrl || !['postgresql:', 'postgres:'].includes(parsedUrl.protocol)
    || !parsedUrl.hostname || !parsedUrl.username || parsedUrl.pathname.length < 2
    || parsedUrl.hash) {
    invalid('DATABASE_URL');
  }

  const logLevel = env.LOG_LEVEL ?? 'info';
  if (logLevel !== 'error' && logLevel !== 'warn' && logLevel !== 'info' && logLevel !== 'debug') {
    invalid('LOG_LEVEL');
  }

  const corsOrigins = env.CORS_ALLOWED_ORIGINS?.split(',').map((origin) => origin.trim()).filter(Boolean) ?? [];
  for (const origin of corsOrigins) {
    const url = URL.canParse(origin) ? new URL(origin) : null;
    if (!url || !['https:', 'http:'].includes(url.protocol) || url.origin !== origin) {
      invalid('CORS_ALLOWED_ORIGINS');
    }
  }

  const swaggerEnabled = env.SWAGGER_ENABLED ?? 'false';
  if (swaggerEnabled !== 'true' && swaggerEnabled !== 'false') invalid('SWAGGER_ENABLED');

  return {
    port,
    databaseUrl,
    logLevels: logLevels.slice(0, logLevelIndex[logLevel] + 1),
    corsOrigins,
    swaggerEnabled: swaggerEnabled === 'true',
  };
}
