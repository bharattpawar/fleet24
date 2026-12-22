import { BadRequestException } from '@nestjs/common';
import { GROCERY_RIDER_SEARCH_MINUTES, estimateDeliveryEta } from './utils/delivery-eta';
import { VerticalPipe } from './vertical';
import { orderItemName } from '../orders/orders.service';

describe('section handling', () => {
  it('reads a missing section as food and refuses unknown ones', () => {
    const pipe = new VerticalPipe();
    expect(pipe.transform(undefined)).toBe('restaurant');
    expect(pipe.transform('grocery')).toBe('grocery');
    for (const value of ['', 'pharmacy', ['grocery', 'restaurant'], null]) {
      expect(() => pipe.transform(value)).toThrow(BadRequestException);
    }
  });

  it('puts the pack size in the order line name and keeps it within the column', () => {
    expect(orderItemName({ name: 'Dal Makhani' })).toBe('Dal Makhani');
    expect(orderItemName({ name: 'Onion', packSize: '500 g' })).toBe('Onion (500 g)');
    const long = orderItemName({ name: 'x'.repeat(100), packSize: 'y'.repeat(30) });
    expect(long).toHaveLength(100);
    expect(long.endsWith(` (${'y'.repeat(30)})`)).toBe(true);
  });

  it('leaves the food delivery time alone and adds the rider search for grocery', () => {
    const trip = { travelSeconds: 600 };
    const food = estimateDeliveryEta(trip)!;
    expect(estimateDeliveryEta({ ...trip, vertical: 'restaurant' })).toEqual(food);
    expect(estimateDeliveryEta({ ...trip, vertical: 'grocery' })!.minMinutes).toBe(food.minMinutes + GROCERY_RIDER_SEARCH_MINUTES);
  });
});
