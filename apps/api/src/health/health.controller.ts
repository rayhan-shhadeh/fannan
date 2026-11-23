import { Controller, Get, Optional, ServiceUnavailableException } from '@nestjs/common';
import { ApiOkResponse, ApiProperty, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../database/prisma.service.js';
import { ApiErrorEnvelope } from '../http/api-error.js';
import { IdentityRateLimiter } from '../identity/rate-limiter.js';

class HealthResponse {
  @ApiProperty({ type: String, enum: ['ok'] }) status!: 'ok';
}

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly limiter?: IdentityRateLimiter,
  ) {}

  @Get('live')
  @ApiOkResponse({ type: HealthResponse, description: 'API process is running.' })
  live(): HealthResponse {
    return { status: 'ok' };
  }

  @Get('ready')
  @ApiOkResponse({ type: HealthResponse, description: 'Required dependencies are available.' })
  @ApiServiceUnavailableResponse({ type: ApiErrorEnvelope, description: 'A required dependency is unavailable.' })
  async ready(): Promise<HealthResponse> {
    const [database, rateLimiter] = await Promise.all([this.prisma.isReady(), this.limiter?.isReady() ?? true]);
    if (!database || !rateLimiter) throw new ServiceUnavailableException();
    return { status: 'ok' };
  }
}
