import app from './app';
import config from './config/config';

const server = app.listen(config.port, () => {
    // eslint-disable-next-line no-console -- replaced by the pino logger (#6)
    console.log(`Server is running on port ${config.port}`);
});

export default server;
