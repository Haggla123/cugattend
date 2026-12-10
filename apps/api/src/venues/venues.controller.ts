import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, IsLatitude, IsLongitude, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { PrismaService } from '../prisma/prisma.service';

export class CreateVenueDto {
  @IsUUID() campusId: string;
  @IsString() name: string;
  @IsOptional() @IsString() roomNumber?: string;
  @IsOptional() @IsInt() @Min(1) capacity?: number;
  @IsOptional() @IsLatitude() latitude?: number;
  @IsOptional() @IsLongitude() longitude?: number;
  @IsOptional() @IsInt() @Min(10) @Max(500) geoRadiusMeters?: number;
  @IsOptional() @IsInt() @Min(10) @Max(200) maxAccuracyMeters?: number;
  @IsOptional() @IsIn(['CALIBRATED', 'DEMO_PLACEHOLDER']) calibrationStatus?: string;
}

export class UpdateVenueDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() roomNumber?: string;
  @IsOptional() @IsInt() @Min(1) capacity?: number;
  @IsOptional() @IsLatitude() latitude?: number;
  @IsOptional() @IsLongitude() longitude?: number;
  @IsOptional() @IsInt() @Min(10) @Max(500) geoRadiusMeters?: number;
  @IsOptional() @IsInt() @Min(10) @Max(200) maxAccuracyMeters?: number;
  @IsOptional() @IsIn(['CALIBRATED', 'DEMO_PLACEHOLDER']) calibrationStatus?: string;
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
    this.assertCoordinates(dto.latitude, dto.longitude, dto.geoRadiusMeters, dto.calibrationStatus);
    return this.prisma.venue.create({
      data: {
        ...dto,
        calibrationStatus: dto.calibrationStatus ?? 'DEMO_PLACEHOLDER',
        maxAccuracyMeters: dto.maxAccuracyMeters ?? 80,
      },
      include: { campus: { select: { id: true, name: true, code: true } } },
    });
  }

  @Patch(':id')
  @RequirePermissions('venues.write')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateVenueDto) {
    const existing = await this.findOne(id);
    this.assertCoordinates(
      dto.latitude ?? existing.latitude,
      dto.longitude ?? existing.longitude,
      dto.geoRadiusMeters ?? existing.geoRadiusMeters ?? undefined,
      dto.calibrationStatus ?? existing.calibrationStatus,
    );
    return this.prisma.venue.update({
      where: { id },
      data: dto,
      include: { campus: { select: { id: true, name: true, code: true } } },
    });
  }

  private assertCoordinates(
    latitude?: number | null,
    longitude?: number | null,
    radius?: number,
    calibrationStatus?: string,
  ) {
    if ((latitude == null) !== (longitude == null)) {
      throw new BadRequestException('Enter both latitude and longitude, or leave both blank.');
    }
    if (
      calibrationStatus === 'CALIBRATED' &&
      (latitude == null || longitude == null || radius == null)
    ) {
      throw new BadRequestException(
        'A calibrated venue needs verified latitude, longitude, and geofence radius values.',
      );
    }
  }
}
