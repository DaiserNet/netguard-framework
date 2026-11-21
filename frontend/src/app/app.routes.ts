import { Routes } from '@angular/router';
import { authGuard } from './core/auth/guards/auth.guard';

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () =>
      import('./features/auth/pages/login-page/login-page.component').then(
        (m) => m.LoginPageComponent
      ),
  },
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'dashboard',
  },
  {
    path: 'dashboard',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/dashboard/pages/dashboard-page/dashboard-page.component').then(
        (m) => m.DashboardPageComponent
      ),
  },
  { path: 'edge', canActivate: [authGuard], loadComponent: () => import('./features/edge/edge-page.component').then(m => m.EdgePageComponent) },
  {
    path: 'nodes',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/nodes/pages/nodes-page/nodes-page.component').then(
        (m) => m.NodesPageComponent
      ),
  },
  {
    path: 'topology',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/topology/pages/topology-page/topology-page.component').then(
        (m) => m.TopologyPageComponent
      ),
  },
  {
    path: 'test-cases',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/test-cases/pages/test-cases-page/test-cases-page.component').then(
        (m) => m.TestCasesPageComponent
      ),
  },
  {
    path: 'realtime',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/realtime/pages/realtime-page/realtime-page.component').then(
        (m) => m.RealtimePageComponent
      ),
  },
  {
    path: 'audits',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/audits/pages/audits-page/audits-page.component').then(
        (m) => m.AuditsPageComponent
      ),
  },
];
