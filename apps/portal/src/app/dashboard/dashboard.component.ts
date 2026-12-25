import { DatePipe } from '@angular/common';
import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { auditTime, catchError, debounceTime, EMPTY, merge, startWith, switchMap } from 'rxjs';
import { LiveService } from '../core/live.service';
import type { Order } from '../core/models';
import { OrdersService } from '../core/orders.service';

type SortKey = 'number' | 'address' | 'county' | 'state' | 'updatedAt';

@Component({
  selector: 'app-dashboard',
  imports: [ReactiveFormsModule, RouterLink, DatePipe],
  templateUrl: './dashboard.component.html',
})
export class DashboardComponent {
  readonly #orders = inject(OrdersService);
  readonly #destroyed = inject(DestroyRef);
  readonly live = inject(LiveService);
  readonly #fb = inject(NonNullableFormBuilder);

  readonly filter = this.#fb.group({ q: '', state: '' });
  readonly create = this.#fb.group({
    number: ['', [Validators.required, Validators.pattern(/^[A-Za-z0-9-]{3,30}$/)]],
    parcel: ['', [Validators.required, Validators.maxLength(30)]],
    address: ['', [Validators.required, Validators.maxLength(120)]],
    county: ['', [Validators.required, Validators.maxLength(40)]],
  });
  readonly creating = signal(false);
  readonly message = signal('');
  readonly sort = signal<{ key: SortKey; down: boolean }>({ key: 'updatedAt', down: true });
  readonly columns: { key: SortKey; label: string }[] = [
    { key: 'number', label: 'Order' },
    { key: 'address', label: 'Property' },
    { key: 'county', label: 'County' },
    { key: 'state', label: 'State' },
  ];

  /** The list reloads when the filter changes or something happened to an order of this tenant. */
  readonly #list = toSignal(
    merge(this.filter.valueChanges.pipe(debounceTime(200)), this.live.events$.pipe(auditTime(300))).pipe(
      startWith(null),
      switchMap(() => this.#orders.list(this.filter.getRawValue()).pipe(catchError(() => EMPTY))),
    ),
    { initialValue: [] as Order[] },
  );
  readonly rows = computed(() => {
    const { key, down } = this.sort();
    const sorted = [...this.#list()].sort((a, b) => a[key].localeCompare(b[key]));
    return down ? sorted.reverse() : sorted;
  });
  readonly counts = computed(() => {
    const count = (state: string) => this.#list().filter((o) => o.state === state).length;
    return [
      { label: 'Gathering', value: count('gathering') },
      { label: 'Waiting for review', value: count('review') },
      { label: 'Released', value: count('released') },
    ];
  });

  sortBy(key: SortKey) {
    this.sort.update((s) => ({ key, down: s.key === key ? !s.down : false }));
  }
  ariaSort(key: SortKey) {
    if (this.sort().key !== key) return 'none';
    return this.sort().down ? 'descending' : 'ascending';
  }

  submit() {
    this.create.markAllAsTouched();
    if (this.create.invalid) return;
    this.#orders
      .create(this.create.getRawValue())
      .pipe(takeUntilDestroyed(this.#destroyed))
      .subscribe({
        next: (order) => {
          this.message.set(`Order ${order.number} started.`);
          this.create.reset();
          this.creating.set(false);
        },
        error: () => this.message.set('The order could not be started. Check the values and try again.'),
      });
  }
}
