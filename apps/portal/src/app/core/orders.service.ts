import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map, type Observable } from 'rxjs';
import type { NewOrder, Order, OrderDetail, Report } from './models';

const DETAIL = `query Order($id: ID!) {
  order(id: $id) {
    id number parcel address county state source releasedBy escalatedAt createdAt updatedAt
    providers { provider state attempts error }
    document { version body editedBy }
    payloads { provider protocol receivedAt }
    notifications { channel sentAt }
    events { id type data at }
  }
}`;

@Injectable({ providedIn: 'root' })
export class OrdersService {
  readonly #http = inject(HttpClient);

  list(filter: { q: string; state: string }): Observable<Order[]> {
    const params = Object.fromEntries(Object.entries(filter).filter(([, value]) => value));
    return this.#http.get<Order[]>('/api/orders', { params });
  }

  create(order: NewOrder): Observable<Order> {
    return this.#http.post<Order>('/api/orders', order);
  }

  detail(id: string): Observable<OrderDetail> {
    return this.#http
      .post<{ data: { order: OrderDetail } | null; errors?: { message: string }[] }>('/api/graphql', {
        query: DETAIL,
        variables: { id },
      })
      .pipe(
        map(({ data, errors }) => {
          if (!data?.order) throw new Error(errors?.[0]?.message ?? 'order not found');
          return data.order;
        }),
      );
  }

  save(id: string, baseVersion: number, body: Report): Observable<{ version: number }> {
    return this.#http.put<{ version: number }>(`/api/orders/${id}/document`, { baseVersion, body });
  }

  release(id: string): Observable<unknown> {
    return this.#http.post(`/api/orders/${id}/release`, {});
  }
}
