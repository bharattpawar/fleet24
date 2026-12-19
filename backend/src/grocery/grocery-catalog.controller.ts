import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { GroceryCatalogService } from './grocery-catalog.service';
import { GroceryProductQueryDto } from './grocery.dto';

/** Public: guests can browse groceries. */
@Controller('grocery')
export class GroceryCatalogController {
  constructor(private readonly catalog: GroceryCatalogService) {}

  @Get('home')
  getHome() {
    return this.catalog.getHome();
  }

  @Get('categories')
  listCategories() {
    return this.catalog.listCategories();
  }

  @Get('products')
  listProducts(@Query() query: GroceryProductQueryDto) {
    return this.catalog.listProducts(query);
  }

  @Get('products/:id')
  getProduct(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.catalog.getProduct(id);
  }
}
