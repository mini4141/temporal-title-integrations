import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from './core/auth.service';
import { IfRoleDirective } from './core/if-role.directive';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IfRoleDirective],
  template: `
    @if (auth.me(); as me) {
      <header class="topbar">
        <a class="brand" routerLink="/orders">
          <span class="brand__mark" aria-hidden="true">{{ me.tenant.theme.mark }}</span>
          <span class="brand__name">{{ me.tenant.name }}</span>
        </a>
        <nav class="topbar__nav" aria-label="Main">
          <a routerLink="/orders" routerLinkActive="is-active">Orders</a>
          <a *appIfRole="'admin'" routerLink="/admin" routerLinkActive="is-active">Admin</a>
        </nav>
        <span class="topbar__user">{{ me.user }} <small>{{ me.role }}</small></span>
        <button type="button" class="button button--quiet-inverse" (click)="auth.signOut()">Sign out</button>
      </header>
    }
    <main><router-outlet /></main>
  `,
})
export class AppComponent {
  readonly auth = inject(AuthService);
}
