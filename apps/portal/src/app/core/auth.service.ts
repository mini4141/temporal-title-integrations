import { HttpClient } from '@angular/common/http';
import { computed, Injectable, inject, signal } from '@angular/core';
import { InMemoryWebStorage, UserManager, WebStorageStateStore } from 'oidc-client-ts';
import { firstValueFrom } from 'rxjs';
import type { Me, Role, Theme } from './models';

/**
 * Authorization code flow with PKCE. Tokens stay in memory only: a reload signs in again through the
 * session at the identity provider. Session storage holds just the short-lived sign-in state.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  readonly #http = inject(HttpClient);
  #users!: UserManager;
  #token: string | undefined;
  readonly me = signal<Me | undefined>(undefined);
  readonly role = computed(() => this.me()?.role);

  get token(): string | undefined {
    return this.#token;
  }

  async start(): Promise<void> {
    const config = await firstValueFrom(
      this.#http.get<{ authority: string; clientId: string; scope: string }>('/api/config'),
    );
    this.#users = new UserManager({
      authority: config.authority,
      client_id: config.clientId,
      scope: config.scope,
      redirect_uri: `${location.origin}/callback`,
      post_logout_redirect_uri: location.origin,
      userStore: new WebStorageStateStore({ store: new InMemoryWebStorage() }),
      stateStore: new WebStorageStateStore({ store: sessionStorage }),
      automaticSilentRenew: true,
    });
    this.#users.events.addUserLoaded((user) => {
      this.#token = user.access_token;
    });
    this.#users.events.addAccessTokenExpired(() => this.signIn());
  }

  async signIn(returnTo = location.pathname): Promise<void> {
    await this.#users.signinRedirect({ state: returnTo });
  }

  /** Finishes the redirect and returns the page the user wanted. */
  async finishSignIn(): Promise<string> {
    const user = await this.#users.signinRedirectCallback();
    this.#token = user.access_token;
    await this.reload();
    return typeof user.state === 'string' && user.state.startsWith('/') ? user.state : '/orders';
  }

  async reload(): Promise<void> {
    const me = await firstValueFrom(this.#http.get<Me>('/api/me'));
    applyTheme(me.tenant.theme);
    this.me.set(me);
  }

  signOut(): Promise<void> {
    return this.#users.signoutRedirect();
  }

  hasRole(role: Role): boolean {
    return this.role() === role;
  }
}

/** White label: the tenant's colours replace two design tokens, all other shades are mixed from them in SCSS. */
export function applyTheme(theme: Theme): void {
  document.documentElement.style.setProperty('--brand-primary', theme.primary);
  document.documentElement.style.setProperty('--brand-accent', theme.accent);
}
