export function createOrder(items) {
  const total = items.reduce((sum, item) => sum + item.price * item.qty, 0);
  return { items, total };
}
