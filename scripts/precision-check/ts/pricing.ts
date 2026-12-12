export function roundCents(value: number): number {
  return Math.round(value * 100);
}

// A real but unused declaration: a same-name local must not bind here.
export function discount(value: number): number {
  return value;
}
