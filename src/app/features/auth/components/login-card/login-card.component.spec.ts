import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { LoginCardComponent } from './login-card.component';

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
    let emittedCredentials: any = null;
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
});
