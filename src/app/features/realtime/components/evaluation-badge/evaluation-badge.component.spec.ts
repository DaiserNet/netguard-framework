import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { EvaluationBadgeComponent } from './evaluation-badge.component';

describe('EvaluationBadgeComponent', () => {
  let component: EvaluationBadgeComponent;
  let fixture: ComponentFixture<EvaluationBadgeComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [EvaluationBadgeComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(EvaluationBadgeComponent);
    component = fixture.componentInstance;
  });

  it('should create the evaluation badge component', () => {
    expect(component).toBeTruthy();
  });

  it('should render PASS state correctly', () => {
    fixture.componentRef.setInput('evaluation', 'PASS');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const badge = el.querySelector('span');

    expect(badge?.classList.contains('badge-pass')).toBe(true);
    expect(badge?.textContent).toContain('✓');
    expect(badge?.textContent).toContain('PASS');
    expect(badge?.getAttribute('data-evaluation')).toBe('PASS');
  });

  it('should render FAIL state with alert badge correctly', () => {
    fixture.componentRef.setInput('evaluation', 'FAIL');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const badge = el.querySelector('span');

    expect(badge?.classList.contains('badge-fail')).toBe(true);
    expect(badge?.textContent).toContain('✗');
    expect(badge?.textContent).toContain('FAIL');
    expect(badge?.getAttribute('data-evaluation')).toBe('FAIL');
  });

  it('should render ERROR state correctly', () => {
    fixture.componentRef.setInput('evaluation', 'ERROR');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const badge = el.querySelector('span');

    expect(badge?.classList.contains('badge-error')).toBe(true);
    expect(badge?.textContent).toContain('⚠');
    expect(badge?.textContent).toContain('ERROR');
    expect(badge?.getAttribute('data-evaluation')).toBe('ERROR');
  });

  it('should render EN CURSO / pending state when evaluation is null', () => {
    fixture.componentRef.setInput('evaluation', null);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const badge = el.querySelector('span');

    expect(badge?.classList.contains('badge-pending')).toBe(true);
    expect(badge?.textContent).toContain('EN CURSO');
    expect(badge?.getAttribute('data-evaluation')).toBe('PENDING');
  });

  it('should handle showIcon and showLabel inputs', () => {
    fixture.componentRef.setInput('evaluation', 'PASS');
    fixture.componentRef.setInput('showIcon', false);
    fixture.componentRef.setInput('showLabel', true);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.icon-indicator')).toBeNull();
    expect(el.textContent).toContain('PASS');

    fixture.componentRef.setInput('showLabel', false);
    fixture.detectChanges();
    expect(el.textContent?.trim()).toBe('');
  });

  it('should apply size classes correctly', () => {
    fixture.componentRef.setInput('size', 'sm');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const badge = el.querySelector('span');
    expect(badge?.classList.contains('badge-sm')).toBe(true);

    fixture.componentRef.setInput('size', 'md');
    fixture.detectChanges();
    expect(badge?.classList.contains('badge-md')).toBe(true);
  });
});
