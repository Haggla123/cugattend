import { Injectable, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { CreateUserDto, UpdateUserDto } from './dto/user.dto';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateUserDto) {
    const role = await this.prisma.role.findUnique({ where: { name: dto.role } });
    if (!role) throw new NotFoundException(`Role '${dto.role}' not found`);
    const passwordHash = await bcrypt.hash(dto.password, 12);
    return this.prisma.user.create({
      data: {
        email: dto.email.toLowerCase(),
        passwordHash,
        roleId: role.id,
      },
      select: this.publicSelect(),
    });
  }

  async findAll(query: { take?: number; skip?: number; role?: string; search?: string }) {
    const take = Math.min(query.take ?? 50, 200);
    const skip = query.skip ?? 0;
    const where = {
      ...(query.role ? { role: { name: query.role } } : {}),
      ...(query.search
        ? { email: { contains: query.search, mode: 'insensitive' as const } }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: this.publicSelect(),
        orderBy: { createdAt: 'desc' },
        take,
        skip,
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items, total, take, skip };
  }

  async findOne(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        ...this.publicSelect(),
        student: { select: { id: true, studentNumber: true, firstName: true, lastName: true } },
        lecturer: { select: { id: true, staffNumber: true, firstName: true, lastName: true } },
      },
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async update(id: string, dto: UpdateUserDto) {
    await this.findOne(id);
    const data: Record<string, unknown> = {};
    if (dto.email) data.email = dto.email.toLowerCase();
    if (dto.status) data.status = dto.status;
    if (dto.password) data.passwordHash = await bcrypt.hash(dto.password, 12);
    return this.prisma.user.update({ where: { id }, data, select: this.publicSelect() });
  }

  private publicSelect() {
    return {
      id: true,
      email: true,
      status: true,
      lastLoginAt: true,
      createdAt: true,
      updatedAt: true,
      role: { select: { name: true } },
    } as const;
  }
}
