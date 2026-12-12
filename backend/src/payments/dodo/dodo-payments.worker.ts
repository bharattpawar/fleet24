import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DodoPaymentsService } from './dodo-payments.service';

/**
 * Every 2 minutes, asks Dodo about online payments still pending in Fleet24 (missed webhooks,
 * customers who closed the app mid-checkout) and expires long-abandoned checkouts.
 */
@Injectable()
export class DodoPaymentsWorker {
  private readonly logger = new Logger(DodoPaymentsWorker.name);
  private isRunning = false;

  constructor(private readonly dodoPayments: DodoPaymentsService) {}

  @Cron('30 */2 * * * *')
  async handleCron() {
    if (this.isRunning) return;
    this.isRunning = true;
    try {
      const summary = await this.dodoPayments.reconcilePendingPayments(25);
      if (summary.checked > 0) {
        this.logger.log(`Dodo payment reconciliation: checked ${summary.checked}, expired ${summary.expired}.`);
      }
    } catch (err: any) {
      this.logger.error(`Dodo payment reconciliation failed: ${err?.message || err}`);
    } finally {
      this.isRunning = false;
    }
  }
}
