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
            // Handle nested errors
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
            if (source === 'body') {
                request.body = instance;
            }
            next();
        };
    }
}
