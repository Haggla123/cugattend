import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsString, IsUUID } from 'class-validator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';

const REG_STATUSES = ['ENROLLED', 'DROPPED', 'COMPLETED'] as const;

export class EnrollDto {
  @IsUUID() studentId: string;
  @IsUUID() courseId: string;
  @IsString() semester: string;
}

@ApiTags('registrations')
@ApiBearerAuth()
@Controller('registrations')
export class RegistrationsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermissions('registrations.read')
  list(
    @Query('studentId') studentId?: string,
    @Query('courseId') courseId?: string,
    @Query('semester') semester?: string,
    @Query('status') status?: string,
  ) {
    return this.prisma.courseRegistration.findMany({
      where: {
        ...(studentId ? { studentId } : {}),
        ...(courseId ? { courseId } : {}),
        ...(semester ? { semester } : {}),
        ...(status ? { status: status as never } : {}),
      },
      include: {
        student: { select: { id: true, studentNumber: true, firstName: true, lastName: true } },
        course: { select: { id: true, code: true, title: true, credits: true } },
      },
      orderBy: { enrolledAt: 'desc' },
      take: 500,
    });
  }

  @Get('mine')
  async mine(@CurrentUser() user: AuthUser) {
    const student = await this.prisma.student.findUnique({ where: { userId: user.id } });
    if (!student) return [];
    return this.prisma.courseRegistration.findMany({
      where: { studentId: student.id, status: 'ENROLLED' },
      include: { course: true },
      orderBy: { enrolledAt: 'desc' },
    });
  }

  @Post()
  @RequirePermissions('registrations.write')
  async enroll(@Body() dto: EnrollDto) {
    const [student, course] = await Promise.all([
      this.prisma.student.findUnique({ where: { id: dto.studentId } }),
      this.prisma.course.findUnique({ where: { id: dto.courseId } }),
    ]);
    if (!student) throw new NotFoundException('Student not found');
    if (!course) throw new NotFoundException('Course not found');
    return this.prisma.courseRegistration.upsert({
      where: {
        studentId_courseId_semester: {
          studentId: dto.studentId,
          courseId: dto.courseId,
          semester: dto.semester,
        },
      },
      update: { status: 'ENROLLED' },
      create: { studentId: dto.studentId, courseId: dto.courseId, semester: dto.semester },
      include: { student: true, course: true },
    });
  }

  @Patch(':id')
  @RequirePermissions('registrations.write')
  async updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: { status: (typeof REG_STATUSES)[number]; grade?: string },
  ) {
    const reg = await this.prisma.courseRegistration.findUnique({ where: { id } });
    if (!reg) throw new NotFoundException('Registration not found');
    return this.prisma.courseRegistration.update({
      where: { id },
      data: { status: dto.status, grade: dto.grade },
    });
  }

  @Delete(':id')
  @RequirePermissions('registrations.write')
  async drop(@Param('id', ParseUUIDPipe) id: string) {
    const reg = await this.prisma.courseRegistration.findUnique({ where: { id } });
    if (!reg) throw new NotFoundException('Registration not found');
    return this.prisma.courseRegistration.update({
      where: { id },
      data: { status: 'DROPPED' },
    });
  }
}
