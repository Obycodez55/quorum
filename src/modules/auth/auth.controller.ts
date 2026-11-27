import { CookieOptions, Request, Response } from 'express';
import { OrganizationLoginDto } from './auth.dto';
import { AuthService } from './auth.service';
import config from '../../config/config';
import { ResponseDto, ResponseStatus } from '../../dtos/response.dto';
import { HttpStatus } from '../../utils/http-enum';

const COOKIES_OPTIONS: CookieOptions = {
    httpOnly: true,
    secure: config.nodeEnv === 'production',
    maxAge: config.jwtExpirationMs, // the cookie lives exactly as long as the JWT inside it
    sameSite: 'strict',
};

export class AuthController {
    constructor(private readonly authService: AuthService) {}

    login = async (
        req: Request<Record<string, string>, unknown, OrganizationLoginDto>,
        res: Response,
    ) => {
        const result = await this.authService.organizationLogin(req.body);
        if (result.emailSent) {
            return res
                .status(HttpStatus.OK)
                .send(new ResponseDto(ResponseStatus.SUCCESS, 'Login code sent'));
        }
        res.cookie(config.cookieName, result.token, COOKIES_OPTIONS);
        return res
            .status(HttpStatus.OK)
            .send(new ResponseDto(ResponseStatus.SUCCESS, 'Login successful'));
    };

    logout = (_req: Request, res: Response) => {
        const { maxAge: _maxAge, ...clearOptions } = COOKIES_OPTIONS;
        res.clearCookie(config.cookieName, clearOptions);
        return res
            .status(HttpStatus.OK)
            .send(new ResponseDto(ResponseStatus.SUCCESS, 'Logout successful'));
    };
}
