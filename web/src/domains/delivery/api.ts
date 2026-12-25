import { api, save, withParams, type Query } from '../../shared/api';
import type { CODInput, DeliveryInput, Shipment, ShipmentList, StatusInput } from '../../shared/types.gen';

export const shipments = (params: Record<string, string | undefined>) => withParams<ShipmentList>('/api/shipments', params);
export const shipment = (id: string): Query<Shipment> => '/api/shipments/' + id;
export const saveShipment = (id: string | undefined, data: DeliveryInput) => save<Shipment>('/api/shipments', id, data);
export const moveShipment = (id: string, data: StatusInput) => api<Shipment>(`/api/shipments/${id}/status`, 'POST', data);
export const takeCOD = (id: string, data: CODInput) => api<Shipment>(`/api/shipments/${id}/cod`, 'POST', data);
