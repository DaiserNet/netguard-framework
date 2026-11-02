import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { LoginCardComponent } from './login-card.component';
import { LoginRequest } from '../../../../core/auth/models/auth.model';

describe('LoginCardComponent', () => {
  let component: LoginCardComponent;
  let fixture: ComponentFixture<LoginCardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LoginCardComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(LoginCardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create the login card component', () => {
    expect(component).toBeTruthy();
    expect(component.isValid()).toBe(false);
  });

  it('should toggle password visibility between text and password', () => {
    expect(component.showPassword).toBe(false);
    component.togglePasswordVisibility();
    expect(component.showPassword).toBe(true);
    component.togglePasswordVisibility();
    expect(component.showPassword).toBe(false);
  });

  it('should emit login output with entered credentials when form is valid', () => {
    let emittedCredentials: LoginRequest | null = null;
    component.login.subscribe((creds) => {
      emittedCredentials = creds;
    });

    component.username = 'op-netguard';
    component.password = 'superSecret123!';
    expect(component.isValid()).toBe(true);

    component.onSubmit();
    expect(emittedCredentials).toEqual({
      username: 'op-netguard',
      password: 'superSecret123!',
    });
    expect(component.usernameError).toBeNull();
    expect(component.passwordError).toBeNull();
  });

  it('should show inline errors and not emit when submitting an empty form', () => {
    let emitted = false;
    component.login.subscribe(() => (emitted = true));

    component.onSubmit();
    fixture.detectChanges();

    expect(emitted).toBe(false);
    expect(component.usernameError).toBe('Ingresa tu nombre de usuario.');
    expect(component.passwordError).toBe('Ingresa tu contraseña.');

    const usernameErrorEl = fixture.nativeElement.querySelector('[data-testid="username-error"]');
    const passwordErrorEl = fixture.nativeElement.querySelector('[data-testid="password-error"]');
    expect(usernameErrorEl).not.toBeNull();
    expect(passwordErrorEl).not.toBeNull();
  });

  it('should clear the username error once the user types a value', () => {
    component.onSubmit();
    expect(component.usernameError).not.toBeNull();

    component.onUsernameChange('op-netguard');
    expect(component.usernameError).toBeNull();
  });

  it('should mark fields as invalid with aria attributes while errors are present', () => {
    component.onSubmit();
    fixture.detectChanges();

    const usernameInput = fixture.nativeElement.querySelector('[data-testid="username-input"]');
    expect(usernameInput.getAttribute('aria-invalid')).toBe('true');
    expect(usernameInput.getAttribute('aria-describedby')).toBe('username-error');
  });

  it('should display error alert when error input is provided', () => {
    fixture.componentRef.setInput('error', 'Credenciales inválidas');
    fixture.detectChanges();

    const alertEl = fixture.nativeElement.querySelector('[data-testid="login-error-alert"]');
    expect(alertEl).not.toBeNull();
    expect(alertEl.textContent).toContain('Credenciales inválidas');
  });

  it('should disable submit button when isLoading is true', () => {
    component.username = 'user';
    component.password = 'pass';
    fixture.componentRef.setInput('isLoading', true);
    fixture.detectChanges();

    const btn = fixture.nativeElement.querySelector('[data-testid="submit-login-btn"]') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.textContent).toContain('Iniciando sesión...');
  });

  it('should keep submit enabled when the form is incomplete so validation can run on submit', () => {
    fixture.detectChanges();

    const btn = fixture.nativeElement.querySelector('[data-testid="submit-login-btn"]') as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
  });
});
