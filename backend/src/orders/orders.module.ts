import { Module, forwardRef } from '@nestjs/common';
import { CartService } from './cart.service';
import { CartController } from './cart.controller';
import { OrdersService } from './orders.service';
import { OrderAcceptanceTimeoutWorker } from './order-acceptance-timeout.worker';
import { OrdersController } from './orders.controller';
import { RestaurantOrdersService } from './restaurant-orders.service';
import { RestaurantOrdersController } from './restaurant-orders.controller';
import { GroceryCartService } from './grocery-cart.service';
import { GroceryOrdersController } from './grocery-orders.controller';
import { AuthModule } from '../auth/auth.module';
import { PaymentsModule } from '../payments/payments.module';
import { RidersModule } from '../riders/riders.module';
import { TrackingModule } from '../tracking/tracking.module';
import { AdminDashboardModule } from '../admin/admin-dashboard.module';
import { RoutingModule } from '../routing/routing.module';
import { ServiceZonesModule } from '../service-zones/service-zones.module';
import { PromotionsModule } from '../promotions/promotions.module';

@Module({
  imports: [
    AuthModule,
    RoutingModule,
    ServiceZonesModule,
    PromotionsModule,
    forwardRef(() => PaymentsModule),
    forwardRef(() => RidersModule),
    forwardRef(() => TrackingModule),
    forwardRef(() => AdminDashboardModule),
  ],
  controllers: [CartController, OrdersController, GroceryOrdersController, RestaurantOrdersController],
  providers: [CartService, GroceryCartService, OrdersService, RestaurantOrdersService, OrderAcceptanceTimeoutWorker],
  exports: [CartService, OrdersService, RestaurantOrdersService],
})
export class OrdersModule {}
