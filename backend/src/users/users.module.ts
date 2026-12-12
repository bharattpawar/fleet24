import { Module, forwardRef } from '@nestjs/common';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { AccountDeletionService } from './account-deletion.service';
import { PublicPagesController } from './public-pages.controller';
import { AuthModule } from '../auth/auth.module';
import { ServiceZonesModule } from '../service-zones/service-zones.module';
import { RidersModule } from '../riders/riders.module';
import { TrackingModule } from '../tracking/tracking.module';

@Module({
  imports: [AuthModule, ServiceZonesModule, forwardRef(() => RidersModule), forwardRef(() => TrackingModule)],
  controllers: [UsersController, PublicPagesController],
  providers: [UsersService, AccountDeletionService],
  exports: [UsersService],
})
export class UsersModule {}

