import jwt from 'jsonwebtoken';
import config from '../config/config';
import { ForbiddenException, UnauthorizedException } from './exceptions';
import { NextFunction, Request, Response } from 'express';

export class AuthGuard {
    authorise = () => (request: Request, _response: Response, next: NextFunction) => {
        const token = (request.cookies as Record<string, string | undefined>)[config.cookieName];
        if (!token) {
            throw new UnauthorizedException('Not authenticated');
        }
        const { email, id } = this.validateToken(token);
        request.organization = { email, id };
        next();
    };

    /**
     * Lets a request through only when the `:organizationId` route param is the
     * signed-in organization (or the alias "me"). Must run after `authorise()`.
     */
    ownsOrganization = () => (request: Request, _response: Response, next: NextFunction) => {
        const { organizationId } = request.params;
        const self = request.organization;
        if (!self) {
            throw new UnauthorizedException('Not authenticated');
        }
        if (organizationId === 'me') {
            request.params.organizationId = self.id;
        } else if (organizationId !== self.id) {
            throw new ForbiddenException('You can only access your own organization');
        }
        next();
    };

    private validateToken(token: string) {
        try {
            return jwt.verify(token, config.jwtSecret) as { email: string; id: string };
        } catch {
            throw new UnauthorizedException('Invalid token');
        }
    }
}
