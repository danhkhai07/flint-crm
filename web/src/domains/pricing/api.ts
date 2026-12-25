import { api, save, type Query } from '../../shared/api';
import type { Book, BookInput, DoneReply } from '../../shared/types.gen';

export const books: Query<Book[]> = '/api/price-books';
export const saveBook = (id: string | undefined, data: BookInput) => save<Book>('/api/price-books', id, data);
export const deleteBook = (id: string) => api<DoneReply>('/api/price-books/' + id, 'DELETE');
