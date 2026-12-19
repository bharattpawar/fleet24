import { Module } from '@nestjs/common';
import { GroceryCatalogController } from './grocery-catalog.controller';
import { GroceryCatalogService } from './grocery-catalog.service';

/** Catalogue only. The grocery cart and orders live in OrdersModule, next to the shared checkout. */
@Module({
  controllers: [GroceryCatalogController],
  providers: [GroceryCatalogService],
})
export class GroceryModule {}
