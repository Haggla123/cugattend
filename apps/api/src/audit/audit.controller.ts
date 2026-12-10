import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { AuditService } from './audit.service';

@ApiTags('audit')
@ApiBearerAuth()
@Controller('audit-logs')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions('audit.read')
  list(
    @Query('actorId') actorId?: string,
    @Query('entityType') entityType?: string,
    @Query('entityId') entityId?: string,
    @Query('action') action?: string,
    @Query('take') take?: string,
    @Query('skip') skip?: string,
  ) {
    return this.audit.list({
      actorId,
      entityType,
      entityId,
      action,
      take: take ? Number(take) : undefined,
      skip: skip ? Number(skip) : undefined,
    });
  }

  @Get('export')
  @RequirePermissions('audit.read')
  async exportCsv(
    @Res() res: Response,
    @Query('action') action?: string,
    @Query('entityType') entityType?: string,
  ) {
    const { items } = await this.audit.list({ action, entityType, take: 1000 });
    const esc = (v: unknown) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = ['Timestamp', 'Actor', 'Action', 'Entity Type', 'Entity ID', 'IP Address', 'Metadata'].join(',');
    const lines = items.map((row) =>
      [
        row.createdAt.toISOString(),
        row.actor?.email ?? 'System',
        row.action,
        row.entityType,
        row.entityId ?? '',
        row.ipAddress ?? '',
        row.metadata ? JSON.stringify(row.metadata) : '',
      ]
        .map(esc)
        .join(','),
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="cug-audit-logs.csv"');
    res.send([header, ...lines].join('\n'));
  }
}
