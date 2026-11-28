import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { BadRequestException } from './exceptions';

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;

/**
 * Rejects route params that are not 24-character hex ObjectIds, so a malformed
 * id answers 400 instead of failing inside Mongoose. Put it after any guard that
 * resolves aliases such as "me" in the same param.
 */
export function validateObjectId(...names: string[]): RequestHandler {
    return (request: Request, _response: Response, next: NextFunction) => {
        for (const name of names) {
            const value = request.params[name];
            if (typeof value !== 'string' || !OBJECT_ID.test(value)) {
                throw new BadRequestException(`Invalid ${name}`);
            }
        }
        next();
    };
}
