import { Injectable, inject, signal } from '@angular/core';
import { defer, finalize, Observable, repeat, retry, share, tap } from 'rxjs';
import { AuthService } from './auth.service';
import type { LiveEvent } from './models';

/**
 * Server-Sent Events read with fetch, because EventSource cannot send an Authorization header and a token
 * must not end up in a URL. One connection is shared by all subscribers.
 */
@Injectable({ providedIn: 'root' })
export class LiveService {
  readonly #auth = inject(AuthService);
  readonly connected = signal(false);

  readonly events$: Observable<LiveEvent> = defer(() => this.#read()).pipe(
    tap({ error: () => this.connected.set(false), complete: () => this.connected.set(false) }),
    retry({ delay: 2000 }),
    repeat({ delay: 1000 }),
    finalize(() => this.connected.set(false)),
    share(),
  );

  #read(): Observable<LiveEvent> {
    return new Observable((subscriber) => {
      const abort = new AbortController();
      const run = async () => {
        const response = await fetch('/api/events', {
          headers: { authorization: `Bearer ${this.#auth.token}` },
          signal: abort.signal,
        });
        if (!response.ok || !response.body) throw new Error(`event stream answered ${response.status}`);
        this.connected.set(true);
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          const messages = buffer.split('\n\n');
          buffer = messages.pop() ?? '';
          for (const message of messages) {
            const data = message.split('\n').find((line) => line.startsWith('data: '));
            if (data) subscriber.next(JSON.parse(data.slice(6)));
          }
        }
        subscriber.complete();
      };
      run().catch((err) => subscriber.error(err));
      return () => abort.abort();
    });
  }
}
