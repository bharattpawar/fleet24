import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { OrdersService } from './orders.service';

/**
 * Auto-cancels and refunds paid orders the restaurant never accepted, so customers are not
 * stuck with a dead "active" order (which blocks them from placing a new one).
 */
@Injectable()
export class OrderAcceptanceTimeoutWorker {
  private readonly logger = new Logger(OrderAcceptanceTimeoutWorker.name);
  private isRunning = false;

  constructor(
    private readonly ordersService: OrdersService,
    private readonly configService: ConfigService,
  ) {}

  @Cron('30 * * * * *')
  async handleCron() {
    const timeoutMinutes = Number(this.configService.get('RESTAURANT_ACCEPT_TIMEOUT_MINUTES') ?? 10);
    if (!Number.isFinite(timeoutMinutes) || timeoutMinutes <= 0 || this.isRunning) return;

    this.isRunning = true;
    try {
      await this.ordersService.autoCancelUnacceptedOrders(timeoutMinutes);
    } catch (err: any) {
      this.logger.error(`Order acceptance timeout sweep failed: ${err?.message || err}`);
    } finally {
      this.isRunning = false;
    }
  }
}
