import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { NodeStatus } from '../../models/node.model';

@Component({
  selector: 'app-node-status-badge',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span
      class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium tracking-wide uppercase"
      [class]="badgeClasses()"
      [attr.data-status]="status()"
    >
      <span class="w-2 h-2 rounded-full" [class]="indicatorClasses()"></span>
      {{ status() }}
    </span>
  `,
  styles: [
    `
      :host {
        display: inline-block;
      }
      .badge-active {
        background-color: #ecfdf5;
        color: #065f46;
        border: 1px solid #a7f3d0;
      }
      .indicator-active {
        background-color: #10b981;
      }

      .badge-executing {
        background-color: #eff6ff;
        color: #1e40af;
        border: 1px solid #bfdbfe;
      }
      .indicator-executing {
        background-color: #3b82f6;
        animation: pulse 1.5s cubic-bezier(0.4, 0, 0.6, 1) infinite;
      }

      .badge-inactive {
        background-color: #f1f5f9;
        color: #475569;
        border: 1px solid #cbd5e1;
      }
      .indicator-inactive {
        background-color: #94a3b8;
      }

      .badge-error {
        background-color: #fef2f2;
        color: #991b1b;
        border: 1px solid #fecaca;
      }
      .indicator-error {
        background-color: #ef4444;
      }

      @keyframes pulse {
        0%,
        100% {
          opacity: 1;
          transform: scale(1);
        }
        50% {
          opacity: 0.4;
          transform: scale(1.2);
        }
      }
    `,
  ],
})
export class NodeStatusBadgeComponent {
  readonly status = input.required<NodeStatus>();

  readonly badgeClasses = computed(() => {
    switch (this.status()) {
      case 'ACTIVE':
        return 'badge-active';
      case 'EXECUTING':
        return 'badge-executing';
      case 'INACTIVE':
        return 'badge-inactive';
      case 'ERROR':
        return 'badge-error';
      default:
        return 'badge-inactive';
    }
  });

  readonly indicatorClasses = computed(() => {
    switch (this.status()) {
      case 'ACTIVE':
        return 'indicator-active';
      case 'EXECUTING':
        return 'indicator-executing';
      case 'INACTIVE':
        return 'indicator-inactive';
      case 'ERROR':
        return 'indicator-error';
      default:
        return 'indicator-inactive';
    }
  });
}
