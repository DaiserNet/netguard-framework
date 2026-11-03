export class TestCaseNotFoundError extends Error {
  constructor(id: string) {
    super(`Caso de auditoría con ID '${id}' no encontrado`);
    this.name = 'TestCaseNotFoundError';
  }
}

export class NodeNotAvailableError extends Error {
  constructor(nodeId: string, currentStatus: string, reason?: string | null) {
    super(
      `La sonda física '${nodeId}' no está disponible (Estado actual: ${currentStatus}${
        reason ? ` - ${reason}` : ''
      })`,
    );
    this.name = 'NodeNotAvailableError';
  }
}

export class TargetMissingIpError extends Error {
  constructor(targetId: string) {
    super(
      `El activo objetivo '${targetId}' está declarado en la topología pero no cuenta con una dirección IP asignada para auditoría`,
    );
    this.name = 'TargetMissingIpError';
  }
}

export class ExecutionDispatchError extends Error {
  constructor(executionId: string, details?: string) {
    super(
      `Fallo al despachar el comando de auditoría por el broker MQTT (Ejecución: ${executionId})${
        details ? `: ${details}` : ''
      }`,
    );
    this.name = 'ExecutionDispatchError';
  }
}
