import { Request, Response, Router } from 'express';
import OrganizationRoutes from './modules/organization/organization.routes';
import { NotFoundException } from './utils/exceptions';
import AuthRoutes from './modules/auth/auth.routes';

const router = Router();

router.get('/', (_req: Request, res: Response) => {
    res.send('Hello World');
});

router.use('/organizations', OrganizationRoutes);
router.use('/auth', AuthRoutes);
router.use(() => {
    throw new NotFoundException('Not Found');
});

export default router;
