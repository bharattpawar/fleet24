import { Module, forwardRef } from '@nestjs/common';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { AuthModule } from '../auth/auth.module';
import { ServiceZonesModule } from '../service-zones/service-zones.module';
import { RidersModule } from '../riders/riders.module';

@Module({
  imports: [AuthModule, ServiceZonesModule, forwardRef(() => RidersModule)],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}

