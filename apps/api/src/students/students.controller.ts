import {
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
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';

const STATUSES = ['ACTIVE', 'SUSPENDED', 'WITHDRAWN', 'GRADUATED', 'INACTIVE'] as const;

export class CreateStudentDto {
  @IsString() studentNumber: string;
  @IsString() firstName: string;
  @IsString() lastName: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() program?: string;
  @IsOptional() @IsUUID() departmentId?: string;
  @IsOptional() @IsUUID() campusId?: string;
  @IsOptional() @IsInt() @Min(1) @Max(6) yearLevel?: number;
  @IsOptional() @IsIn(STATUSES) status?: (typeof STATUSES)[number];
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() password?: string;
}

export class UpdateStudentDto {
  @IsOptional() @IsString() firstName?: string;
  @IsOptional() @IsString() lastName?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() program?: string;
  @IsOptional() @IsUUID() departmentId?: string | null;
  @IsOptional() @IsUUID() campusId?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(6) yearLevel?: number;
  @IsOptional() @IsIn(STATUSES) status?: (typeof STATUSES)[number];
}

@ApiTags('students')
@ApiBearerAuth()
@Controller('students')
export class StudentsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermissions('students.read')
  list(
    @Query('take') take?: string,
    @Query('skip') skip?: string,
    @Query('departmentId') departmentId?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    const where = {
      ...(departmentId ? { departmentId } : {}),
      ...(status ? { status: status as never } : {}),
      ...(search
        ? {
            OR: [
              { studentNumber: { contains: search, mode: 'insensitive' as const } },
              { firstName: { contains: search, mode: 'insensitive' as const } },
              { lastName: { contains: search, mode: 'insensitive' as const } },
              { program: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const limit = Math.min(Number(take ?? 100), 500);
    const skipN = Number(skip ?? 0);
    return Promise.all([
      this.prisma.student.findMany({
        where,
        include: {
          user: { select: { email: true } },
          department: { select: { id: true, code: true, name: true, faculty: true } },
          campus: { select: { id: true, name: true } },
          devices: {
            where: { status: { in: ['ACTIVE', 'PENDING', 'REVOKED'] } },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
          replacementRequests: {
            where: { status: { in: ['PENDING', 'APPROVED'] } },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
        orderBy: { studentNumber: 'asc' },
        take: limit,
        skip: skipN,
      }),
      this.prisma.student.count({ where }),
    ]).then(([items, total]) => ({ items, total, take: limit, skip: skipN }));
  }

  @Get('me')
  async me(@CurrentUser() user: AuthUser) {
    const student = await this.prisma.student.findUnique({
      where: { userId: user.id },
      include: {
        user: { select: { email: true } },
        department: true,
        campus: true,
        devices: {
          include: { credential: { select: { credentialId: true, status: true, lastUsedAt: true } } },
          orderBy: { createdAt: 'desc' },
        },
        replacementRequests: { orderBy: { createdAt: 'desc' }, take: 10 },
      },
    });
    if (!student) throw new NotFoundException('No student profile for this account');
    return student;
  }

  @Get('lookup')
  @RequirePermissions('students.read')
  async lookup(@Query('studentNumber') studentNumber: string) {
    const student = await this.prisma.student.findFirst({
      where: { studentNumber: { equals: (studentNumber ?? '').trim(), mode: 'insensitive' } },
      include: {
        user: { select: { email: true, status: true } },
        department: true,
        campus: true,
        devices: {
          include: { credential: { select: { credentialId: true, status: true, lastUsedAt: true } } },
          orderBy: { createdAt: 'desc' },
        },
        replacementRequests: { orderBy: { createdAt: 'desc' }, take: 5 },
      },
    });
    if (!student) throw new NotFoundException('Student not found');
    return student;
  }

  @Get(':id')
  @RequirePermissions('students.read')
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    const student = await this.prisma.student.findUnique({
      where: { id },
      include: {
        user: { select: { email: true, status: true } },
        department: true,
        campus: true,
        devices: {
          include: { credential: { select: { credentialId: true, status: true, lastUsedAt: true } } },
          orderBy: { createdAt: 'desc' },
        },
        replacementRequests: { orderBy: { createdAt: 'desc' }, take: 5 },
        _count: { select: { registrations: true, attendanceRecords: true } },
      },
    });
    if (!student) throw new NotFoundException('Student not found');
    return student;
  }

  @Post()
  @RequirePermissions('students.manage')
  async create(@Body() dto: CreateStudentDto) {
    const studentNumber = dto.studentNumber.toUpperCase();
    const email = dto.email ?? `${studentNumber.toLowerCase().replace(/[^a-z0-9]/g, '.')}@cug.edu.gh`;
    const role = await this.prisma.role.findUnique({ where: { name: 'STUDENT' } });
    if (!role) throw new NotFoundException('STUDENT role not seeded');

    const { email: _e, password, ...profile } = dto;
    return this.prisma.$transaction(async (tx) => {
      const bcrypt = await import('bcryptjs');
      const passwordHash = await bcrypt.hash(password ?? 'Student@2026', 12);
      const user = await tx.user.create({
        data: { email: email.toLowerCase(), passwordHash, roleId: role.id },
      });
      return tx.student.create({
        data: {
          userId: user.id,
          studentNumber,
          firstName: profile.firstName,
          lastName: profile.lastName,
          phone: profile.phone,
          program: profile.program,
          departmentId: profile.departmentId,
          campusId: profile.campusId,
          yearLevel: profile.yearLevel,
          status: profile.status ?? 'ACTIVE',
        },
        include: { user: { select: { email: true } }, department: true },
      });
    });
  }

  @Patch(':id')
  @RequirePermissions('students.manage')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateStudentDto) {
    const existing = await this.prisma.student.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Student not found');
    return this.prisma.student.update({ where: { id }, data: dto });
  }
}
