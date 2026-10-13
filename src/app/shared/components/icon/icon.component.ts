import { ChangeDetectionStrategy, Component, input } from '@angular/core';

const PATHS: Record<string, string[]> = {
  shield: ['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z', 'm9 12 2 2 4-4'],
  dashboard: ['M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'],
  network: ['M9 3h6v6H9zM3 15h6v6H3zM15 15h6v6h-6zM12 9v3M6 15v-3h12v3'],
  cpu: ['M6 6h12v12H6zM9 9h6v6H9zM9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3'],
  flask: ['M9 3h6M10 3v7l-6 9a1 1 0 0 0 1 2h14a1 1 0 0 0 1-2l-6-9V3M8 15h8'],
  radio: ['M8 8a6 6 0 0 0 0 8M16 8a6 6 0 0 1 0 8M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14M12 11h.01'],
  history: ['M3 11a9 9 0 1 1 2.6 7M3 4v7h7M12 7v5l3 2'],
  refresh: ['M20 7a9 9 0 0 0-15-2L3 7M3 3v4h4M4 17a9 9 0 0 0 15 2l2-2M21 21v-4h-4'],
  lock: ['M5 10h14v11H5zM8 10V6a4 4 0 0 1 8 0v4M12 14v3'],
  logout: ['M9 3H4v18h5M9 12h12M17 8l4 4-4 4'],
};

@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">@for (path of paths[name()] ?? []; track $index) { <path [attr.d]="path" /> }</svg>`,
  styles: [`:host { display: inline-flex; width: 1.125rem; height: 1.125rem; flex-shrink: 0; } svg { width: 100%; height: 100%; }`],
})
export class IconComponent {
  readonly name = input.required<string>();
  readonly paths = PATHS;
}
