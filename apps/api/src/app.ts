import 'reflect-metadata';
import { Module, ValidationPipe, type DynamicModule, type LoggerService } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { API_CONFIG, type ApiConfig } from './config.js';
import { PrismaService } from './database/prisma.service.js';
import { HealthController } from './health/health.controller.js';
import { ApiErrorFilter, invalidRequest } from './http/api-error.js';
import { requestContext } from './http/request-context.js';
import { IdentityModule } from './identity/identity.module.js';
import type { IdentityConfig } from './identity/policy.js';
import { ArtistModule } from './artist/artist.module.js';
import type { EvidenceSettings } from './artist/evidence-infrastructure.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { CartModule } from './cart/cart.module.js';
import { CommerceModule } from './commerce/commerce.module.js';

@Module({})
class DatabaseModule {
  static register(config: ApiConfig): DynamicModule {
    return {
      module: DatabaseModule,
      global: true,
      providers: [{ provide: API_CONFIG, useValue: config }, PrismaService],
      exports: [PrismaService],
    };
  }
}

@Module({ controllers: [HealthController] })
export class AppModule {
  static register(config: ApiConfig, identity?: IdentityConfig, evidence: EvidenceSettings | null = null): DynamicModule {
    const imports = [DatabaseModule.register(config)];
    if (identity) imports.push(IdentityModule.register(identity), ArtistModule.register(evidence));
    const modules = [...imports, ...(identity ? [CatalogModule, CartModule, CommerceModule] : [])];
    return { module: AppModule, imports: modules };
  }
}

export function configureHttp(
  app: NestExpressApplication, config: ApiConfig, logger: LoggerService, identity?: IdentityConfig,
): void {
  app.disable('x-powered-by');
  if (identity?.trustedProxies.length) app.set('trust proxy', identity.trustedProxies);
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
      exposedHeaders: ['X-Request-Id', 'Retry-After', 'ETag', 'Location'],
    });
  }

  if (config.swaggerEnabled) {
    const builder = new DocumentBuilder().setTitle('FANNAN API').setVersion('1');
    if (identity) builder.addBearerAuth();
    const openApi = builder.build();
    SwaggerModule.setup('api/v1/docs', app, () => SwaggerModule.createDocument(app, openApi), {
      jsonDocumentUrl: 'api/v1/docs-json',
      raw: ['json'],
    });
  }
}
