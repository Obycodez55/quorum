import mongoose from 'mongoose';
import config from './config';

export const connectDB = async () => {
    try {
        await mongoose.connect(config.mongoUri);
        // eslint-disable-next-line no-console -- replaced by the pino logger (#6)
        console.log('Connected to MongoDB');
    } catch (error) {
        // eslint-disable-next-line no-console -- replaced by the pino logger (#6)
        console.error('Error connecting to MongoDB', error);
        process.exit(1);
    }
};
