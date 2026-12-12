import { Module, forwardRef } from '@nestjs/common';
import { PaymentsService } from './payments.service';
import { PaymentsController } from './payments.controller';
import { RefundReconciliationService } from './refund-reconciliation.service';
import { RefundReconciliationWorker } from './refund-reconciliation.worker';
import { DodoGateway } from './dodo/dodo.gateway';
import { DodoPaymentsService } from './dodo/dodo-payments.service';
import { DodoPaymentsWorker } from './dodo/dodo-payments.worker';
import { DatabaseModule } from '../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { TrackingModule } from '../tracking/tracking.module';
import { RidersModule } from '../riders/riders.module';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    forwardRef(() => TrackingModule),
    forwardRef(() => RidersModule),
  ],
  controllers: [PaymentsController],
  providers: [
    PaymentsService,
    RefundReconciliationService,
    RefundReconciliationWorker,
    DodoGateway,
    DodoPaymentsService,
    DodoPaymentsWorker,
  ],
  exports: [PaymentsService, RefundReconciliationService, DodoPaymentsService],
})
export class PaymentsModule {}

