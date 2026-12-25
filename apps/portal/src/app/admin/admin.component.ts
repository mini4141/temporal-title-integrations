import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthService, applyTheme } from '../core/auth.service';

interface Summary {
  states: { state: string; count: number }[];
  providers: { provider: string; requests: number; attempts: number; rejected: number }[];
}

@Component({
  selector: 'app-admin',
  imports: [ReactiveFormsModule],
  template: `
    <section class="page">
      <div class="page__head"><h1>Admin</h1></div>
      @if (message()) { <p class="notice" role="status">{{ message() }}</p> }
      <form class="panel form-grid" [formGroup]="form" (ngSubmit)="save()">
        <h2 class="field--full">Branding</h2>
        <label class="field field--wide">Name<input formControlName="name" /></label>
        <label class="field">Mark<input formControlName="mark" maxlength="2" /></label>
        <label class="field">Primary colour<input type="color" formControlName="primary" /></label>
        <label class="field">Accent colour<input type="color" formControlName="accent" /></label>
        <button type="submit" class="button" [disabled]="form.invalid">Save branding</button>
      </form>
      @if (summary(); as s) {
        <div class="panel">
          <h2>Providers</h2>
          <table class="grid">
            <thead><tr><th>Provider</th><th class="num">Orders</th><th class="num">Attempts</th><th class="num">Rejected</th></tr></thead>
            <tbody>
              @for (p of s.providers; track p.provider) {
                <tr>
                  <td data-label="Provider">{{ p.provider }}</td>
                  <td data-label="Orders" class="num">{{ p.requests }}</td>
                  <td data-label="Attempts" class="num">{{ p.attempts }}</td>
                  <td data-label="Rejected" class="num">{{ p.rejected }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
})
export class AdminComponent {
  readonly #http = inject(HttpClient);
  readonly #auth = inject(AuthService);
  readonly message = signal('');
  readonly summary = toSignal(this.#http.get<Summary>('/api/admin/summary'));
  readonly #tenant = this.#auth.me()?.tenant;
  readonly form = inject(NonNullableFormBuilder).group({
    name: [this.#tenant?.name ?? '', [Validators.required, Validators.maxLength(60)]],
    mark: [this.#tenant?.theme.mark ?? '', Validators.required],
    primary: [this.#tenant?.theme.primary ?? '#000000'],
    accent: [this.#tenant?.theme.accent ?? '#000000'],
  });

  save() {
    const { name, ...theme } = this.form.getRawValue();
    this.#http.put('/api/admin/tenant', { name, theme }).subscribe({
      next: async () => {
        applyTheme(theme);
        await this.#auth.reload();
        this.message.set('Branding saved.');
      },
      error: () => this.message.set('Branding was not saved.'),
    });
  }
}
