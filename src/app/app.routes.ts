import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'topology',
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
];
