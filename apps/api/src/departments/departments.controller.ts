import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsString, IsUUID } from 'class-validator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { NotFoundException } from '@nestjs/common';

export class CreateDepartmentDto {
  @IsString() code: string;
  @IsString() name: string;
  @IsOptional() @IsString() faculty?: string;
  @IsOptional() @IsUUID() campusId?: string;
}

export class UpdateDepartmentDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() faculty?: string;
  @IsOptional() @IsUUID() campusId?: string | null;
}

@ApiTags('departments')
@ApiBearerAuth()
@Controller('departments')
export class DepartmentsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermissions('departments.read')
  list(@Query('campusId') campusId?: string) {
    return this.prisma.department.findMany({
      where: campusId ? { campusId } : undefined,
      include: { campus: { select: { id: true, name: true, code: true } } },
      orderBy: { name: 'asc' },
    });
  }

  @Get(':id')
  @RequirePermissions('departments.read')
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    const dept = await this.prisma.department.findUnique({
      where: { id },
      include: { campus: true, _count: { select: { courses: true, students: true } } },
    });
    if (!dept) throw new NotFoundException('Department not found');
    return dept;
  }

  @Post()
  @RequirePermissions('departments.write')
  create(@Body() dto: CreateDepartmentDto) {
    return this.prisma.department.create({ data: dto });
  }

  @Patch(':id')
  @RequirePermissions('departments.write')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateDepartmentDto) {
    await this.findOne(id);
    return this.prisma.department.update({ where: { id }, data: dto });
  }
}
