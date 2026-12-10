import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { PrismaService } from '../prisma/prisma.service';

export class CreateVenueDto {
  @IsUUID() campusId: string;
  @IsString() name: string;
  @IsOptional() @IsString() roomNumber?: string;
  @IsOptional() @IsInt() @Min(1) capacity?: number;
  @IsOptional() @IsNumber() latitude?: number;
  @IsOptional() @IsNumber() longitude?: number;
  @IsOptional() @IsInt() @Min(10) @Max(500) geoRadiusMeters?: number;
  @IsOptional() @IsInt() @Min(10) @Max(200) maxAccuracyMeters?: number;
  @IsOptional() @IsString() calibrationStatus?: string;
}

export class UpdateVenueDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() roomNumber?: string;
  @IsOptional() @IsInt() @Min(1) capacity?: number;
  @IsOptional() @IsNumber() latitude?: number;
  @IsOptional() @IsNumber() longitude?: number;
  @IsOptional() @IsInt() @Min(10) @Max(500) geoRadiusMeters?: number;
  @IsOptional() @IsInt() @Min(10) @Max(200) maxAccuracyMeters?: number;
  @IsOptional() @IsString() calibrationStatus?: string;
}

@ApiTags('venues')
@ApiBearerAuth()
@Controller('venues')
export class VenuesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermissions('venues.read')
  list(@Query('campusId') campusId?: string) {
    return this.prisma.venue.findMany({
      where: campusId ? { campusId } : undefined,
      include: { campus: { select: { id: true, name: true, code: true } } },
      orderBy: { name: 'asc' },
    });
  }

  @Get(':id')
  @RequirePermissions('venues.read')
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    const venue = await this.prisma.venue.findUnique({ where: { id }, include: { campus: true } });
    if (!venue) throw new NotFoundException('Venue not found');
    return venue;
  }

  @Post()
  @RequirePermissions('venues.write')
  create(@Body() dto: CreateVenueDto) {
    return this.prisma.venue.create({
      data: {
        ...dto,
        calibrationStatus:
          dto.calibrationStatus ?? (dto.latitude != null && dto.longitude != null ? 'CALIBRATED' : 'DEMO_PLACEHOLDER'),
      },
      include: { campus: { select: { id: true, name: true, code: true } } },
    });
  }

  @Patch(':id')
  @RequirePermissions('venues.write')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateVenueDto) {
    await this.findOne(id);
    return this.prisma.venue.update({
      where: { id },
      data: dto,
      include: { campus: { select: { id: true, name: true, code: true } } },
    });
  }
}
