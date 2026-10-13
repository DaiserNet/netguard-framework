import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { RealtimeEventsFeedComponent } from '../../components/realtime-events-feed/realtime-events-feed.component';

@Component({
  selector: 'app-realtime-page',
  standalone: true,
  imports: [RouterLink, RealtimeEventsFeedComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './realtime-page.component.html',
  styleUrl: './realtime-page.component.scss',
})
export class RealtimePageComponent {}
