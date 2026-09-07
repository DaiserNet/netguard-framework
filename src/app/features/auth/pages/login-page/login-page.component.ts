import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthFacade } from '../../../../core/auth/facades/auth.facade';
import { LoginRequest } from '../../../../core/auth/models/auth.model';
import { LoginCardComponent } from '../../components/login-card/login-card.component';

@Component({
  selector: 'app-login-page',
  standalone: true,
  imports: [LoginCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="login-page">
      <!-- Background Ambient Grid Graphic -->
      <div class="bg-grid-layer" aria-hidden="true"></div>

      <!-- Radial Ambient Glow -->
      <div class="ambient-glow" aria-hidden="true"></div>

      <!-- Main Login Container -->
      <main class="login-card-wrapper">
        <app-login-card
          [isLoading]="authFacade.isLoading()"
          [error]="authFacade.error()"
          (login)="onLogin($event)"
        />
      </main>

      <!-- Footer Note -->
      <footer class="login-footer">
        <span class="footer-badge">
          <span class="live-dot" aria-hidden="true"></span>
          NetGuard-ESP &bull; Plataforma de Auditoría de Segmentación en Laboratorio Air-Gapped
        </span>
      </footer>
    </div>
  `,
  styles: [
    `
      .login-page {
        font-family: inherit;
        min-height: 100vh;
        background-color: #020617;
        display: flex;
        flex-direction: column;
        justify-content: center;
        align-items: center;
        padding: 1.5rem;
        position: relative;
        overflow: hidden;
      }

      .bg-grid-layer {
        position: absolute;
        inset: 0;
        background-size: 32px 32px;
        background-image:
          linear-gradient(to right, rgba(255, 255, 255, 0.04) 1px, transparent 1px),
          linear-gradient(to bottom, rgba(255, 255, 255, 0.04) 1px, transparent 1px);
        pointer-events: none;
      }

      .ambient-glow {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        width: 32rem;
        height: 32rem;
        background: radial-gradient(circle, rgba(37, 99, 235, 0.15) 0%, rgba(6, 182, 212, 0.04) 50%, transparent 70%);
        border-radius: 50%;
        filter: blur(48px);
        pointer-events: none;
      }

      .login-card-wrapper {
        position: relative;
        z-index: 10;
        width: 100%;
        max-width: 28rem;
        margin-top: auto;
        margin-bottom: auto;
        padding-top: 1rem;
        padding-bottom: 1rem;
      }

      .login-footer {
        position: relative;
        z-index: 10;
        text-align: center;
        padding: 1rem 0;
      }

      .footer-badge {
        display: inline-flex;
        align-items: center;
        gap: 0.5rem;
        font-size: 0.6875rem;
        color: #64748b;
        letter-spacing: 0.01em;
      }

      .live-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background-color: #10b981;
        box-shadow: 0 0 6px #10b981;
      }
    `,
  ],
})
export class LoginPageComponent implements OnInit {
  readonly authFacade = inject(AuthFacade);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  ngOnInit(): void {
    if (this.authFacade.isAuthenticated()) {
      const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl') || '/dashboard';
      this.router.navigateByUrl(returnUrl);
    }
  }

  onLogin(credentials: LoginRequest): void {
    this.authFacade.login(credentials).subscribe({
      next: () => {
        const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl') || '/dashboard';
        this.router.navigateByUrl(returnUrl);
      },
      error: () => {
        // Handled by facade and displayed via error signal
      },
    });
  }
}
