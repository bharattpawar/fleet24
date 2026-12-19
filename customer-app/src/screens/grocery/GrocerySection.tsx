import React from 'react';
import { GroceryCategoryScreen } from './GroceryCategoryScreen';
import { GroceryHomeScreen } from './GroceryHomeScreen';
import { GroceryProductScreen } from './GroceryProductScreen';
import { GrocerySearchScreen } from './GrocerySearchScreen';

export type GroceryRoute =
  | { screen: 'category'; id: string }
  | { screen: 'product'; id: string }
  | { screen: 'search'; query: string };

/** Grocery Home and the screens opened from it. `stack` is empty on Grocery Home. */
export function GrocerySection({ stack, onStack, onViewCart, onRequireAuth }: {
  stack: GroceryRoute[];
  onStack: (stack: GroceryRoute[]) => void;
  onViewCart: () => void;
  onRequireAuth: () => void;
}) {
  const open = (route: GroceryRoute) => onStack([...stack, route]);
  const replace = (route: GroceryRoute) => onStack([...stack.slice(0, -1), route]);
  const openProduct = (id: string) => open({ screen: 'product', id });
  const shared = { onBack: () => onStack(stack.slice(0, -1)), onViewCart, onRequireAuth };
  const route = stack[stack.length - 1];

  switch (route?.screen) {
    case 'category':
      return <GroceryCategoryScreen {...shared} categoryId={route.id} onSelectCategory={id => replace({ screen: 'category', id })} onOpenProduct={openProduct} />;
    case 'product':
      return <GroceryProductScreen {...shared} productId={route.id} />;
    case 'search':
      return <GrocerySearchScreen {...shared} query={route.query} onQuery={query => replace({ screen: 'search', query })} onOpenProduct={openProduct} />;
    default:
      return (
        <GroceryHomeScreen
          onOpenCategory={id => open({ screen: 'category', id })}
          onOpenProduct={openProduct}
          onOpenSearch={() => open({ screen: 'search', query: '' })}
          onRequireAuth={onRequireAuth}
        />
      );
  }
}
