import {
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { VoidPins } from '../void/void-pin';
import { ClientMetadataFetcher } from './client-metadata';
import { OAuthController } from './oauth.controller';
import { OAuthService } from './oauth.service';

/**
 * A browser-based MCP client (MCP Inspector) reads the metadata and calls the token endpoints from another origin.
 * These carry no cookie and no session, so any origin may call them; nothing else of pos-api opens up.
 */
export function oauthCors(req: Request, res: Response, next: NextFunction) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, MCP-Protocol-Version',
  );
  res.setHeader('Access-Control-Max-Age', '600');
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }
  next();
}

@Module({
  controllers: [OAuthController],
  providers: [OAuthService, ClientMetadataFetcher, VoidPins],
  exports: [OAuthService],
})
export class OAuthModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(oauthCors)
      .forRoutes(
        { path: '.well-known/*path', method: RequestMethod.ALL },
        { path: 'oauth/token', method: RequestMethod.ALL },
        { path: 'oauth/register', method: RequestMethod.ALL },
        { path: 'oauth/revoke', method: RequestMethod.ALL },
      );
  }
}
