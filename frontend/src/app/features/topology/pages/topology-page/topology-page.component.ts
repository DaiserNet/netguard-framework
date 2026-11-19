import { ChangeDetectionStrategy, Component, computed, inject, OnInit } from '@angular/core';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { TopologyDetailsPanelComponent } from '../../components/topology-details-panel/topology-details-panel.component';
import { TopologyGraphComponent } from '../../components/topology-graph/topology-graph.component';
import { TopologyLegendComponent } from '../../components/topology-legend/topology-legend.component';
import { InfrastructureFormComponent } from '../../infrastructure/infrastructure-form.component';
import { TopologyFacade } from '../../facades/topology.facade';
import { isProbeTopologyNode } from '../../models/topology.model';

@Component({
  selector: 'app-topology-page',
  standalone: true,
  imports: [InfrastructureFormComponent, IconComponent, TopologyGraphComponent, TopologyDetailsPanelComponent, TopologyLegendComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './topology-page.component.html',
  styleUrl: './topology-page.component.scss',
})
export class TopologyPageComponent implements OnInit {
  readonly facade = inject(TopologyFacade);
  readonly segments = computed(() => this.facade.nodes().filter(node => node.kind === 'SEGMENT'));
  readonly esp32Nodes = computed(() => this.facade.nodes().filter(node => isProbeTopologyNode(node)));
  readonly assets = computed(() => this.facade.nodes().filter(node => node.kind === 'ASSET'));

  ngOnInit(): void {
    this.facade.loadTopology();
  }
}
