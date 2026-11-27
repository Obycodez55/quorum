import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import type { Logger } from 'pino';
import config from './config/config';
import routes from './routes';
import errorHandler from './utils/error-handler';
import defaultLogger from './utils/logger';
import { requestLogger } from './utils/request-logger';
import { createGlobalLimiter } from './utils/rate-limit';

const JSON_BODY_LIMIT = '100kb';
const CORS_MAX_AGE_SECONDS = 600;

/** Builds the Express app. No side effects: no database connection, no `listen`. */
export function createApp(options: { logger?: Logger } = {}): express.Express {
    const app = express();
    // How many proxies sit in front of us, so req.ip (and the rate limits keyed on it) is the client's.
    app.set('trust proxy', config.trustProxy);

    app.use(requestLogger(options.logger ?? defaultLogger));
    app.use(
        cors({
            // Unlisted origins get no CORS headers (the browser blocks them); no Origin means not a browser.
            origin: (origin, callback) =>
                callback(null, origin === undefined || config.corsOrigins.includes(origin)),
            credentials: true,
            methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
            allowedHeaders: ['Content-Type', 'X-Request-Id'],
            exposedHeaders: ['X-Request-Id', 'RateLimit-Policy', 'RateLimit', 'Retry-After'],
            maxAge: CORS_MAX_AGE_SECONDS,
        }),
    );
    app.use(helmet());
    app.use(express.json({ limit: JSON_BODY_LIMIT }));
    app.use(cookieParser());
    app.use('/api', createGlobalLimiter(), routes);

    app.use(errorHandler);

    return app;
}
