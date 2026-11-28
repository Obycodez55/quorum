import { Request, Response } from 'express';
import { ResponseDto, ResponseStatus } from '../../dtos/response.dto';
import { HttpStatus } from '../../utils/http-enum';
import { UnauthorizedException } from '../../utils/exceptions';
import { VotingSessionService } from './voting-session.service';
import {
    CreateVotingSessionDto,
    ListVotingSessionsQueryDto,
    ReplacePositionsDto,
    UpdateVotingSessionDto,
} from './voting-session.dto';

/** Every route sits behind AuthGuard.authorise(); this only narrows the type. */
function orgIdOf(req: Pick<Request, 'organization'>): string {
    if (!req.organization) {
        throw new UnauthorizedException('Not authenticated');
    }
    return req.organization.id;
}

export class VotingSessionController {
    constructor(private readonly votingSessionService: VotingSessionService) {}

    create = async (
        req: Request<Record<string, string>, unknown, CreateVotingSessionDto>,
        res: Response,
    ) => {
        const session = await this.votingSessionService.create(orgIdOf(req), req.body);
        res.status(HttpStatus.CREATED).send(
            new ResponseDto(ResponseStatus.SUCCESS, 'Voting session created successfully', session),
        );
    };

    // The query was replaced by the validated DTO instance (Validator, source 'query').
    list = async (
        req: Request<Record<string, string>, unknown, unknown, ListVotingSessionsQueryDto>,
        res: Response,
    ) => {
        const page = await this.votingSessionService.list(orgIdOf(req), req.query);
        res.status(HttpStatus.OK).send(
            new ResponseDto(ResponseStatus.SUCCESS, 'Voting sessions fetched successfully', page),
        );
    };

    get = async (req: Request<{ id: string }>, res: Response) => {
        const session = await this.votingSessionService.get(orgIdOf(req), req.params.id);
        res.status(HttpStatus.OK).send(
            new ResponseDto(ResponseStatus.SUCCESS, 'Voting session fetched successfully', session),
        );
    };

    update = async (
        req: Request<{ id: string }, unknown, UpdateVotingSessionDto>,
        res: Response,
    ) => {
        const session = await this.votingSessionService.update(
            orgIdOf(req),
            req.params.id,
            req.body,
        );
        res.status(HttpStatus.OK).send(
            new ResponseDto(ResponseStatus.SUCCESS, 'Voting session updated successfully', session),
        );
    };

    replacePositions = async (
        req: Request<{ id: string }, unknown, ReplacePositionsDto>,
        res: Response,
    ) => {
        const session = await this.votingSessionService.replacePositions(
            orgIdOf(req),
            req.params.id,
            req.body,
        );
        res.status(HttpStatus.OK).send(
            new ResponseDto(ResponseStatus.SUCCESS, 'Positions updated successfully', session),
        );
    };

    end = async (req: Request<{ id: string }>, res: Response) => {
        const session = await this.votingSessionService.end(orgIdOf(req), req.params.id);
        res.status(HttpStatus.OK).send(
            new ResponseDto(ResponseStatus.SUCCESS, 'Voting session ended successfully', session),
        );
    };

    delete = async (req: Request<{ id: string }>, res: Response) => {
        await this.votingSessionService.delete(orgIdOf(req), req.params.id);
        res.status(HttpStatus.NO_CONTENT).send();
    };
}
