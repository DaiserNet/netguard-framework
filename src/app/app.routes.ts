import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'dashboard',
  },
  {
    path: 'dashboard',
    loadComponent: () =>
      import('./features/dashboard/pages/dashboard-page/dashboard-page.component').then(
        (m) => m.DashboardPageComponent
      ),
  },
  {
    path: 'nodes',
    loadComponent: () =>
      import('./features/nodes/pages/nodes-page/nodes-page.component').then(
        (m) => m.NodesPageComponent
      ),
  },
  {
    path: 'topology',
    loadComponent: () =>
      import('./features/topology/pages/topology-page/topology-page.component').then(
        (m) => m.TopologyPageComponent
      ),
  },
  {
    path: 'test-cases',
    loadComponent: () =>
      import('./features/test-cases/pages/test-cases-page/test-cases-page.component').then(
        (m) => m.TestCasesPageComponent
      ),
  },
  {
    path: 'realtime',
    loadComponent: () =>
      import('./features/realtime/pages/realtime-page/realtime-page.component').then(
        (m) => m.RealtimePageComponent
      ),
  },
  {
    path: 'audits',
    loadComponent: () =>
      import('./features/audits/pages/audits-page/audits-page.component').then(
        (m) => m.AuditsPageComponent
      ),
  },
];
