import { Directive, effect, inject, input, TemplateRef, ViewContainerRef } from '@angular/core';
import { AuthService } from './auth.service';
import type { Role } from './models';

/** `<a *appIfRole="'admin'">` renders only for that role. */
@Directive({ selector: '[appIfRole]' })
export class IfRoleDirective {
  readonly appIfRole = input.required<Role>();

  constructor() {
    const auth = inject(AuthService);
    const template = inject(TemplateRef);
    const container = inject(ViewContainerRef);
    effect(() => {
      container.clear();
      if (auth.role() === this.appIfRole()) container.createEmbeddedView(template);
    });
  }
}
