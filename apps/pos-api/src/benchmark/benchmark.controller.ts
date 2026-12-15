import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Module,
  Post,
  Query,
} from '@nestjs/common';
import { validate } from '../common/validation';
import { ReportsModule } from '../reports/reports.controller';
import { RequirePermission } from '../staff/require-permission';
import { CurrentSession } from '../tenancy/decorators';
import type { PosSession } from '../tenancy/session';
import { BenchmarkService, JoinInput } from './benchmark.service';

/** Joining or leaving shares the store's figures: the owner's own decision, never a staff member's. */
const ownerOnly = (s: PosSession) => {
  if (s.kind !== 'owner') throw new ForbiddenException();
};

/** G3a "Bandingkan tokoku" (plan 2026-12-15-003, design 85). */
@Controller('benchmark')
export class BenchmarkController {
  constructor(private readonly benchmark: BenchmarkService) {}

  @Get()
  @RequirePermission('reports.view')
  status(@CurrentSession() s: PosSession) {
    return this.benchmark.status(s);
  }

  @Get('peers')
  @RequirePermission('reports.view')
  peers(@CurrentSession() s: PosSession, @Query() q: unknown) {
    return this.benchmark.peers(s.tenantId, validate(JoinInput, q));
  }

  @Post('join')
  @HttpCode(200)
  join(@CurrentSession() s: PosSession, @Body() body: unknown) {
    ownerOnly(s);
    return this.benchmark.join(s, validate(JoinInput, body));
  }

  @Post('leave')
  @HttpCode(200)
  leave(@CurrentSession() s: PosSession) {
    ownerOnly(s);
    return this.benchmark.leave(s);
  }
}

@Module({
  imports: [ReportsModule],
  controllers: [BenchmarkController],
  providers: [BenchmarkService],
})
export class BenchmarkModule {}
