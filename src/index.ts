import { createApp } from './app';
import config from './config/config';
import { connectDB } from './config/db';

// Interim start-up; #5 replaces it with config validation and graceful shutdown.
void connectDB().then(() => {
    createApp().listen(config.port, () => {
        // eslint-disable-next-line no-console -- replaced by the pino logger (#6)
        console.log(`Server is running on port ${config.port}`);
    });
});
