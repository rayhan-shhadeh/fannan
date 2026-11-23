import 'reflect-metadata';
import { Module, ValidationPipe, type DynamicModule, type LoggerService } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { API_CONFIG, type ApiConfig } from './config.js';
import { PrismaService } from './database/prisma.service.js';
import { HealthController } from './health/health.controller.js';
import { ApiErrorFilter, invalidRequest } from './http/api-error.js';
import { requestContext } from './http/request-context.js';

@Module({ controllers: [HealthController], providers: [PrismaService] })
export class AppModule {
  static register(config: ApiConfig): DynamicModule {
    return {
      module: AppModule,
      providers: [{ provide: API_CONFIG, useValue: config }],
    };
  }
}

export function configureHttp(app: NestExpressApplication, config: ApiConfig, logger: LoggerService): void {
  app.disable('x-powered-by');
  app.use(requestContext(logger));
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new ApiErrorFilter());
  app.useGlobalPipes(new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    forbidUnknownValues: true,
    validationError: { target: false, value: false },
    exceptionFactory: invalidRequest,
  }));

  if (config.corsOrigins.length > 0) {
    app.enableCors({
      origin: config.corsOrigins,
      exposedHeaders: ['X-Request-Id', 'Retry-After'],
    });
  }

  if (config.swaggerEnabled) {
    const openApi = new DocumentBuilder().setTitle('FANNAN API').setVersion('1').build();
    SwaggerModule.setup('api/v1/docs', app, () => SwaggerModule.createDocument(app, openApi), {
      jsonDocumentUrl: 'api/v1/docs-json',
      raw: ['json'],
    });
  }
}
