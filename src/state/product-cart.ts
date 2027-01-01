import type { CartResponse, CatalogProduct, Locale } from '../api/types.ts';
import type { View } from './navigation.ts';

export type AddedCartChoice = 'continue' | 'cart';

export interface ProductCartNavigationState {
  view: View;
  selected: CatalogProduct | null;
}

export function addProductToCart(
  product: Pick<CatalogProduct, 'id'>,
  locale: Locale,
  addToCart: (productId: string, quantity: number, language: Locale) => Promise<CartResponse>,
): Promise<CartResponse> {
  return addToCart(product.id, 1, locale);
}

export function applyAddedCartChoice(
  state: ProductCartNavigationState,
  choice: AddedCartChoice,
): void {
  state.view = choice === 'continue' ? 'catalog' : 'cart';
  if (choice === 'continue') state.selected = null;
}
