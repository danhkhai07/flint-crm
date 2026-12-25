import { api, save, withParams, type Query } from '../../shared/api';
import type { AssignInput, Badge, CountReply, CrmCustomerDetail, CrmCustomerInput, CrmMoveInput, CustomerList, DealInput, DealList, DealView, DoneInput, DoneReply, Duplicates, IDReply, IntakeKey, MergeInput, NoteInput, OpenDeal, PlanInput, Report, TaskInput, TaskList, TaskRow, Today } from '../../shared/types.gen';

type Params = Record<string, string | number | undefined | null | false>;
export const today = (owner: string) => withParams<Today>('/api/crm/today', { owner });
export const badge: Query<Badge> = '/api/crm/badge';
export const report = (params: Params) => withParams<Report>('/api/crm/reports', params);

export const people = (params: Params) => withParams<CustomerList>('/api/crm/customers', params);
export const peopleCsv = (params: Params) => withParams<string>('/api/crm/customers.csv', params);
export const person = (id: string): Query<CrmCustomerDetail> => '/api/crm/customers/' + id;
export const savePerson = (id: string | undefined, data: CrmCustomerInput) => save<IDReply>('/api/crm/customers', id, data);
export const claim = (id: string) => api<IDReply>(`/api/crm/customers/${id}/claim`, 'POST', {});
export const startPlan = (id: string, data: PlanInput) => api<CountReply>(`/api/crm/customers/${id}/plan`, 'POST', data);
export const assign = (data: AssignInput) => api<CountReply>('/api/crm/assign', 'POST', data);
export const duplicates: Query<Duplicates[]> = '/api/crm/duplicates';
export const merge = (data: MergeInput) => api<IDReply>('/api/crm/merge', 'POST', data);

export const deals = (params: Params) => withParams<DealList>('/api/crm/deals', params);
export const dealsCsv = (params: Params) => withParams<string>('/api/crm/deals.csv', params);
export const deal = (id: string): Query<DealView> => '/api/crm/deals/' + id;
export const openDeals = (customer: string): Query<OpenDeal[]> => '/api/crm/open-deals/' + customer;
export const saveDeal = (id: string | undefined, data: DealInput) => save<DealView>('/api/crm/deals', id, data);
export const moveDeal = (id: string, data: CrmMoveInput) => api<DealView>(`/api/crm/deals/${id}/move`, 'POST', data);
export const deleteDeal = (id: string) => api<DoneReply>('/api/crm/deals/' + id, 'DELETE');

export const tasks = (params: Params) => withParams<TaskList>('/api/crm/tasks', params);
export const saveTask = (id: string | undefined, data: TaskInput) => save<TaskRow>('/api/crm/tasks', id, data);
export const finishTask = (id: string, data: DoneInput) => api<IDReply>(`/api/crm/tasks/${id}/done`, 'POST', data);
export const reopenTask = (id: string) => api<TaskRow>(`/api/crm/tasks/${id}/reopen`, 'POST', {});
export const deleteTask = (id: string) => api<DoneReply>('/api/crm/tasks/' + id, 'DELETE');
export const writeNote = (data: NoteInput) => api<IDReply>('/api/crm/notes', 'POST', data);
export const deleteNote = (id: string) => api<DoneReply>('/api/crm/notes/' + id, 'DELETE');

/** Where forms outside send new customers, and the key they send along. */
export const INTAKE = '/api/crm/intake';
export const intakeKey: Query<IntakeKey> = '/api/crm/intake-key';
export const newIntakeKey = () => api<IntakeKey>('/api/crm/intake-key', 'POST', {});
