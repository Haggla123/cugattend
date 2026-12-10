import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { PrismaService } from '../prisma/prisma.service';

export class CreateCourseDto {
  @IsString() code: string;
  @IsString() title: string;
  @IsOptional() @IsString() section?: string;
  @IsOptional() @IsInt() @Min(0) @Max(6) credits?: number;
  @IsOptional() @IsString() semester?: string;
  @IsOptional() @IsUUID() departmentId?: string;
  @IsOptional() @IsUUID() lecturerId?: string;
}

export class UpdateCourseDto {
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsString() section?: string;
  @IsOptional() @IsInt() @Min(0) @Max(6) credits?: number;
  @IsOptional() @IsString() semester?: string;
  @IsOptional() @IsUUID() departmentId?: string | null;
  @IsOptional() @IsUUID() lecturerId?: string | null;
}

@ApiTags('courses')
@ApiBearerAuth()
@Controller('courses')
export class CoursesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermissions('courses.read')
  list(
    @Query('departmentId') departmentId?: string,
    @Query('semester') semester?: string,
    @Query('lecturerId') lecturerId?: string,
    @Query('search') search?: string,
  ) {
    return this.prisma.course.findMany({
      where: {
        ...(departmentId ? { departmentId } : {}),
        ...(semester ? { semester } : {}),
        ...(lecturerId ? { lecturerId } : {}),
        ...(search
          ? {
              OR: [
                { code: { contains: search, mode: 'insensitive' as const } },
                { title: { contains: search, mode: 'insensitive' as const } },
              ],
            }
          : {}),
      },
      include: {
        department: { select: { id: true, code: true, name: true } },
        lecturer: { select: { id: true, staffNumber: true, firstName: true, lastName: true, title: true } },
        _count: { select: { registrations: true, sessions: true } },
      },
      orderBy: { code: 'asc' },
    });
  }

  @Get(':id')
  @RequirePermissions('courses.read')
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    const course = await this.prisma.course.findUnique({
      where: { id },
      include: {
        department: true,
        lecturer: { select: { id: true, staffNumber: true, firstName: true, lastName: true, title: true } },
        _count: { select: { registrations: true, sessions: true } },
      },
    });
    if (!course) throw new NotFoundException('Course not found');
    return course;
  }

  @Post()
  @RequirePermissions('courses.write')
  create(@Body() dto: CreateCourseDto) {
    return this.prisma.course.create({
      data: {
        ...dto,
        code: dto.code.trim().toUpperCase(),
      },
      include: {
        department: { select: { id: true, code: true, name: true } },
        lecturer: { select: { id: true, staffNumber: true, firstName: true, lastName: true, title: true } },
      },
    });
  }

  @Patch(':id')
  @RequirePermissions('courses.write')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCourseDto) {
    await this.findOne(id);
    return this.prisma.course.update({ where: { id }, data: dto });
  }
}
