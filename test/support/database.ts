import { afterAll, afterEach, beforeAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { memoryTransport } from '../../src/utils/email-transport';
import { resetRateLimits } from '../../src/utils/rate-limit';

/**
 * Gives the calling test file its own one-node in-memory replica set (so
 * transactions work), wipes every collection and the email outbox after each
 * test, and tears everything down at the end.
 */
export function useTestDatabase(): void {
    let replSet: MongoMemoryReplSet;

    beforeAll(async () => {
        replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
        await mongoose.connect(replSet.getUri());
        await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
    });

    afterEach(async () => {
        const collections = await mongoose.connection.db!.collections();
        await Promise.all(collections.map((collection) => collection.deleteMany({})));
        memoryTransport.clear();
        resetRateLimits();
    });

    afterAll(async () => {
        await mongoose.disconnect();
        await replSet?.stop();
    });
}
