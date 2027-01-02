import type {
  CartResponse,
  CatalogProduct,
} from '../api/types.ts';

export interface CartMutationState {
  cart: CartResponse;
  cartMutationPending: boolean;
  cartMutationError: string | null;
}

export function createCartMutationState(cart: CartResponse): CartMutationState {
  return {
    cart,
    cartMutationPending: false,
    cartMutationError: null,
  };
}

export function getCartDisplayState(cart: CartResponse): 'empty' | 'populated' {
  return cart.items.length === 0 ? 'empty' : 'populated';
}

export function isCartItemAvailable(
  productId: string,
  products: CatalogProduct[],
): boolean {
  return products.some((product) => product.id === productId && product.available);
}

export function canSubmitCart(
  cart: CartResponse,
  products: CatalogProduct[],
): boolean {
  return getCartDisplayState(cart) === 'populated'
    && cart.items.every((item) => isCartItemAvailable(item.product_id, products));
}

export async function runCartMutation(
  state: CartMutationState,
  mutation: () => Promise<CartResponse>,
  errorMessage: string,
): Promise<boolean> {
  if (state.cartMutationPending) return false;

  state.cartMutationPending = true;
  state.cartMutationError = null;
  try {
    state.cart = await mutation();
    return true;
  } catch {
    state.cartMutationError = errorMessage;
    return false;
  } finally {
    state.cartMutationPending = false;
  }
}
