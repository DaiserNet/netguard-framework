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
    <div class="login-page min-h-screen bg-slate-950 flex flex-col justify-center items-center p-4 relative overflow-hidden">
      <!-- Background Ambient Grid Graphic -->
      <div class="absolute inset-0 bg-grid opacity-20 pointer-events-none"></div>

      <!-- Main Login Container -->
      <div class="relative z-10 w-full max-w-md my-auto">
        <app-login-card
          [isLoading]="authFacade.isLoading()"
          [error]="authFacade.error()"
          (login)="onLogin($event)"
        />
      </div>

      <!-- Footer Note -->
      <div class="relative z-10 text-center py-4 text-[11px] text-slate-500">
        NetGuard-ESP &bull; Plataforma de Auditoría de Segmentación en Laboratorio Air-Gapped
      </div>
    </div>
  `,
  styles: [
    `
      .login-page {
        font-family: inherit;
      }
      .min-h-screen {
        min-height: 100vh;
      }
      .bg-slate-950 {
        background-color: #020617;
      }
      .flex {
        display: flex;
      }
      .flex-col {
        flex-direction: column;
      }
      .justify-center {
        justify-content: center;
      }
      .items-center {
        align-items: center;
      }
      .p-4 {
        padding: 1rem;
      }
      .py-4 {
        padding-top: 1rem;
        padding-bottom: 1rem;
      }
      .relative {
        position: relative;
      }
      .absolute {
        position: absolute;
      }
      .inset-0 {
        top: 0;
        right: 0;
        bottom: 0;
        left: 0;
      }
      .z-10 {
        z-index: 10;
      }
      .w-full {
        width: 100%;
      }
      .max-w-md {
        max-width: 28rem;
      }
      .my-auto {
        margin-top: auto;
        margin-bottom: auto;
      }
      .overflow-hidden {
        overflow: hidden;
      }
      .opacity-20 {
        opacity: 0.2;
      }
      .pointer-events-none {
        pointer-events: none;
      }
      .text-center {
        text-align: center;
      }
      .text-slate-500 {
        color: #64748b;
      }
      .text-\\[11px\\] {
        font-size: 11px;
      }
      .bg-grid {
        background-size: 32px 32px;
        background-image: linear-gradient(to right, rgba(255, 255, 255, 0.05) 1px, transparent 1px),
          linear-gradient(to bottom, rgba(255, 255, 255, 0.05) 1px, transparent 1px);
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
