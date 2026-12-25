import type { DeliveryStatus } from '../../shared/types.gen';

type Per<T> = Record<DeliveryStatus, T>;
export const SHIP: Per<string> = { pending: 'Chờ xử lý', handed: 'Đã bàn giao', shipping: 'Đang giao', delivered: 'Đã giao', failed: 'Giao thất bại', returned: 'Đã hoàn về', cancelled: 'Đã hủy' };
export const SHIP_ACTION: Per<string> = { pending: '', handed: 'Bàn giao đơn vị giao', shipping: 'Bắt đầu giao', delivered: 'Đã giao xong', failed: 'Giao thất bại', returned: 'Nhận hàng hoàn về', cancelled: 'Hủy vận đơn' };
export const SHIP_TONES: Per<string> = { pending: 'gray', handed: 'blue', shipping: 'blue', delivered: 'green', failed: 'red', returned: 'amber', cancelled: 'gray' };
