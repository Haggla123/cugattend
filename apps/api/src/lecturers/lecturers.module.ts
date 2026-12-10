import { Module } from '@nestjs/common';
import { LecturersController } from './lecturers.controller';

@Module({ controllers: [LecturersController] })
export class LecturersModule {}
