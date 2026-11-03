import { Injectable } from '@nestjs/common';

export type EvaluationVerdict = 'PASS' | 'FAIL' | 'ERROR';

export interface EvaluationResult {
  verdict: EvaluationVerdict;
  reason: string;
}

@Injectable()
export class EvaluationEngineService {
  constructor() {}

  evaluate(expected: string, observed: string, status: string, error?: string): EvaluationResult {
    const normStatus = (status || '').trim().toUpperCase();
    const normExpected = (expected || '').trim().toUpperCase();
    const normObserved = (observed || '').trim().toUpperCase();

    if (normStatus === 'ERROR') {
      return {
        verdict: 'ERROR',
        reason: error || 'Fallo de ejecucion reportado por la sonda',
      };
    }

    if (normStatus === 'TIMEOUT' && (!normObserved || normObserved === 'UNKNOWN' || normObserved === 'ERROR')) {
      return {
        verdict: 'ERROR',
        reason: error || 'Tiempo de espera agotado sin medicion concluyente',
      };
    }

    if (normExpected === normObserved) {
      return {
        verdict: 'PASS',
        reason: `Politica cumplida: el resultado observado coincide con lo esperado (${normExpected})`,
      };
    }

    return {
      verdict: 'FAIL',
      reason: `Violacion de politica: esperado ${normExpected}, pero se observo ${normObserved}`,
    };
  }
}
