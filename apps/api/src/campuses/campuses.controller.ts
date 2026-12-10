import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsString } from 'class-validator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { NotFoundException } from '@nestjs/common';

export class CreateCampusDto {
  @IsString() code: string;
  @IsString() name: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsNumber() latitude?: number;
  @IsOptional() @IsNumber() longitude?: number;
  @IsOptional() @IsNumber() geoRadiusMeters?: number;
}

export class UpdateCampusDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsNumber() latitude?: number;
  @IsOptional() @IsNumber() longitude?: number;
  @IsOptional() @IsNumber() geoRadiusMeters?: number;
}

@ApiTags('campuses')
@ApiBearerAuth()
@Controller('campuses')
export class CampusesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermissions('campuses.read')
  list() {
    return this.prisma.campus.findMany({ orderBy: { name: 'asc' } });
  }

  @Get(':id')
  @RequirePermissions('campuses.read')
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    const campus = await this.prisma.campus.findUnique({ where: { id } });
    if (!campus) throw new NotFoundException('Campus not found');
    return campus;
  }

  @Post()
  @RequirePermissions('campuses.write')
  create(@Body() dto: CreateCampusDto) {
    return this.prisma.campus.create({ data: dto });
  }

  @Patch(':id')
  @RequirePermissions('campuses.write')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCampusDto) {
    await this.findOne(id);
    return this.prisma.campus.update({ where: { id }, data: dto });
  }
}
