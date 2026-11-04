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
      <section class="login-context" aria-labelledby="login-context-title">
        <p class="eyebrow">Proyecto de tesina</p>
        <h2 id="login-context-title">Auditoría<br /><span>de red.</span></h2>
        <p class="context-description">Framework experimental para evaluar la segmentación de red mediante nodos ESP32 en un laboratorio air-gapped.</p>
        <ul class="capabilities">
          <li><span aria-hidden="true">01</span> Modelado de topología y segmentos</li>
          <li><span aria-hidden="true">02</span> Pruebas de aislamiento y conectividad</li>
          <li><span aria-hidden="true">03</span> Registro de resultados y evidencias</li>
        </ul>
        <p class="environment-label">Laboratorio air-gapped <span aria-hidden="true">/</span> Entorno experimental</p>
      </section>
      <section class="login-card-wrapper" aria-label="Acceso de operador">
        <app-login-card
          [isLoading]="authFacade.isLoading()"
          [error]="authFacade.error()"
          (login)="onLogin($event)"
        />
        <button class="demo-entry" type="button" (click)="authFacade.enterDemo()" [disabled]="authFacade.isLoading()">Explorar formulario sin credenciales →</button>
        <p class="demo-help">Demostración local. No requiere servidor ni registra datos en el backend.</p>
      </section>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .demo-entry { width:100%; min-height:48px; margin-top:16px; border:1px solid #67ddeb; border-radius:8px; background:#163344; color:#67ddeb; font:inherit; cursor:pointer; }
    .demo-help {color:#a7b7ca;font-size:12px;line-height:1.6;text-align:center}
    .login-page {
      box-sizing: border-box;
      min-height: calc(100dvh - 9rem);
      max-width: 75rem;
      margin: auto;
      padding: 4rem 3rem;
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 26.5rem);
      align-items: center;
      gap: clamp(3rem, 7vw, 7rem);
      color: #f4f7fb;
    }
    .eyebrow { color: #67ddeb; font-size: .75rem; font-weight: 600; letter-spacing: .16em; text-transform: uppercase; margin: 0 0 1.5rem; }
    h2 { font-size: clamp(2.5rem, 4.6vw, 4rem); line-height: 1.08; font-weight: 600; letter-spacing: -.045em; margin: 0; }
    h2 span { color: #b9d7e2; }
    .context-description { font-size: 1.0625rem; line-height: 1.7; color: #a5b4c8; max-width: 28rem; margin: 1.5rem 0 2rem; }
    .capabilities { list-style: none; padding: 0; margin: 0; display: grid; gap: 1.125rem; }
    .capabilities li { display: flex; align-items: center; gap: 1rem; font-size: .875rem; color: #c8d3e2; }
    .capabilities span { font-family: monospace; font-size: .6875rem; color: #67ddeb; }
    .environment-label { margin: 3rem 0 0; font-size: .75rem; line-height: 1.6; color: #a5b4c8; }
    .environment-label span { margin: 0 .5rem; color: #67ddeb; }
    .login-card-wrapper { min-width: 0; width: 100%; }
    @media (max-width: 800px) {
      .login-page { grid-template-columns: minmax(0, 26.5rem); justify-content: center; gap: 1.75rem; padding: 2.5rem 1.25rem; }
      .login-context { text-align: center; }
      .eyebrow { margin-bottom: .75rem; font-size: .6875rem; }
      h2 { font-size: 2.25rem; }
      h2 br { display: none; }
      h2 span::before { content: ' '; }
      .context-description, .capabilities, .environment-label { display: none; }
    }
    @media (max-width: 380px) { .login-page { padding: 2rem 1rem; } h2 { font-size: 2rem; } }
  `],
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
