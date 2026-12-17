import {
  Catch, HttpException, HttpStatus, UnprocessableEntityException,
  type ArgumentsHost, type ExceptionFilter, type ValidationError,
} from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import type { Response } from 'express';

class ErrorDetail {
  @ApiProperty({ type: String }) field!: string;
  @ApiProperty({ type: String }) reason!: string;
}

class ErrorBody {
  @ApiProperty({ type: String }) code!: string;
  @ApiProperty({ type: String }) message!: string;
  @ApiProperty({ type: [ErrorDetail] }) details!: ErrorDetail[];
  @ApiProperty({ type: String }) requestId!: string;
}

export class ApiErrorEnvelope {
  @ApiProperty({ type: ErrorBody }) error!: ErrorBody;
}

const errors: Record<number, readonly [string, string]> = {
  400: ['INVALID_REQUEST', 'Request is invalid'],
  401: ['UNAUTHENTICATED', 'Authentication is required'],
  403: ['FORBIDDEN', 'Access is forbidden'],
  404: ['NOT_FOUND', 'Resource not found'],
  405: ['METHOD_NOT_ALLOWED', 'Method is not allowed'],
  409: ['CONFLICT', 'Request conflicts with current state'],
  410: ['GONE', 'Resource is no longer available'],
  413: ['PAYLOAD_TOO_LARGE', 'Request body is too large'],
  415: ['UNSUPPORTED_MEDIA_TYPE', 'Media type is not supported'],
  422: ['VALIDATION_ERROR', 'Request is invalid'],
  429: ['RATE_LIMITED', 'Too many requests'],
  500: ['INTERNAL_ERROR', 'An internal error occurred'],
  502: ['PROVIDER_ERROR', 'A provider could not complete the request'],
  503: ['TEMPORARILY_UNAVAILABLE', 'Service is temporarily unavailable'],
  504: ['GATEWAY_TIMEOUT', 'A dependency timed out'],
};

class RequestValidationException extends UnprocessableEntityException {
  constructor(readonly details: ErrorDetail[]) {
    super();
  }
}

export class ApiProblem extends HttpException {
  constructor(status: number, readonly code: string, readonly safeMessage: string, readonly retryAfter?: number) {
    super(safeMessage, status);
  }
}

const validationReasons: Record<string, string> = {
  isEmail: 'invalid_format',
  whitelistValidation: 'unknown_field',
};

function validationDetails(errors: ValidationError[], parent = ''): ErrorDetail[] {
  return errors.flatMap((error) => {
    const field = parent ? `${parent}.${error.property}` : error.property;
    const own = Object.keys(error.constraints ?? {}).map((key) => ({
      field,
      reason: validationReasons[key] ?? 'invalid_value',
    }));
    return [...own, ...validationDetails(error.children ?? [], field)];
  });
}

export function invalidRequest(errors: ValidationError[]): HttpException {
  return new RequestValidationException(validationDetails(errors));
}

@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    if (response.headersSent) {
      response.end();
      return;
    }

    const status = exception instanceof HttpException
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;
    const [code, message] = exception instanceof ApiProblem
      ? [exception.code, exception.safeMessage]
      : (errors[status] ?? ['HTTP_ERROR', 'Request failed']);
    const requestId = response.getHeader('X-Request-Id');

    if ((status === 429 || status === 503) && !response.hasHeader('Retry-After')) {
      response.setHeader('Retry-After', String(exception instanceof ApiProblem ? exception.retryAfter ?? 1 : 1));
    }

    const body: ApiErrorEnvelope = {
      error: {
        code,
        message,
        details: exception instanceof RequestValidationException ? exception.details : [],
        requestId: String(requestId),
      },
    };
    response.status(status).json(body);
  }
}
