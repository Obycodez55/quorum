import { randomUUID } from 'crypto';
import type { RequestHandler } from 'express';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';

export const REQUEST_ID_HEADER = 'X-Request-Id';
const VALID_REQUEST_ID = /^[A-Za-z0-9_-]{1,64}$/;
const HEALTH_PATH = '/api/health';

/** Keeps a caller-supplied id only if it is short and plain, so it is safe to log and echo. */
export function resolveRequestId(incoming: unknown): string {
    return typeof incoming === 'string' && VALID_REQUEST_ID.test(incoming)
        ? incoming
        : randomUUID();
}

function pathOf(url: string | undefined): string {
    return (url ?? '').split('?')[0];
}

/**
 * Assigns the request id (echoed in the response header) and logs one line per
 * request. Only method, path, status, timing and id are logged: no query string,
 * headers or bodies, so credentials cannot leak into logs.
 */
export function requestLogger(logger: Logger): RequestHandler {
    return pinoHttp({
        logger,
        genReqId: (request, response) => {
            const id = resolveRequestId(request.headers['x-request-id']);
            response.setHeader(REQUEST_ID_HEADER, id);
            return id;
        },
        customProps: (request) => ({ requestId: request.id }),
        customLogLevel: (request, response, error) => {
            if (error || response.statusCode >= 500) return 'error';
            if (pathOf(request.url) === HEALTH_PATH || pathOf(request.originalUrl) === HEALTH_PATH)
                return 'debug';
            if (response.statusCode >= 400) return 'warn';
            return 'info';
        },
        serializers: {
            req: (request: { method: string; url: string; originalUrl?: string }) => ({
                method: request.method,
                path: pathOf(request.originalUrl ?? request.url),
            }),
            res: (response: { statusCode: number }) => ({ statusCode: response.statusCode }),
        },
    });
}
