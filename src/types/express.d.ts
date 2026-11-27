declare global {
    namespace Express {
        interface Request {
            organization?: { id: string; email: string };
        }
    }
}

export {};
