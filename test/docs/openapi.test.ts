import { describe, expect, it } from 'vitest';
import request from 'supertest';
import SwaggerParser from '@apidevtools/swagger-parser';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import type { Express } from 'express';
import { createApp } from '../../src/app';
import { loadOpenApi } from '../../src/modules/docs/docs.routes';
import { useTestDatabase } from '../support/database';
import { registerOrganization, signIn } from '../support/auth';
import { sessionBody } from '../support/voting-session';

useTestDatabase();
const app = createApp();

type Layer = {
    rawPath?: string;
    route?: { path: string; methods: Record<string, boolean> };
    handle: { stack?: Layer[] };
};

/** Every "METHOD /path" Express will answer under /api, with `:param` written `{param}`. */
function expressRoutes(app: Express): string[] {
    const routes: string[] = [];
    const walk = (stack: Layer[], prefix: string) => {
        for (const layer of stack) {
            if (layer.route) {
                const full = (prefix + layer.route.path).replace(/\/$/, '') || '/';
                for (const method of Object.keys(layer.route.methods)) {
                    routes.push(`${method.toUpperCase()} ${full.replace(/:(\w+)/g, '{$1}')}`);
                }
            } else if (layer.handle.stack) {
                const mount =
                    typeof layer.rawPath === 'string' && layer.rawPath !== '/' ? layer.rawPath : '';
                walk(layer.handle.stack, prefix + mount);
            }
        }
    };
    walk((app as unknown as { router: { stack: Layer[] } }).router.stack, '');
    return routes
        .filter((route) => route.split(' ')[1].startsWith('/api/'))
        .map((route) => route.replace(' /api/', ' /'))
        .sort();
}

function specRoutes(spec: Record<string, unknown>): string[] {
    const paths = spec.paths as Record<string, Record<string, unknown>>;
    const methods = ['get', 'post', 'put', 'patch', 'delete'];
    return Object.entries(paths)
        .flatMap(([path, item]) =>
            Object.keys(item)
                .filter((key) => methods.includes(key))
                .map((method) => `${method.toUpperCase()} ${path}`),
        )
        .sort();
}

describe('docs/openapi.yaml', () => {
    it('is a valid OpenAPI document', async () => {
        await expect(
            SwaggerParser.validate(structuredClone(loadOpenApi()) as never),
        ).resolves.toBeDefined();
    });

    it('lists exactly the routes the app serves', () => {
        expect(specRoutes(loadOpenApi())).toEqual(expressRoutes(app));
    });

    it('describes the responses the voting-session routes actually send', async () => {
        const spec = loadOpenApi();
        const ajv = new Ajv2020({ strict: false, allErrors: true });
        addFormats(ajv);
        ajv.addSchema({ $id: 'spec', ...spec });
        const check = (schema: string, body: unknown) => {
            const validate = ajv.getSchema(`spec#/components/schemas/${schema}`)!;
            expect(validate(body), JSON.stringify(validate.errors)).toBe(true);
        };

        await registerOrganization(app, 'a@example.org');
        const agent = await signIn(app, 'a@example.org');
        const created = await agent.post('/api/voting-sessions').send(sessionBody()).expect(201);
        check('VotingSessionResponse', created.body);
        const id = (created.body as { data: { _id: string } }).data._id;
        check(
            'VotingSessionPageResponse',
            (await agent.get('/api/voting-sessions').expect(200)).body,
        );
        check(
            'ErrorResponse',
            (await agent.get('/api/voting-sessions/0123456789abcdef01234567').expect(404)).body,
        );
        check(
            'VotingSessionResponse',
            (await agent.get(`/api/voting-sessions/${id}`).expect(200)).body,
        );
        check('CreateVotingSession', sessionBody());
    });

    it('describes the organization, auth and health responses', async () => {
        const spec = loadOpenApi();
        const ajv = new Ajv2020({ strict: false, allErrors: true });
        addFormats(ajv);
        ajv.addSchema({ $id: 'spec', ...spec });
        const check = (schema: string, body: unknown) => {
            const validate = ajv.getSchema(`spec#/components/schemas/${schema}`)!;
            expect(validate(body), JSON.stringify(validate.errors)).toBe(true);
        };

        check('HealthResponse', (await request(app).get('/api/health')).body);
        check(
            'OrganizationResponse',
            (
                await request(app)
                    .post('/api/organizations')
                    .send({ name: 'Union', email: 'u@example.org' })
                    .expect(201)
            ).body,
        );
        check(
            'ErrorResponse',
            (await request(app).post('/api/organizations').send({}).expect(400)).body,
        );
        check(
            'MessageResponse',
            (
                await request(app)
                    .post('/api/auth/login')
                    .send({ email: 'u@example.org' })
                    .expect(200)
            ).body,
        );
        check(
            'ErrorResponse',
            (
                await request(app)
                    .post('/api/auth/login')
                    .send({ email: 'u@example.org', code: '000000' })
                    .expect(401)
            ).body,
        );
        const agent = await signIn(app, 'u@example.org');
        check('OrganizationResponse', (await agent.get('/api/organizations/me').expect(200)).body);
        check('MessageResponse', (await agent.post('/api/auth/logout').expect(200)).body);
    });
});

describe('GET /api/openapi.json', () => {
    it('serves the document as JSON', async () => {
        const res = await request(app).get('/api/openapi.json').expect(200);
        expect(res.body).toEqual(loadOpenApi());
    });

    it('does not serve Swagger UI outside development', async () => {
        await request(app).get('/api/docs/').expect(404);
    });
});
