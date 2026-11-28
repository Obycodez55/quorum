import { readFileSync } from 'fs';
import path from 'path';
import { Router } from 'express';
import helmet from 'helmet';
import { parse } from 'yaml';
import config from '../../config/config';

/** `docs/openapi.yaml`: three levels up from this file in both `src/` and `dist/`. */
export const OPENAPI_PATH = path.join(__dirname, '../../../docs/openapi.yaml');

export function loadOpenApi(): Record<string, unknown> {
    return parse(readFileSync(OPENAPI_PATH, 'utf8')) as Record<string, unknown>;
}

const openApi = loadOpenApi();
const router = Router();

router.get('/openapi.json', (_req, res) => {
    res.json(openApi);
});

if (config.nodeEnv === 'development') {
    // Loaded only here, so production never runs Swagger UI.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const swaggerUi = require('swagger-ui-express') as typeof import('swagger-ui-express');
    router.use(
        '/docs',
        // Swagger UI's page sets inline styles and loads its bundled script; relax the
        // CSP for this development-only path and nowhere else.
        helmet({
            contentSecurityPolicy: { directives: { 'script-src': ["'self'", "'unsafe-inline'"] } },
        }),
        swaggerUi.serve,
        swaggerUi.setup(openApi),
    );
}

export default router;
