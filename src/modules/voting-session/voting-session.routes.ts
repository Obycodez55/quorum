import { Router } from 'express';
import { AuthGuard } from '../../utils/auth-guard';
import { Validator } from '../../utils/validator';
import { validateObjectId } from '../../utils/validate-object-id';
import { rateLimit } from '../../utils/rate-limit';
import { VotingSessionController } from './voting-session.controller';
import { VotingSessionService } from './voting-session.service';
import {
    CreateVotingSessionDto,
    ListVotingSessionsQueryDto,
    ReplacePositionsDto,
    UpdateVotingSessionDto,
} from './voting-session.dto';

const router = Router();
const votingSessionService = new VotingSessionService();
const votingSessionController = new VotingSessionController(votingSessionService);
const validator = new Validator();
const authGuard = new AuthGuard();

const WRITE_WINDOW_MS = 15 * 60 * 1000;
const WRITE_LIMIT = 60;

// One budget for every write, per organization rather than per IP: it bounds how
// fast one account can mint sessions or churn a ballot.
const writeLimiter = rateLimit({
    windowMs: WRITE_WINDOW_MS,
    limit: WRITE_LIMIT,
    key: (req) => req.organization!.id,
});

router.use(authGuard.authorise());

router.post(
    '/',
    writeLimiter,
    validator.validate(CreateVotingSessionDto),
    votingSessionController.create,
);
router.get(
    '/',
    validator.validate(ListVotingSessionsQueryDto, 'query'),
    votingSessionController.list,
);
router.get('/:id', validateObjectId('id'), votingSessionController.get);
router.patch(
    '/:id',
    writeLimiter,
    validateObjectId('id'),
    validator.validate(UpdateVotingSessionDto),
    votingSessionController.update,
);
router.put(
    '/:id/positions',
    writeLimiter,
    validateObjectId('id'),
    validator.validate(ReplacePositionsDto),
    votingSessionController.replacePositions,
);
router.delete('/:id', writeLimiter, validateObjectId('id'), votingSessionController.delete);
router.post('/:id/end', writeLimiter, validateObjectId('id'), votingSessionController.end);

export default router;
