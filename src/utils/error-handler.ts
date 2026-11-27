import { NextFunction, Request, Response } from 'express';
import { ResponseDto, ResponseStatus } from '../dtos/response.dto';
import { HttpStatus } from './http-enum';
import { BaseException } from './exceptions';

function errorHandler(error: unknown, _request: Request, response: Response, _next: NextFunction) {
    if (error instanceof BaseException) {
        const status = error.status || HttpStatus.INTERNAL_SERVER_ERROR;
        return response
            .status(status)
            .send(new ResponseDto(ResponseStatus.ERROR, error.message, { reason: error.reason }));
    }

    // Unknown errors (Mongo, programming bugs, ...) are logged but never sent to the client.
    // eslint-disable-next-line no-console -- replaced by the pino logger (#6)
    console.error(error);
    return response
        .status(HttpStatus.INTERNAL_SERVER_ERROR)
        .send(new ResponseDto(ResponseStatus.ERROR, 'Something went wrong'));
}

export default errorHandler;
