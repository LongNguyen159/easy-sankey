import { Component, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { WebError } from '../../data/web-runtime';

@Component({
  selector: 'app-web-startup',
  imports: [MatButtonModule, MatCardModule, MatIconModule, MatProgressSpinnerModule],
  templateUrl: './web-startup.component.html',
  styleUrl: './web-startup.component.scss',
})
export class WebStartupComponent {
  protected readonly secureContext = window.isSecureContext;
  protected readonly failure = signal<{ message: string; canRetry: boolean; returning: boolean } | null>(null);
  protected readonly loginUrl = '/oauth/login?' + new URLSearchParams({
    returnTo: location.pathname + location.hash,
  });
  private readonly signIn: string | null;

  constructor() {
    const url = new URL(location.href);
    this.signIn = url.searchParams.get('signin');
    if (this.signIn !== null) {
      url.searchParams.delete('signin');
      history.replaceState(history.state, '', url);
    }
  }

  showFailure(error: unknown): void {
    const needsSignIn = error instanceof WebError && error.status === 401 && error.phase === 'session';
    const signIn = needsSignIn ? this.signIn : null;
    const returning = signIn === 'expired' || signIn === 'failed';
    const message = signIn === 'expired' ? 'Your session has ended.'
      : signIn === 'failed' ? 'Google sign-in couldn’t be completed.'
      : needsSignIn ? ''
      : error instanceof Error ? error.message : 'Easy Sankey couldn’t open.';
    this.failure.set({ message, returning, canRetry: !needsSignIn });
  }

  protected retry(): void {
    location.reload();
  }
}
