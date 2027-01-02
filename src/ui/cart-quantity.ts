export function changeCartQuantity(quantity: number, change: number): number | undefined {
  if (!Number.isSafeInteger(quantity) || quantity < 1) return undefined;
  if (change !== -1 && change !== 1) return undefined;

  const nextQuantity = quantity + change;
  return Number.isSafeInteger(nextQuantity) && nextQuantity > 0
    ? nextQuantity
    : undefined;
}
