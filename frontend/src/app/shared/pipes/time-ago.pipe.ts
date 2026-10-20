import { Pipe, PipeTransform } from '@angular/core';

@Pipe({
  name: 'timeAgo',
  standalone: true,
})
export class TimeAgoPipe implements PipeTransform {
  transform(value: string | Date | null | undefined): string {
    if (!value) {
      return '-';
    }

    const date = typeof value === 'string' ? new Date(value) : value;
    const time = date.getTime();

    if (isNaN(time)) {
      return '-';
    }

    const now = Date.now();
    const elapsedSeconds = Math.max(0, Math.floor((now - time) / 1000));

    if (elapsedSeconds < 10) {
      return 'ahora';
    }
    if (elapsedSeconds < 60) {
      return `hace ${elapsedSeconds}s`;
    }

    const elapsedMinutes = Math.floor(elapsedSeconds / 60);
    if (elapsedMinutes < 60) {
      return `hace ${elapsedMinutes}m`;
    }

    const elapsedHours = Math.floor(elapsedMinutes / 60);
    if (elapsedHours < 24) {
      return `hace ${elapsedHours}h`;
    }

    const elapsedDays = Math.floor(elapsedHours / 24);
    return `hace ${elapsedDays}d`;
  }
}
