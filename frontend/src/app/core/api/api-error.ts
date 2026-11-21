import { HttpErrorResponse } from '@angular/common/http';
export function apiError(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0)
      return 'No se pudo conectar con el servidor. Comprueba su dirección, la red y el proxy.';
    const message = error.error?.message;
    return (
      Array.isArray(message)
        ? message.join(' · ')
        : typeof message === 'string'
          ? message
          : `El servidor respondió ${error.status}.`
    ) as string;
  }
  return error instanceof Error ? error.message : 'No se pudo completar la operación.';
}
