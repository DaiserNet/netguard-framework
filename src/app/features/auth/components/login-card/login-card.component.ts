import { ChangeDetectionStrategy, Component, ElementRef, input, output, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LoginRequest } from '../../../../core/auth/models/auth.model';

@Component({
  selector: 'app-login-card',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="login-card-container">



      <div class="card-inner">
        <!-- Header & Branding -->
        <header class="card-header">
          <p class="system-tag">Acceso de operador</p>
          <div class="title-group">
            <h2 class="card-title">Inicia sesión</h2>
            <p class="card-subtitle">
              Usa las credenciales de tu laboratorio.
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
              <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor">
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
        <form (ngSubmit)="onSubmit()" class="login-form" novalidate>
          <!-- Username Field -->
          <div class="form-group">
            <label for="username" class="field-label">
              <span>Nombre de usuario</span>
              <span class="required-indicator" aria-hidden="true">*</span>
            </label>
            <div class="input-container">
              <span class="input-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor">
                  <path fill-rule="evenodd" d="M10 9a3 3 0 100-6 3 3 0 000 6zm-7 9a7 7 0 1114 0H3z" clip-rule="evenodd"/>
                </svg>
              </span>
              <input
                id="username"
                #usernameInput
                type="text"
                [ngModel]="username"
                (ngModelChange)="onUsernameChange($event)"
                name="username"
                required
                autocomplete="username"
                spellcheck="false" autocapitalize="none"
                placeholder="ej. operador-lab"
                class="field-input"
                [class.field-invalid]="!!usernameError"
                [attr.aria-invalid]="usernameError ? true : null"
                [attr.aria-describedby]="usernameError ? 'username-error' : null"
                data-testid="username-input"
              />
            </div>
            @if (usernameError) {
              <p class="field-error" id="username-error" data-testid="username-error">
                {{ usernameError }}
              </p>
            }
          </div>

          <!-- Password Field -->
          <div class="form-group">
            <label for="password" class="field-label">
              <span>Contraseña</span>
              <span class="required-indicator" aria-hidden="true">*</span>
            </label>
            <div class="input-container">
              <span class="input-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor">
                  <path fill-rule="evenodd" d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z" clip-rule="evenodd"/>
                </svg>
              </span>
              <input
                id="password"
                #passwordInput
                [type]="showPassword ? 'text' : 'password'"
                [ngModel]="password"
                (ngModelChange)="onPasswordChange($event)"
                name="password"
                required
                autocomplete="current-password"
                placeholder="Ingresa tu contraseña"
                class="field-input"
                [class.field-invalid]="!!passwordError"
                [attr.aria-invalid]="passwordError ? true : null"
                [attr.aria-describedby]="passwordError ? 'password-error' : null"
                data-testid="password-input"
              />
              <button
                type="button"
                (click)="togglePasswordVisibility()"
                class="visibility-toggle-btn"
                [attr.aria-pressed]="showPassword"
                aria-controls="password"
                [attr.aria-label]="showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'"
              >
                <svg width="14" height="14" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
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
            @if (passwordError) {
              <p class="field-error" id="password-error" data-testid="password-error">
                {{ passwordError }}
              </p>
            }
          </div>

          <!-- Submit Button -->
          <button
            type="submit"
            [disabled]="isLoading()"
            [attr.aria-busy]="isLoading() ? true : null"
            class="submit-button"
            data-testid="submit-login-btn"
          >
            @if (isLoading()) {
              <svg class="spinner-svg" width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3" stroke-opacity="0.25"></circle>
                <path fill="currentColor" fill-opacity="0.85" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
              <span>Iniciando sesión...</span>
            } @else {
              <span>Iniciar sesión</span>
              <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                <path fill-rule="evenodd" d="M10.293 3.293a1 1 0 011.414 0l6 6a1 1 0 010 1.414l-6 6a1 1 0 01-1.414-1.414L14.586 11H3a1 1 0 110-2h11.586l-4.293-4.293a1 1 0 010-1.414z" clip-rule="evenodd" />
              </svg>
            }
          </button>
        </form>

        <!-- Security Notice Footer -->
        <footer class="card-footer">
          <p class="access-help">¿Necesitas acceso?<br />Solicita tus credenciales al administrador.</p>
          <div class="security-badge">
            <svg width="14" height="14" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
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
  styles: [`
    :host { display: block; }
    .login-card-container { width: 100%; background: #fff; border: 1px solid #dce4ed; border-radius: 1rem; box-sizing: border-box; }
    .card-inner { padding: 2rem; display: flex; flex-direction: column; gap: 1.75rem; }
    .card-header { display: grid; gap: 1.125rem; }
    .system-tag { margin: 0; color: #52627a; font-size: .6875rem; font-weight: 600; letter-spacing: .14em; text-transform: uppercase; }
    .card-title { margin: 0 0 .625rem; font-size: 1.875rem; font-weight: 600; color: #132239; letter-spacing: -.035em; }
    .card-subtitle { margin: 0; font-size: .875rem; color: #52627a; line-height: 1.6; }
    .login-form, .form-group { display: flex; flex-direction: column; }
    .login-form { gap: 1.25rem; }
    .form-group { gap: .5rem; }
    .field-label { font-size: .8125rem; font-weight: 600; color: #24364f; }
    .required-indicator { margin-left: .25rem; color: #52627a; }
    .input-container { position: relative; display: flex; align-items: center; }
    .input-icon { position: absolute; left: .875rem; color: #63758c; pointer-events: none; display: flex; }
    .field-input { width: 100%; min-height: 3.125rem; padding: .75rem .875rem .75rem 2.625rem; font: inherit; font-size: 1rem; color: #132239; background: #f8fafc; border: 1px solid #cfd8e3; border-radius: .5rem; box-sizing: border-box; transition: border-color .15s, box-shadow .15s; }
    #password { padding-right: 6rem; }
    .field-input::placeholder { color: #63758c; opacity: 1; }
    .field-input:focus { outline: none; background: #fff; border-color: #126a88; box-shadow: 0 0 0 3px #126a8826; }
    .field-input.field-invalid { border-color: #b91c1c; }
    .field-error { margin: 0; font-size: .75rem; color: #b91c1c; line-height: 1.5; }
    .visibility-toggle-btn { position: absolute; right: .25rem; top: 50%; transform: translateY(-50%); display: inline-flex; align-items: center; gap: .375rem; min-height: 2.75rem; padding: 0 .625rem; background: none; border: none; border-radius: .375rem; color: #345670; font-family: inherit; font-size: .75rem; font-weight: 600; cursor: pointer; }
    .visibility-toggle-btn:hover { background: #e9f0f5; }
    .visibility-toggle-btn:focus-visible, .submit-button:focus-visible { outline: 3px solid #126a88; outline-offset: 3px; }
    .submit-button { margin-top: .25rem; min-height: 3.125rem; width: 100%; padding: .75rem 1rem; display: flex; align-items: center; justify-content: center; gap: .75rem; font-family: inherit; font-size: .875rem; font-weight: 600; color: #fff; background: #126a88; border: 1px solid transparent; border-radius: .5rem; cursor: pointer; transition: background .15s; }
    .submit-button:hover:not(:disabled) { background: #0e526b; }
    .submit-button:disabled { background: #52627a; cursor: wait; }
    .card-footer { display: grid; gap: 1rem; }
    .access-help { margin: 0; color: #52627a; font-size: .75rem; line-height: 1.7; }
    .security-badge { display: flex; align-items: center; gap: .375rem; color: #345670; font-size: .6875rem; font-weight: 600; padding-top: 1.125rem; border-top: 1px solid #e4eaf0; }
    .security-badge svg { flex-shrink: 0; }
    .footer-legal { margin: -.5rem 0 0; font-size: .6875rem; color: #52627a; line-height: 1.7; }
    .error-alert { display: flex; align-items: flex-start; gap: .625rem; padding: .875rem; border-radius: .5rem; background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; }
    .error-body p { margin: 0; font-size: .8125rem; line-height: 1.5; overflow-wrap: anywhere; }
    .error-title { font-weight: 600; }
    .spinner-svg { animation: spin .8s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @media (max-width: 480px) { .card-inner { padding: 1.5rem; gap: 1.5rem; } }
    @media (prefers-reduced-motion: reduce) { .field-input, .submit-button { transition: none; } .spinner-svg { animation: none; } }
  `],
})
export class LoginCardComponent {
  readonly isLoading = input<boolean>(false);
  readonly error = input<string | null>(null);

