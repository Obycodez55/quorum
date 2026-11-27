import mongoose from 'mongoose';
import config from './config';

const SERVER_SELECTION_TIMEOUT_MS = 5_000;

/**
 * Connects Mongoose and checks the server is a replica set, which multi-document
 * transactions need. Throws instead of exiting so the caller owns the process.
 * No retry loop: if MongoDB is unreachable, start-up fails and the host restarts us.
 */
export async function connectDB(uri: string = config.mongoUri): Promise<void> {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS });
    const hello = (await mongoose.connection.db!.admin().command({ hello: 1 })) as {
        setName?: string;
    };
    if (!hello.setName) {
        await mongoose.disconnect();
        throw new Error(
            'MongoDB is not running as a replica set, so transactions are unavailable. ' +
                'Start the local one with `pnpm db:up`, or add ?replicaSet=<name> to MONGO_URI.',
        );
    }
}

export async function disconnectDB(): Promise<void> {
    await mongoose.disconnect();
}

export function isDBConnected(): boolean {
    return mongoose.connection.readyState === mongoose.ConnectionStates.connected;
}
