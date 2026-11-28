import { Router } from 'express';
import HealthRoutes from './modules/health/health.routes';
import OrganizationRoutes from './modules/organization/organization.routes';
import { NotFoundException } from './utils/exceptions';
import AuthRoutes from './modules/auth/auth.routes';

const router = Router();

router.use('/health', HealthRoutes);

router.use('/organizations', OrganizationRoutes);
router.use('/auth', AuthRoutes);
router.use(() => {
    throw new NotFoundException('Not Found');
});

export default router;