  readonly login = output<LoginRequest>();

  @ViewChild('usernameInput') private usernameInput?: ElementRef<HTMLInputElement>;
  @ViewChild('passwordInput') private passwordInput?: ElementRef<HTMLInputElement>;

  username = '';
  password = '';
  showPassword = false;
  usernameError: string | null = null;
  passwordError: string | null = null;

  isValid(): boolean {
    return this.username.trim().length > 0 && this.password.trim().length > 0;
  }

  togglePasswordVisibility(): void {
    this.showPassword = !this.showPassword;
  }

  onUsernameChange(value: string): void {
    this.username = value;
    if (this.usernameError && value.trim().length > 0) {
      this.usernameError = null;
    }
  }

  onPasswordChange(value: string): void {
    this.password = value;
    if (this.passwordError && value.trim().length > 0) {
      this.passwordError = null;
    }
  }

  onSubmit(): void {
    if (this.isLoading()) {
      return;
    }

    this.usernameError =
      this.username.trim().length > 0 ? null : 'Ingresa tu nombre de usuario.';
    this.passwordError =
      this.password.trim().length > 0 ? null : 'Ingresa tu contraseña.';

    if (this.usernameError) {
      this.usernameInput?.nativeElement.focus();
      return;
    }
    if (this.passwordError) {
      this.passwordInput?.nativeElement.focus();
      return;
    }

    this.login.emit({
      username: this.username.trim(),
      password: this.password,
    });
  }
}
