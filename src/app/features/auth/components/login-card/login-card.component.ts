import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LoginRequest } from '../../../../core/auth/models/auth.model';

@Component({
  selector: 'app-login-card',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="login-card bg-white rounded-xl border border-slate-200 shadow-lg p-6 sm:p-8 space-y-6 max-w-md w-full mx-auto">
      <!-- Branding & Title -->
      <div class="text-center space-y-2">
        <div class="w-12 h-12 rounded-lg bg-slate-900 text-white flex items-center justify-center font-bold text-xl mx-auto shadow-md">
          🛡️
        </div>
        <h2 class="text-xl font-bold text-slate-900 tracking-tight">Acceso de Operador</h2>
        <p class="text-xs text-slate-500 max-w-xs mx-auto">
          Plataforma de auditoría física distribuida NetGuard-ESP
        </p>
      </div>

      <!-- Error Message -->
      @if (error(); as err) {
        <div
          class="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 flex items-start gap-2 shadow-sm"
          role="alert"
          data-testid="login-error-alert"
        >
          <span class="text-base leading-none font-bold">&excl;</span>
          <span>{{ err }}</span>
        </div>
      }

      <!-- Form -->
      <form (ngSubmit)="onSubmit()" class="space-y-4 text-xs">
        <!-- Username -->
        <div class="space-y-1">
          <label for="username" class="block font-semibold text-slate-700">
            Nombre de Usuario
          </label>
          <input
            id="username"
            type="text"
            [(ngModel)]="username"
            name="username"
            required
            autocomplete="username"
            placeholder="ej. operador-lab"
            class="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-md text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900 focus:border-transparent font-medium"
            data-testid="username-input"
          />
        </div>

        <!-- Password -->
        <div class="space-y-1">
          <div class="flex items-center justify-between">
            <label for="password" class="block font-semibold text-slate-700">
              Contraseña
            </label>
            <button
              type="button"
              (click)="togglePasswordVisibility()"
              class="text-[11px] text-slate-500 hover:text-slate-800 font-medium transition-colors"
              tabindex="-1"
            >
              {{ showPassword ? 'Ocultar' : 'Mostrar' }}
            </button>
          </div>
          <div class="relative">
            <input
              id="password"
              [type]="showPassword ? 'text' : 'password'"
              [(ngModel)]="password"
              name="password"
              required
              autocomplete="current-password"
              placeholder="••••••••••••"
              class="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-md text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900 focus:border-transparent font-medium"
              data-testid="password-input"
            />
          </div>
        </div>

        <!-- Submit Button -->
        <button
          type="submit"
          [disabled]="isLoading() || !isValid()"
          class="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-md shadow transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 mt-2"
          data-testid="submit-login-btn"
        >
          @if (isLoading()) {
            <span class="animate-spin text-sm">↻</span>
            <span>Iniciando sesión...</span>
          } @else {
            <span>Ingresar al Sistema</span>
          }
        </button>
      </form>

      <!-- Lab Policy Reminder -->
      <div class="pt-2 border-t border-slate-100 text-[11px] text-slate-400 text-center space-y-1">
        <p>🔒 Acceso restringido a operadores autorizados del laboratorio.</p>
        <p>Todas las acciones y órdenes de prueba son auditadas.</p>
      </div>
    </div>
  `,
  styles: [
    `
      .login-card {
        font-family: inherit;
      }
      .max-w-md {
        max-width: 28rem;
      }
      .max-w-xs {
        max-width: 20rem;
      }
      .w-full {
        width: 100%;
      }
      .w-12 {
        width: 3rem;
      }
      .h-12 {
        height: 3rem;
      }
      .mx-auto {
        margin-left: auto;
        margin-right: auto;
      }
      .p-6 {
        padding: 1.5rem;
      }
      @media (min-width: 640px) {
        .sm\\:p-8 {
          padding: 2rem;
        }
      }
      .p-3 {
        padding: 0.75rem;
      }
      .pt-2 {
        padding-top: 0.5rem;
      }
      .px-3 {
        padding-left: 0.75rem;
        padding-right: 0.75rem;
      }
      .py-2 {
        padding-top: 0.5rem;
        padding-bottom: 0.5rem;
      }
      .px-4 {
        padding-left: 1rem;
        padding-right: 1rem;
      }
      .py-2\\.5 {
        padding-top: 0.625rem;
        padding-bottom: 0.625rem;
      }
      .mt-2 {
        margin-top: 0.5rem;
      }
      .space-y-6 > * + * {
        margin-top: 1.5rem;
      }
      .space-y-4 > * + * {
        margin-top: 1rem;
      }
      .space-y-2 > * + * {
        margin-top: 0.5rem;
      }
      .space-y-1 > * + * {
        margin-top: 0.25rem;
      }
      .flex {
        display: flex;
      }
      .items-center {
        align-items: center;
      }
      .items-start {
        align-items: flex-start;
      }
      .justify-between {
        justify-content: space-between;
      }
      .justify-center {
        justify-content: center;
      }
      .gap-2 {
        gap: 0.5rem;
      }
      .relative {
        position: relative;
      }
      .block {
        display: block;
      }
      .rounded-xl {
        border-radius: 0.75rem;
      }
      .rounded-lg {
        border-radius: 0.5rem;
      }
      .rounded-md {
        border-radius: 0.375rem;
      }
      .border {
        border-width: 1px;
        border-style: solid;
      }
      .border-t {
        border-top-width: 1px;
        border-top-style: solid;
      }
      .border-slate-100 {
        border-color: #f1f5f9;
      }
      .border-slate-200 {
        border-color: #e2e8f0;
      }
      .border-slate-300 {
        border-color: #cbd5e1;
      }
      .border-red-200 {
        border-color: #fecaca;
      }
      .bg-white {
        background-color: #ffffff;
      }
      .bg-slate-50 {
        background-color: #f8fafc;
      }
      .bg-slate-900 {
        background-color: #0f172a;
      }
      .bg-slate-800:hover {
        background-color: #1e293b;
      }
      .bg-red-50 {
        background-color: #fef2f2;
      }
      .text-white {
        color: #ffffff;
      }
      .text-slate-900 {
        color: #0f172a;
      }
      .text-slate-800 {
        color: #1e293b;
      }
      .text-slate-700 {
        color: #334155;
      }
      .text-slate-500 {
        color: #64748b;
      }
      .text-slate-400 {
        color: #94a3b8;
      }
      .text-red-800 {
        color: #991b1b;
      }
      .text-xs {
        font-size: 0.75rem;
      }
      .text-sm {
        font-size: 0.875rem;
      }
      .text-base {
        font-size: 1rem;
      }
      .text-xl {
        font-size: 1.25rem;
      }
      .text-\\[11px\\] {
        font-size: 11px;
      }
      .font-bold {
        font-weight: 700;
      }
      .font-semibold {
        font-weight: 600;
      }
      .font-medium {
        font-weight: 500;
      }
      .text-center {
        text-align: center;
      }
      .tracking-tight {
        letter-spacing: -0.025em;
      }
      .shadow-lg {
        box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05);
      }
      .shadow-md {
        box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06);
      }
      .shadow-sm {
        box-shadow: 0 1px 2px 0 rgba(0, 0, 0, 0.05);
      }
      .shadow {
        box-shadow: 0 1px 3px 0 rgba(0, 0, 0, 0.1), 0 1px 2px 0 rgba(0, 0, 0, 0.06);
      }
      .animate-spin {
        animation: spin 1s linear infinite;
      }
      @keyframes spin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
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
