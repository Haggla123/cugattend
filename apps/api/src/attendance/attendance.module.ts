import { Module } from '@nestjs/common';
import { WebauthnModule } from '../webauthn/webauthn.module';
import { StorageModule } from '../storage/storage.module';
import { AttendanceController } from './attendance.controller';
import { SessionsService } from './sessions.service';
import { CheckinService } from './checkin.service';
import { RecordsService } from './records.service';
import { ReportsService } from './reports.service';
import { TestLabController } from './test-lab.controller';
import { TestLabService } from './test-lab.service';

@Module({
  imports: [WebauthnModule, StorageModule],
  controllers: [AttendanceController, TestLabController],
  providers: [SessionsService, CheckinService, RecordsService, ReportsService, TestLabService],
  exports: [SessionsService],
})
export class AttendanceModule {}
