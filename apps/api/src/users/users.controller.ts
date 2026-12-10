import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { UsersService } from './users.service';
import { CreateUserDto, UpdateUserDto } from './dto/user.dto';

@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Post()
  @RequirePermissions('users.write')
  create(@Body() _dto: CreateUserDto) {
    throw new BadRequestException('Direct account creation is disabled. Use Staff Accounts for invitation-based provisioning or the deployment bootstrap for the first administrator.');
  }

  @Get()
  @RequirePermissions('users.read')
  findAll(
    @Query('take') take?: string,
    @Query('skip') skip?: string,
    @Query('role') role?: string,
    @Query('search') search?: string,
  ) {
    return this.users.findAll({
      take: take ? Number(take) : undefined,
      skip: skip ? Number(skip) : undefined,
      role,
      search,
    });
  }

  @Get(':id')
  @RequirePermissions('users.read')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.findOne(id);
  }

  @Patch(':id')
  @RequirePermissions('users.write')
  update(@Param('id', ParseUUIDPipe) _id: string, @Body() _dto: UpdateUserDto) {
    throw new BadRequestException('Direct user credential and status updates are disabled. Use the staff account lifecycle actions.');
  }
}
