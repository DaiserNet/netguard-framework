import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { RealtimePageComponent } from './realtime-page.component';

describe('RealtimePageComponent', () => {
  let component: RealtimePageComponent;
  let fixture: ComponentFixture<RealtimePageComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RealtimePageComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(RealtimePageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create the page component', () => {
    expect(component).toBeTruthy();
  });

  it('should render page title and link to dashboard', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Monitoreo en Tiempo Real de Auditorías');

    const link = el.querySelector('a[href="/dashboard"]');
    expect(link).not.toBeNull();
  });

  it('should embed the realtime-events-feed component', () => {
    const feed = fixture.nativeElement.querySelector('app-realtime-events-feed');
    expect(feed).not.toBeNull();
  });
});
