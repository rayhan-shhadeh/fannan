import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOkResponse, ApiProperty, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../database/prisma.service.js';
import { ApiErrorEnvelope } from '../http/api-error.js';

class HealthResponse {
  @ApiProperty({ type: String, enum: ['ok'] }) status!: 'ok';
}

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('live')
  @ApiOkResponse({ type: HealthResponse, description: 'API process is running.' })
  live(): HealthResponse {
    return { status: 'ok' };
  }

  @Get('ready')
  @ApiOkResponse({ type: HealthResponse, description: 'API can connect to PostgreSQL.' })
  @ApiServiceUnavailableResponse({ type: ApiErrorEnvelope, description: 'PostgreSQL is unavailable.' })
  async ready(): Promise<HealthResponse> {
    if (!(await this.prisma.isReady())) throw new ServiceUnavailableException();
    return { status: 'ok' };
  }
}
