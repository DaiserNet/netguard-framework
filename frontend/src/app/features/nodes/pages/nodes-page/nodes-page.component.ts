import { ChangeDetectionStrategy, Component, computed, inject, OnInit } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { TimeAgoPipe } from '../../../../shared/pipes/time-ago.pipe';
import { NodeListComponent } from '../../components/node-list/node-list.component';
import { NodeStatusBadgeComponent } from '../../components/node-status-badge/node-status-badge.component';
import { NodesFacade } from '../../facades/nodes.facade';

@Component({
  selector: 'app-nodes-page',
  standalone: true,
  imports: [DatePipe, RouterLink, IconComponent, TimeAgoPipe, NodeListComponent, NodeStatusBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './nodes-page.component.html',
  styleUrl: './nodes-page.component.scss',
})
export class NodesPageComponent implements OnInit {
  // Derive details from the live inventory so status changes stay in sync.
  readonly facade = inject(NodesFacade);
  readonly selectedNode = computed(() => this.facade.nodes().find(node => node.nodeId === this.facade.selectedNodeId()) ?? null);

  ngOnInit(): void {
    this.facade.loadNodes();
  }
}
