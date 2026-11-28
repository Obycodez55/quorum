import { Router } from 'express';
import HealthRoutes from './modules/health/health.routes';
import DocsRoutes from './modules/docs/docs.routes';
import OrganizationRoutes from './modules/organization/organization.routes';
import { NotFoundException } from './utils/exceptions';
import AuthRoutes from './modules/auth/auth.routes';
import VotingSessionRoutes from './modules/voting-session/voting-session.routes';

const router = Router();

router.use('/health', HealthRoutes);
router.use(DocsRoutes);

router.use('/organizations', OrganizationRoutes);
router.use('/auth', AuthRoutes);
router.use('/voting-sessions', VotingSessionRoutes);
router.use(() => {
    throw new NotFoundException('Not Found');
});

export default router;
