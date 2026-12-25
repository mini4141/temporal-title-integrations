import { Component, inject, type OnInit } from '@angular/core';
import { Router, type Routes } from '@angular/router';
import { signedIn, withRole } from './core/auth.guard';
import { AuthService } from './core/auth.service';

@Component({ selector: 'app-callback', template: '<p class="page">Signing in…</p>' })
class CallbackComponent implements OnInit {
  readonly #auth = inject(AuthService);
  readonly #router = inject(Router);

  async ngOnInit() {
    const target = await this.#auth.finishSignIn().catch(() => '/orders');
    await this.#router.navigateByUrl(target, { replaceUrl: true });
  }
}

export const routes: Routes = [
  { path: 'callback', component: CallbackComponent },
  {
    path: 'orders',
    canActivate: [signedIn],
    loadComponent: () => import('./dashboard/dashboard.component').then((m) => m.DashboardComponent),
  },
  {
    path: 'orders/:id',
    canActivate: [signedIn],
    loadComponent: () => import('./review/review.component').then((m) => m.ReviewComponent),
  },
  {
    path: 'admin',
    canActivate: [signedIn, withRole('admin')],
    loadComponent: () => import('./admin/admin.component').then((m) => m.AdminComponent),
  },
  { path: '**', redirectTo: 'orders' },
];
