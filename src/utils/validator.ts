import { ClassConstructor, plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import { NextFunction, Request, Response } from 'express';
import { BadRequestException } from './exceptions';

export class Validator {
    private getErrors(errors: ValidationError[]): string[] {
        return errors.flatMap((error) => {
            if (error.constraints) {
                return Object.values(error.constraints);
            }
            if (error.children && error.children.length > 0) {
                return this.getErrors(error.children);
            }
            return [];
        });
    }

    validate<T extends object>(
        schema: ClassConstructor<T>,
        source: 'body' | 'query' | 'params' = 'body',
    ) {
        return async (request: Request, _response: Response, next: NextFunction) => {
            const instance = plainToInstance(schema, (request[source] ?? {}) as object);
            const errors = await validate(instance, {
                whitelist: true,
                forbidNonWhitelisted: true,
            });
            if (errors.length > 0) {
                throw new BadRequestException(this.getErrors(errors).join(', '));
            }
            // Class fields the client did not send can exist as own `undefined`
            // properties (define semantics). Drop them so updates never wipe fields.
            for (const key of Object.keys(instance)) {
                if ((instance as Record<string, unknown>)[key] === undefined) {
                    delete (instance as Record<string, unknown>)[key];
                }
            }
            if (source === 'body') {
                request.body = instance;
            } else if (source === 'query') {
                // Express 5 makes req.query a getter, so it can't be assigned. Shadow it
                // with the validated, type-converted instance.
                Object.defineProperty(request, 'query', {
                    value: instance,
                    writable: true,
                    configurable: true,
                    enumerable: true,
                });
            }
            next();
        };
    }
}
