import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID } from 'class-validator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { PrismaService } from '../prisma/prisma.service';

const STATUSES = ['ACTIVE', 'SUSPENDED', 'INACTIVE'] as const;

export class CreateLecturerDto {
  @IsString() staffNumber: string;
  @IsString() firstName: string;
  @IsString() lastName: string;
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsUUID() departmentId?: string;
  @IsOptional() @IsUUID() campusId?: string;
  @IsOptional() @IsIn(STATUSES) status?: (typeof STATUSES)[number];
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() password?: string;
}

export class UpdateLecturerDto {
  @IsOptional() @IsString() firstName?: string;
  @IsOptional() @IsString() lastName?: string;
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsUUID() departmentId?: string | null;
  @IsOptional() @IsUUID() campusId?: string | null;
  @IsOptional() @IsIn(STATUSES) status?: (typeof STATUSES)[number];
}

@ApiTags('lecturers')
@ApiBearerAuth()
@Controller('lecturers')
export class LecturersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermissions('lecturers.read')
  list(
    @Query('departmentId') departmentId?: string,
    @Query('search') search?: string,
  ) {
    return this.prisma.lecturer.findMany({
      where: {
        ...(departmentId ? { departmentId } : {}),
        ...(search
          ? {
              OR: [
                { staffNumber: { contains: search, mode: 'insensitive' as const } },
                { firstName: { contains: search, mode: 'insensitive' as const } },
                { lastName: { contains: search, mode: 'insensitive' as const } },
              ],
            }
          : {}),
      },
      include: {
        user: { select: { email: true } },
        department: { select: { id: true, code: true, name: true } },
        courses: { select: { id: true, code: true, title: true } },
      },
      orderBy: { staffNumber: 'asc' },
    });
  }

  @Get(':id')
  @RequirePermissions('lecturers.read')
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    const lecturer = await this.prisma.lecturer.findUnique({
      where: { id },
      include: {
        user: { select: { email: true } },
        department: true,
        campus: true,
        courses: true,
      },
    });
    if (!lecturer) throw new NotFoundException('Lecturer not found');
    return lecturer;
  }

  @Post()
  @RequirePermissions('lecturers.write')
  async create() {
    throw new BadRequestException('Use Staff Accounts to provision lecturers and issue an activation invitation.');
  }

  @Patch(':id')
  @RequirePermissions('lecturers.write')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateLecturerDto) {
    const existing = await this.prisma.lecturer.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Lecturer not found');
    return this.prisma.lecturer.update({ where: { id }, data: dto });
  }
}
