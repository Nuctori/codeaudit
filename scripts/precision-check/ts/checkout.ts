import { roundCents } from './pricing';

export function checkout(subtotal: number): number {
  const discount = (amount: number) => amount * 0.9;
  const net = discount(subtotal);
  return roundCents(net);
}

export function preview(subtotal: number): number {
  return checkout(subtotal);
}
