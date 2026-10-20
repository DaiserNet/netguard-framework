import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthFacade } from '../../../../core/auth/facades/auth.facade';
import { LoginPageComponent } from './login-page.component';

describe('LoginPageComponent', () => {
  let component: LoginPageComponent;
  let fixture: ComponentFixture<LoginPageComponent>;
  let mockAuthFacade: {
    login: ReturnType<typeof vi.fn>;
    isAuthenticated: ReturnType<typeof signal<boolean>>;
    isLoading: ReturnType<typeof signal<boolean>>;
    error: ReturnType<typeof signal<string | null>>;
  };
  let mockRouter: { navigateByUrl: ReturnType<typeof vi.fn> };
  let mockRoute: { snapshot: { queryParamMap: { get: ReturnType<typeof vi.fn> } } };

  beforeEach(async () => {
    mockAuthFacade = {
      login: vi.fn().mockReturnValue(of({})),
      isAuthenticated: signal(false),
      isLoading: signal(false),
      error: signal<string | null>(null),
    };

    mockRouter = {
      navigateByUrl: vi.fn(),
    };

    mockRoute = {
      snapshot: {
        queryParamMap: {
          get: vi.fn().mockReturnValue(null),
        },
      },
    };

    await TestBed.configureTestingModule({
      imports: [LoginPageComponent],
      providers: [
        { provide: AuthFacade, useValue: mockAuthFacade },
        { provide: Router, useValue: mockRouter },
        { provide: ActivatedRoute, useValue: mockRoute },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(LoginPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create the login page', () => {
    expect(component).toBeTruthy();
  });

  it('should redirect to dashboard on successful login when returnUrl is not provided', () => {
    component.onLogin({ username: 'op', password: 'secretPassword' });

    expect(mockAuthFacade.login).toHaveBeenCalledWith({
      username: 'op',
      password: 'secretPassword',
    });
    expect(mockRouter.navigateByUrl).toHaveBeenCalledWith('/dashboard');
  });

  it('should redirect to returnUrl on successful login when provided in query parameters', () => {
    mockRoute.snapshot.queryParamMap.get.mockReturnValue('/audits');

    component.onLogin({ username: 'op', password: 'secretPassword' });

    expect(mockRouter.navigateByUrl).toHaveBeenCalledWith('/audits');
  });
});
