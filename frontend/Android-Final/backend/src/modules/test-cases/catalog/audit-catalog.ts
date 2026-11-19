import { ExpectedResult, TestVector } from '../../../generated/prisma/client';

export interface AuditTemplate {
  readonly templateId: string;
  readonly name: string;
  readonly description: string;
  readonly vector: TestVector;
  readonly protocol: string;
  readonly defaultPort: number | null;
  readonly defaultExpectedResult: ExpectedResult;
  readonly category: string;
  readonly defaultTimeoutMs: number;
}

export const AUDIT_CATALOG: readonly AuditTemplate[] = [
  {
    templateId: 'TCP_CONNECTIVITY_HTTP',
    name: 'Auditoría de Servicio Web HTTP',
    description: 'Verifica la apertura y accesibilidad del puerto web estándar TCP 80 desde la sonda física.',
    vector: TestVector.CONNECTIVITY,
    protocol: 'TCP',
    defaultPort: 80,
    defaultExpectedResult: ExpectedResult.ALLOWED,
    category: 'Servicios Web',
    defaultTimeoutMs: 5000,
  },
  {
    templateId: 'TCP_CONNECTIVITY_HTTPS',
    name: 'Auditoría de Servicio Seguro HTTPS',
    description: 'Valida la conectividad a nivel de socket TCP hacia el puerto seguro 443.',
    vector: TestVector.CONNECTIVITY,
    protocol: 'TCP',
    defaultPort: 443,
    defaultExpectedResult: ExpectedResult.ALLOWED,
    category: 'Servicios Web',
    defaultTimeoutMs: 5000,
  },
  {
    templateId: 'TCP_CONNECTIVITY_SSH',
    name: 'Auditoría de Exposición de Puerto SSH',
    description: 'Comprueba si la interfaz de administración remota SSH (puerto 22) está accesible o filtrada.',
    vector: TestVector.CONNECTIVITY,
    protocol: 'TCP',
    defaultPort: 22,
    defaultExpectedResult: ExpectedResult.ALLOWED,
    category: 'Administración y Gestión',
    defaultTimeoutMs: 5000,
  },
  {
    templateId: 'TCP_CONNECTIVITY_DATABASE',
    name: 'Verificación de Filtrado a Base de Datos PostgreSQL',
    description: 'Verifica que el puerto 5432 de PostgreSQL se encuentre bloqueado por firewall ante sondas de usuario.',
    vector: TestVector.CONNECTIVITY,
    protocol: 'TCP',
    defaultPort: 5432,
    defaultExpectedResult: ExpectedResult.BLOCKED,
    category: 'Bases de Datos y Almacenamiento',
    defaultTimeoutMs: 5000,
  },
  {
    templateId: 'PORT_SCAN_RECON',
    name: 'Reconocimiento y Mapeo de Puertos Principales',
    description: 'Escaneo controlado de puertos TCP para relevar los servicios expuestos en el host objetivo.',
    vector: TestVector.RECONNAISSANCE,
    protocol: 'TCP',
    defaultPort: null,
    defaultExpectedResult: ExpectedResult.ALLOWED,
    category: 'Reconocimiento de Infraestructura',
    defaultTimeoutMs: 15000,
  },
  {
    templateId: 'TLS_SECURITY_AUDIT',
    name: 'Inspección de Certificados y Parámetros TLS',
    description: 'Auditoría de negociación TLS sobre el puerto 443 para comprobar vigencia de certificados y cifrado.',
    vector: TestVector.TLS_AUDIT,
    protocol: 'TLS',
    defaultPort: 443,
    defaultExpectedResult: ExpectedResult.ALLOWED,
    category: 'Criptografía y Cifrado',
    defaultTimeoutMs: 8000,
  },
  {
    templateId: 'SEGMENT_ISOLATION_CHECK',
    name: 'Verificación de Aislamiento Total entre VLANs',
    description: 'Comprueba que no exista enrutamiento entre segmentos aislados (resultado esperado: UNREACHABLE).',
    vector: TestVector.CONNECTIVITY,
    protocol: 'TCP',
    defaultPort: 80,
    defaultExpectedResult: ExpectedResult.UNREACHABLE,
    category: 'Segmentación de Red',
    defaultTimeoutMs: 5000,
  },
];
