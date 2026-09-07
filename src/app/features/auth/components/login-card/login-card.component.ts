import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LoginRequest } from '../../../../core/auth/models/auth.model';

@Component({
  selector: 'app-login-card',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="login-card-container">
      <!-- Card Top Accent Bar -->
      <div class="card-top-accent"></div>

      <div class="card-inner">
        <!-- Header & Branding -->
        <header class="card-header">
          <div class="brand-badge-wrapper">
            <div class="brand-badge" aria-hidden="true">
              <svg class="brand-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
                <circle cx="12" cy="11" r="2.5" fill="currentColor" stroke="none"></circle>
                <path d="M12 8.5v-1.5M12 15.5v-2M9.5 11h-2M16.5 11h-2"></path>
              </svg>
            </div>
            <span class="system-tag">
              <span class="pulse-indicator"></span>
              NetGuard-ESP &bull; Acceso Seguro
            </span>
          </div>

          <div class="title-group">
            <h2 class="card-title">Acceso de Operador</h2>
            <p class="card-subtitle">
              Plataforma de auditoría física distribuida para verificación de segmentación de red
            </p>
          </div>
        </header>

        <!-- Error Alert -->
        @if (error(); as err) {
          <div
            class="error-alert"
            role="alert"
            data-testid="login-error-alert"
          >
            <div class="error-icon-wrapper" aria-hidden="true">
              <svg viewBox="0 0 20 20" fill="currentColor">
                <path fill-rule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clip-rule="evenodd" />
              </svg>
            </div>
            <div class="error-body">
              <p class="error-title">Error de autenticación</p>
              <p class="error-message">{{ err }}</p>
            </div>
          </div>
        }

        <!-- Form -->
        <form (ngSubmit)="onSubmit()" class="login-form">
          <!-- Username Field -->
          <div class="form-group">
            <label for="username" class="field-label">
              <span>Nombre de Usuario</span>
              <span class="required-indicator" aria-hidden="true">*</span>
            </label>
            <div class="input-container">
              <span class="input-icon" aria-hidden="true">
                <svg viewBox="0 0 20 20" fill="currentColor">
                  <path fill-rule="evenodd" d="M10 9a3 3 0 100-6 3 3 0 000 6zm-7 9a7 7 0 1114 0H3z" clip-rule="evenodd"/>
                </svg>
              </span>
              <input
                id="username"
                type="text"
                [(ngModel)]="username"
                name="username"
                required
                autocomplete="username"
                placeholder="ej. operador-lab"
                class="field-input"
                data-testid="username-input"
              />
            </div>
          </div>

          <!-- Password Field -->
          <div class="form-group">
            <div class="field-label-row">
              <label for="password" class="field-label">
                <span>Contraseña</span>
                <span class="required-indicator" aria-hidden="true">*</span>
              </label>
              <button
                type="button"
                (click)="togglePasswordVisibility()"
                class="visibility-toggle-btn"
                tabindex="-1"
                [attr.aria-label]="showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'"
              >
                <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                  @if (showPassword) {
                    <path fill-rule="evenodd" d="M3.707 2.293a1 1 0 00-1.414 1.414l14 14a1 1 0 001.414-1.414l-1.473-1.473A10.014 10.014 0 0019.542 10C18.268 5.943 14.478 3 10 3a9.958 9.958 0 00-4.512 1.074l-1.78-1.781zm4.261 4.26l1.514 1.515a2.003 2.003 0 012.45 2.45l1.514 1.514a4 4 0 00-5.478-5.478z" clip-rule="evenodd" />
                    <path d="M12.454 16.697L9.75 13.992a4 4 0 01-3.742-3.741L2.335 6.578A9.98 9.98 0 00.458 10c1.274 4.057 5.065 7 9.542 7 .847 0 1.669-.105 2.454-.303z" />
                  } @else {
                    <path d="M10 12a2 2 0 100-4 2 2 0 000 4z" />
                    <path fill-rule="evenodd" d="M.458 10C1.732 5.943 5.522 3 10 3s8.268 2.943 9.542 7c-1.274 4.057-5.064 7-9.542 7S1.732 14.057.458 10zM14 10a4 4 0 11-8 0 4 4 0 018 0z" clip-rule="evenodd" />
                  }
                </svg>
                <span>{{ showPassword ? 'Ocultar' : 'Mostrar' }}</span>
              </button>
            </div>
            <div class="input-container">
              <span class="input-icon" aria-hidden="true">
                <svg viewBox="0 0 20 20" fill="currentColor">
                  <path fill-rule="evenodd" d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z" clip-rule="evenodd"/>
                </svg>
              </span>
              <input
                id="password"
                [type]="showPassword ? 'text' : 'password'"
                [(ngModel)]="password"
                name="password"
                required
                autocomplete="current-password"
                placeholder="••••••••••••"
                class="field-input"
                data-testid="password-input"
              />
            </div>
          </div>

          <!-- Submit Button -->
          <button
            type="submit"
            [disabled]="isLoading() || !isValid()"
            class="submit-button"
            data-testid="submit-login-btn"
          >
            @if (isLoading()) {
              <svg class="spinner-svg" viewBox="0 0 24 24" fill="none">
                <circle class="spinner-track" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3"></circle>
                <path class="spinner-head" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
              <span>Iniciando sesión...</span>
            } @else {
              <span>Ingresar al Sistema</span>
              <svg class="arrow-svg" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                <path fill-rule="evenodd" d="M10.293 3.293a1 1 0 011.414 0l6 6a1 1 0 010 1.414l-6 6a1 1 0 01-1.414-1.414L14.586 11H3a1 1 0 110-2h11.586l-4.293-4.293a1 1 0 010-1.414z" clip-rule="evenodd" />
              </svg>
            }
          </button>
        </form>

        <!-- Security Notice Footer -->
        <footer class="card-footer">
          <div class="security-badge">
            <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path fill-rule="evenodd" d="M2.166 4.999A11.954 11.954 0 0010 1.944 11.954 11.954 0 0017.834 5c.11.65.166 1.32.166 2.001 0 5.225-3.34 9.67-8 11.317C5.34 16.67 2 12.225 2 7c0-.682.057-1.35.166-2.001zm11.541 3.708a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clip-rule="evenodd"/>
            </svg>
            <span>Acceso Seguro &bull; Laboratorio Air-Gapped</span>
          </div>
          <p class="footer-legal">
            Las sesiones y ejecuciones de prueba son auditadas bajo política Zero Trust.
          </p>
        </footer>
      </div>
    </div>
  `,
  styles: [
    `
      .login-card-container {
        font-family: inherit;
        max-width: 28rem;
        width: 100%;
        margin: 0 auto;
        border-radius: 1rem;
        overflow: hidden;
        background: #fff;
        border: 1px solid #e2e8f0;
        box-shadow: 0 16px 24px -6px rgba(15, 23, 42, 0.08);
      }
      .card-top-accent {
        height: 4px;
        background: linear-gradient(90deg, #2563eb, #06b6d4);
      }
      .card-inner {
        padding: 2rem 1.75rem;
        display: flex;
        flex-direction: column;
        gap: 1.5rem;
        @media (min-width: 640px) { padding: 2.25rem 2rem; }
      }
      .card-header, .brand-badge-wrapper, .title-group, .card-footer {
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
      }
      .card-header { gap: 1rem; }
      .brand-badge-wrapper { gap: 0.5rem; }
      .brand-badge {
        width: 3.25rem;
        height: 3.25rem;
        border-radius: 0.75rem;
        background: linear-gradient(135deg, #0a0f1c, #172136);
        color: #38bdf8;
        display: grid;
        place-items: center;
        border: 1px solid rgba(56, 189, 248, 0.2);
        box-shadow: 0 8px 16px -4px rgba(15, 23, 42, 0.25);
        svg { width: 1.75rem; height: 1.75rem; }
      }
      .system-tag {
        display: inline-flex;
        align-items: center;
        gap: 0.375rem;
        padding: 0.2rem 0.625rem;
        border-radius: 9999px;
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        color: #475569;
        font-size: 0.6875rem;
        font-weight: 600;
        text-transform: uppercase;
      }
      .pulse-indicator {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: #10b981;
      }
      .title-group { gap: 0.35rem; }
      .card-title {
        margin: 0;
        font-size: 1.35rem;
        font-weight: 800;
        color: #0f172a;
        letter-spacing: -0.02em;
      }
      .card-subtitle {
        margin: 0;
        font-size: 0.8125rem;
        color: #64748b;
        line-height: 1.4;
      }
      .error-alert {
        display: flex;
        gap: 0.75rem;
        padding: 0.75rem 1rem;
        border-radius: 0.5rem;
        background: #fef2f2;
        border: 1px solid #fecaca;
        color: #991b1b;
      }
      .error-icon-wrapper svg { width: 1.125rem; height: 1.125rem; color: #dc2626; }
      .error-body {
        p { margin: 0; font-size: 0.75rem; }
        .error-title { font-weight: 700; }
        .error-message { color: #b91c1c; }
      }
      .login-form, .form-group {
        display: flex;
        flex-direction: column;
      }
      .login-form { gap: 1rem; }
      .form-group { gap: 0.35rem; }
      .field-label-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .field-label {
        font-size: 0.75rem;
        font-weight: 600;
        color: #334155;
      }
      .required-indicator { color: #ef4444; }
      .visibility-toggle-btn {
        display: inline-flex;
        align-items: center;
        gap: 0.25rem;
        background: none;
        border: none;
        color: #64748b;
        font-size: 0.6875rem;
        font-weight: 600;
        cursor: pointer;
        &:hover { color: #0f172a; }
        svg { width: 0.875rem; height: 0.875rem; }
      }
      .input-container {
        position: relative;
        display: flex;
        align-items: center;
      }
      .input-icon {
        position: absolute;
        left: 0.75rem;
        display: flex;
        color: #94a3b8;
        pointer-events: none;
        svg { width: 1.125rem; height: 1.125rem; }
      }
      .field-input {
        width: 100%;
        padding: 0.625rem 0.75rem 0.625rem 2.5rem;
        font-size: 0.8125rem;
        color: #0f172a;
        background: #f8fafc;
        border: 1px solid #cbd5e1;
        border-radius: 0.5rem;
        box-sizing: border-box;
        transition: 0.2s ease;
        &::placeholder { color: #94a3b8; }
        &:focus {
          outline: none;
          background: #fff;
          border-color: #2563eb;
          box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.15);
        }
      }
      .submit-button {
        margin-top: 0.25rem;
        width: 100%;
        padding: 0.7rem 1rem;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 0.5rem;
        font-size: 0.8125rem;
        font-weight: 600;
        color: #fff;
        background: linear-gradient(135deg, #0a0f1c, #1e293b);
        border: 1px solid rgba(255, 255, 255, 0.1);
        border-radius: 0.5rem;
        cursor: pointer;
        box-shadow: 0 4px 6px -1px rgba(15, 23, 42, 0.15);
        transition: 0.2s ease;
        &:hover:not(:disabled) {
          background: linear-gradient(135deg, #172136, #2563eb);
          box-shadow: 0 6px 12px -2px rgba(37, 99, 235, 0.3);
          transform: translateY(-1px);
        }
        &:disabled { opacity: 0.5; cursor: not-allowed; }
      }
      .arrow-svg { width: 1rem; height: 1rem; }
      .spinner-svg {
        width: 1.125rem;
        height: 1.125rem;
        animation: spin 0.8s linear infinite;
        .spinner-track { opacity: 0.25; }
        .spinner-head { opacity: 0.85; }
      }
      @keyframes spin {
        to { transform: rotate(360deg); }
      }
      .card-footer {
        padding-top: 1rem;
        border-top: 1px solid #f1f5f9;
        gap: 0.5rem;
      }
      .security-badge {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        color: #0284c7;
        font-size: 0.6875rem;
        font-weight: 600;
        padding: 0.2rem 0.5rem;
        border-radius: 9999px;
        background: #f0f9ff;
        border: 1px solid #e0f2fe;
        svg { width: 0.875rem; height: 0.875rem; }
      }
      .footer-legal {
        margin: 0;
        font-size: 0.6875rem;
        color: #94a3b8;
        line-height: 1.35;
      }
    `,
  ],
})
export class LoginCardComponent {
  readonly isLoading = input<boolean>(false);
  readonly error = input<string | null>(null);

  readonly login = output<LoginRequest>();

  username = '';
  password = '';
  showPassword = false;

  isValid(): boolean {
    return this.username.trim().length > 0 && this.password.trim().length > 0;
  }

  togglePasswordVisibility(): void {
    this.showPassword = !this.showPassword;
  }

  onSubmit(): void {
    if (this.isValid()) {
      this.login.emit({
        username: this.username.trim(),
        password: this.password,
      });
    }
  }
}
