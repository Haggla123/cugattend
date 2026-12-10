import {
  BadRequestException,
  Body,
  Controller,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { CurrentUser, AuthUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { ImportsService } from './imports.service';

@ApiTags('imports')
@ApiBearerAuth()
@Controller('imports')
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  private extractRows(
    file?: Express.Multer.File,
    body?: { rows?: Array<Record<string, string>> },
  ): Array<Record<string, string>> {
    if (file?.buffer) {
      return this.imports.parseSpreadsheet(file.buffer);
    }
    if (Array.isArray(body?.rows)) {
      return body.rows;
    }
    throw new BadRequestException('Upload a CSV/Excel file or provide a JSON rows array');
  }

  @Post('students')
  @ApiConsumes('multipart/form-data', 'application/json')
  @RequirePermissions('students.manage')
  @UseInterceptors(FileInterceptor('file'))
  importStudents(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file?: Express.Multer.File,
    @Body() body?: { rows?: Array<Record<string, string>> },
  ) {
    return this.imports.importStudents(user.id, this.extractRows(file, body));
  }

  @Post('lecturers')
  @ApiConsumes('multipart/form-data', 'application/json')
  @RequirePermissions('lecturers.write')
  @UseInterceptors(FileInterceptor('file'))
  importLecturers(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file?: Express.Multer.File,
    @Body() body?: { rows?: Array<Record<string, string>> },
  ) {
    return this.imports.importStaff(user, this.extractRows(file, body));
  }

  @Post('staff')
  @ApiConsumes('multipart/form-data', 'application/json')
  @RequirePermissions('staff.write', 'users.write')
  @UseInterceptors(FileInterceptor('file'))
  importStaff(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file?: Express.Multer.File,
    @Body() body?: { rows?: Array<Record<string, string>> },
  ) {
    return this.imports.importStaff(user, this.extractRows(file, body));
  }

  @Post('courses')
  @ApiConsumes('multipart/form-data', 'application/json')
  @RequirePermissions('courses.write')
  @UseInterceptors(FileInterceptor('file'))
  importCourses(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file?: Express.Multer.File,
    @Body() body?: { rows?: Array<Record<string, string>> },
  ) {
    return this.imports.importCourses(user.id, this.extractRows(file, body));
  }

  @Post('registrations')
  @ApiConsumes('multipart/form-data', 'application/json')
  @RequirePermissions('registrations.write')
  @UseInterceptors(FileInterceptor('file'))
  importRegistrations(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file?: Express.Multer.File,
    @Body() body?: { rows?: Array<Record<string, string>> },
  ) {
    return this.imports.importRegistrations(user.id, this.extractRows(file, body));
  }
}
