import { DatePipe } from '@angular/common';
import { type HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, inject, input, type OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { type FormGroup, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { auditTime, filter, type Observable, startWith, switchMap } from 'rxjs';
import { LiveService } from '../core/live.service';
import type { OrderDetail, OrderEvent } from '../core/models';
import { OrdersService } from '../core/orders.service';
import { type Column, type ReportForm, reportForm, rowGroup, SECTIONS, toReport } from './report-form';

@Component({
  selector: 'app-review',
  imports: [ReactiveFormsModule, RouterLink, DatePipe],
  templateUrl: './review.component.html',
})
export class ReviewComponent implements OnInit {
  readonly id = input.required<string>();
  readonly #orders = inject(OrdersService);
  readonly #live = inject(LiveService);
  readonly #destroyed = inject(DestroyRef);

  readonly sections = SECTIONS;
  readonly order = signal<OrderDetail | undefined>(undefined);
  readonly message = signal('');
  readonly busy = signal(false);
  form: ReportForm | undefined;
  #version = 0;

  ngOnInit() {
    this.#live.events$
      .pipe(
        filter((event) => event.orderId === this.id()),
        auditTime(200),
        startWith(null),
        switchMap(() => this.#orders.detail(this.id())),
        takeUntilDestroyed(this.#destroyed),
      )
      .subscribe((order) => this.#show(order));
  }

  /** A new document version replaces the form, but never while the reviewer has unsaved changes. */
  #show(order: OrderDetail) {
    this.order.set(order);
    if (order.document && order.document.version !== this.#version && !this.form?.dirty) {
      this.#version = order.document.version;
      this.form = reportForm(order.document.body);
    }
    if (order.state === 'released') this.form?.disable();
  }

  rows(key: 'deeds' | 'liens' | 'judgments'): FormGroup[] {
    return this.form?.controls[key].controls ?? [];
  }
  add(key: 'deeds' | 'liens' | 'judgments', columns: readonly Column[]) {
    this.form?.controls[key].push(rowGroup(columns));
    this.form?.markAsDirty();
  }
  remove(key: 'deeds' | 'liens' | 'judgments', index: number) {
    this.form?.controls[key].removeAt(index);
    this.form?.markAsDirty();
  }

  save() {
    const form = this.form;
    if (!form) return;
    form.markAllAsTouched();
    if (form.invalid) return;
    const body = toReport(form, this.order()?.document?.body.missing ?? []);
    this.#run(this.#orders.save(this.id(), this.#version, body), (saved) => {
      this.#version = (saved as { version: number }).version;
      form.markAsPristine();
      this.message.set(`Saved as version ${this.#version}.`);
    });
  }

  release() {
    this.#run(this.#orders.release(this.id()), () => this.message.set('Release requested.'));
  }

  #run(call: Observable<unknown>, done: (result: unknown) => void) {
    this.busy.set(true);
    call.pipe(takeUntilDestroyed(this.#destroyed)).subscribe({
      next: (result) => {
        this.busy.set(false);
        done(result);
      },
      error: (err: HttpErrorResponse) => {
        this.busy.set(false);
        this.message.set(`Not saved: ${err.error?.error ?? 'the server did not answer'}.`);
      },
    });
  }

  describe(event: OrderEvent): string {
    const d = event.data;
    const provider = `${d.provider} (attempt ${d.attempts})`;
    switch (event.type) {
      case 'order.gathering':
        return 'Asking the providers';
      case 'provider.running':
        return `Asked ${provider}`;
      case 'provider.retrying':
        return `No answer from ${provider}: ${d.error}`;
      case 'provider.rejected':
        return `Rejected ${provider}: ${d.error}`;
      case 'provider.done':
        return `Received ${provider}`;
      case 'order.review':
        return 'Report ready for review';
      case 'order.escalated':
        return 'Review is overdue';
      case 'document.saved':
        return `Version ${d.version} saved by ${d.by}`;
      case 'order.released':
        return `Released by ${d.by}`;
      case 'notification.sent':
        return `Notified by ${d.channel}`;
      default:
        return event.type;
    }
  }
}
