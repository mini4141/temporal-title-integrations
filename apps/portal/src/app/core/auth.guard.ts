import type { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';
import type { Role } from './models';

/** Sends the token to our own API only. */
export const bearerToken: HttpInterceptorFn = (req, next) => {
  const token = inject(AuthService).token;
  return next(
    token && req.url.startsWith('/api/') ? req.clone({ setHeaders: { authorization: `Bearer ${token}` } }) : req,
  );
};

export const signedIn: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  if (auth.me()) return true;
  await auth.signIn(state.url);
  return false;
};

/** Hides the page. The API checks the role again. */
export const withRole =
  (role: Role): CanActivateFn =>
  () =>
    inject(AuthService).hasRole(role) || inject(Router).createUrlTree(['/orders']);
