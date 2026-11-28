import { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { ResponseDto, ResponseStatus } from '../dtos/response.dto';
import { HttpStatus } from './http-enum';
import { BaseException } from './exceptions';

/** The `type` that body-parser puts on the errors it throws. */
function bodyParserErrorType(error: unknown): string | undefined {
    if (typeof error !== 'object' || error === null || !('type' in error)) return undefined;
    return typeof error.type === 'string' ? error.type : undefined;
}

function reply(response: Response, status: number, message: string, data?: unknown) {
    return response.status(status).send(new ResponseDto(ResponseStatus.ERROR, message, data));
}

function errorHandler(error: unknown, request: Request, response: Response, _next: NextFunction) {
    if (error instanceof BaseException) {
        const status = error.status || HttpStatus.INTERNAL_SERVER_ERROR;
        if (status < 500) {
            return reply(response, status, error.message, { reason: error.reason });
        }
        // A deliberate 5xx is still a failure someone will report: log it and hand back the id.
        request.log.error({ err: error }, 'Server error');
        return reply(response, status, error.message, {
            reason: error.reason,
            requestId: request.id,
        });
    }

    if (error instanceof mongoose.Error.CastError) {
        return reply(response, HttpStatus.BAD_REQUEST, 'Invalid id');
    }

    const bodyErrorType = bodyParserErrorType(error);
    if (bodyErrorType === 'entity.parse.failed') {
        return reply(response, HttpStatus.BAD_REQUEST, 'Malformed JSON body');
    }
    if (bodyErrorType === 'entity.too.large') {
        return reply(response, HttpStatus.PAYLOAD_TOO_LARGE, 'Request body too large');
    }

    // Unknown errors (Mongo, programming bugs, ...) are logged but never sent to the client.
    request.log.error({ err: error }, 'Unhandled error');
    return reply(response, HttpStatus.INTERNAL_SERVER_ERROR, 'Something went wrong', {
        requestId: request.id,
    });
}

export default errorHandler;
