import { Component, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthFacade } from './core/auth/facades/auth.facade';
import { IconComponent } from './shared/components/icon/icon.component';

@Component({
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  readonly authFacade = inject(AuthFacade);
  protected readonly title = signal('Netguard Framework');
}
