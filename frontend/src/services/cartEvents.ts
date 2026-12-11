export const CART_UPDATED_EVENT = 'vfit:cart-updated';

export function emitCartUpdated(totalQuantity?: number): void {
  window.dispatchEvent(new CustomEvent(CART_UPDATED_EVENT, { detail: { totalQuantity } }));
}
