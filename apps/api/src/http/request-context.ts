import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import type { LoggerService } from '@nestjs/common';
import type { RequestHandler } from 'express';

const requestIdPattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

export function requestContext(logger: LoggerService): RequestHandler {
  return (request, response, next) => {
    const supplied = request.get('X-Request-Id');
    const requestId = supplied && requestIdPattern.test(supplied) ? supplied : randomUUID();
    const startedAt = performance.now();
    response.setHeader('X-Request-Id', requestId);

    response.once('finish', () => {
      const entry = {
        event: 'http_request',
        requestId,
        method: request.method,
        status: response.statusCode,
        durationMs: Math.round(performance.now() - startedAt),
      };
      if (response.statusCode >= 500) logger.error(entry, 'HTTP');
      else logger.log(entry, 'HTTP');
    });

    next();
  };
}
