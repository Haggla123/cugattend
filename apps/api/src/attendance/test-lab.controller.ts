import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { TestLabService } from './test-lab.service';

@ApiTags('development test lab')
@ApiBearerAuth()
@Controller('dev/test-lab')
@RequirePermissions('staff.admin.manage')
export class TestLabController {
  constructor(private readonly lab: TestLabService) {}

  @Get()
  state() {
    return this.lab.state();
  }

  @Post('sessions')
  createSession(
    @CurrentUser() user: AuthUser,
    @Body() body: { stage: 'FIRST_TIME' | 'RETURNING' },
  ) {
    return this.lab.createSession(user, body.stage);
  }

  @Post('reset')
  reset(
    @CurrentUser() user: AuthUser,
    @Body() body: { part: 'device' | 'attendance' | 'all' },
  ) {
    return this.lab.reset(user, body.part);
  }
}
