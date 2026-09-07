import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { TopologyLegendComponent } from './topology-legend.component';

describe('TopologyLegendComponent', () => {
  let fixture: ComponentFixture<TopologyLegendComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TopologyLegendComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(TopologyLegendComponent);
    fixture.detectChanges();
  });

  it('should render legend title and items', () => {
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Leyenda de Topología');
    expect(text).toContain('Segmento Lógico');
    expect(text).toContain('Equipo / Servidor');
    expect(text).toContain('ESP32 Activo');
    expect(text).toContain('ESP32 Ejecutando');
    expect(text).toContain('ESP32 Inactivo');
    expect(text).toContain('ESP32 Error');
  });
});
