export type Role = 'admin' | 'reviewer';
export type OrderState = 'new' | 'gathering' | 'review' | 'released';

export interface Theme {
  primary: string;
  accent: string;
  mark: string;
}
export interface Me {
  user: string;
  role: Role;
  tenant: { slug: string; name: string; theme: Theme };
}
export interface ProviderRequest {
  provider: string;
  state: 'running' | 'retrying' | 'done' | 'rejected';
  attempts: number;
  error: string | null;
}
export interface Order {
  id: string;
  number: string;
  parcel: string;
  address: string;
  county: string;
  state: OrderState;
  source: string;
  releasedBy: string | null;
  escalatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  version: number | null;
  providers: ProviderRequest[];
}
export interface NewOrder {
  number: string;
  parcel: string;
  address: string;
  county: string;
}
export interface Report {
  property: { parcel: string; address: string; county: string };
  taxes: { year: number; amountDueCents: number; status: 'paid' | 'due' | 'delinquent' } | null;
  deeds: { instrument: string; grantor: string; grantee: string; recordedOn: string }[];
  liens: { holder: string; amountCents: number }[];
  judgments: { caseNumber: string; debtor: string; amountCents: number; filedOn: string }[];
  missing: string[];
  notes: string;
}
export interface OrderEvent {
  id: number;
  type: string;
  data: Record<string, unknown>;
  at: string;
}
export interface OrderDetail extends Order {
  document: { version: number; body: Report; editedBy: string } | null;
  payloads: { provider: string; protocol: string; receivedAt: string }[];
  notifications: { channel: string; sentAt: string | null }[];
  events: OrderEvent[];
}
export interface LiveEvent extends OrderEvent {
  orderId: string;
}
