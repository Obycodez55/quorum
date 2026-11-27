import { describe, expect, it } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../../../src/app';
import { useTestDatabase } from '../../support/database';

useTestDatabase();
const app = createApp();

describe('GET /api/health', () => {
    it('is 200 with db up while MongoDB is connected, and needs no auth', async () => {
        const res = await request(app).get('/api/health').expect(200);
        expect(res.body).toEqual({ status: 'success', message: 'OK', data: { db: 'up' } });
    });

    it('is 503 with db down when MongoDB is disconnected', async () => {
        const uri = mongoose.connection.getClient().options.hosts.map(String).join(',');
        await mongoose.disconnect();
        try {
            const res = await request(app).get('/api/health').expect(503);
            expect(res.body).toMatchObject({ status: 'error', data: { db: 'down' } });
        } finally {
            await mongoose.connect(`mongodb://${uri}/`);
        }
    });
});
