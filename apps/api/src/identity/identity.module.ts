import { Module, type DynamicModule } from '@nestjs/common';
import { IdentityAccessGuard } from './access.guard.js';
import { AuthService } from './auth.service.js';
import { Credentials } from './credentials.js';
import { AuthController, UsersController } from './identity.controller.js';
import { IDENTITY_CONFIG, type IdentityConfig } from './policy.js';
import { IdentityRateLimiter } from './rate-limiter.js';
import { CredentialTransport } from './transport.js';

@Module({
  controllers: [AuthController, UsersController],
  providers: [AuthService, Credentials, CredentialTransport, IdentityRateLimiter, IdentityAccessGuard],
  exports: [AuthService, IdentityAccessGuard, IdentityRateLimiter],
})
export class IdentityModule {
  static register(config: IdentityConfig): DynamicModule {
    return { module: IdentityModule, global: true, providers: [{ provide: IDENTITY_CONFIG, useValue: config }] };
  }
}
