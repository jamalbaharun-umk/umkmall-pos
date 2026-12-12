import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  UnauthorizedException,
} from '@nestjs/common';
import type { Response } from 'express';
import { oauthUrls } from './oauth.service';

/**
 * MCP authorization: a request to `/mcp` without a usable token answers 401 with `WWW-Authenticate` naming the
 * protected resource metadata, which is how an MCP client finds where to sign the owner in (RFC 9728 5.1).
 */
@Catch(UnauthorizedException)
export class McpChallengeFilter implements ExceptionFilter {
  catch(exception: UnauthorizedException, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const urls = oauthUrls();
    if (urls)
      res.setHeader(
        'WWW-Authenticate',
        `Bearer resource_metadata="${urls.issuer}/.well-known/oauth-protected-resource/mcp", scope="pos.read pos.write"`,
      );
    res.status(401).json(exception.getResponse());
  }
}
