import { Request, Response } from 'express';
import { ResponseDto, ResponseStatus } from '../../dtos/response.dto';
import { HttpStatus } from '../../utils/http-enum';
import { isDBConnected } from '../../config/db';

export class HealthController {
    /** 200 while MongoDB is connected, 503 otherwise. For load balancers and uptime checks. */
    check = (_req: Request, res: Response) => {
        if (isDBConnected()) {
            return res
                .status(HttpStatus.OK)
                .send(new ResponseDto(ResponseStatus.SUCCESS, 'OK', { db: 'up' }));
        }
        return res
            .status(HttpStatus.SERVICE_UNAVAILABLE)
            .send(new ResponseDto(ResponseStatus.ERROR, 'Database unavailable', { db: 'down' }));
    };
}
