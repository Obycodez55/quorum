import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import routes from './routes';
import errorHandler from './utils/error-handler';

/** Builds the Express app. No side effects: no database connection, no `listen`. */
export function createApp(): express.Express {
    const app = express();

    app.use(cors());
    app.use(helmet());
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));
    app.use(cookieParser());
    app.use('/api', routes);

    app.use(errorHandler);

    return app;
}
