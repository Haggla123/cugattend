import { Module } from '@nestjs/common';
import { DevicesModule } from '../devices/devices.module';
import { WebauthnController } from './webauthn.controller';
import { WebauthnService } from './webauthn.service';

@Module({
  imports: [DevicesModule],
  controllers: [WebauthnController],
  providers: [WebauthnService],
  exports: [WebauthnService],
})
export class WebauthnModule {}
