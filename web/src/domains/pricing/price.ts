import type { App, Book, CustomerRow } from '../../shared/types.gen';
// Selling prices as the screens show them. The server works them out again (internal/pricing) and has the last word.
// A running price book of the customer, then of the customer's group.
type Buyer = Pick<CustomerRow, 'id' | 'group_id'>;
export interface Priced { id: string; price: number }
export const bookFor = (books: Book[] | null | undefined, c: Buyer | null | undefined): Book | undefined => !c ? undefined : c && (books?.find((b) => b.running && b.customers.includes(c.id)) ?? books?.find((b) => b.running && b.groups.includes(c.group_id)));
export function bookPrice(item: Priced, book: Pick<Book, 'percent' | 'prices'> | null | undefined, rounding = 1) {
  if (!book) return item.price;
  return book.prices[item.id] ?? Math.round(item.price * (1 + book.percent / 100) / rounding) * rounding;
}
// With a price book the book is the final price; otherwise the group discount applies.
export const linePrice = (item: Priced, book: Book | undefined, customer: Buyer | null | undefined, config: App) => ({ unit_price: bookPrice(item, book, config.priceRounding),
  discount_pct: book ? 0 : config.customerGroups.find((g) => g.id === customer?.group_id)?.discount ?? 0 });
export const lineAmount = (l: { qty: number | string; unit_price: number; discount_pct: number | string }) => Math.round((Number(l.qty) || 0) * l.unit_price * (1 - (Number(l.discount_pct) || 0) / 100));
