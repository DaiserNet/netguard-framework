/**
 * NetGuard-ESP: Script de Inicializacion Automatizada "One-Command"
 *
 * Configura el entorno completo del monorepo.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const BACKEND_DIR = path.join(ROOT, 'backend');
const ENV_PATH = path.join(BACKEND_DIR, '.env');
const ENV_EXAMPLE_PATH = path.join(BACKEND_DIR, '.env.example');

function logStep(step, total, title) {
  console.log(`\n======================================================`);
  console.log(`[Paso ${step}/${total}] ${title}`);
  console.log(`======================================================`);
}

function run(command, cwd = ROOT, stdio = 'inherit') {
  try {
    return execSync(command, { cwd, stdio, encoding: 'utf8' });
  } catch (error) {
    throw new Error(`Fallo comando: '${command}'\n${error.message}`);
  }
}

function runSafe(command, cwd = ROOT) {
  try {
    return { ok: true, output: execSync(command, { cwd, stdio: 'pipe', encoding: 'utf8' }) };
  } catch (error) {
    return { ok: false, error };
  }
}

function generateFallbackSecret(bytes = 16) {
  return crypto.randomBytes(bytes).toString('hex');
}

function ensureEnvironmentFile() {
  let envContent = '';
  if (fs.existsSync(ENV_PATH)) {
    envContent = fs.readFileSync(ENV_PATH, 'utf8');
  } else if (fs.existsSync(ENV_EXAMPLE_PATH)) {
    console.log('-> Creando backend/.env a partir de .env.example...');
    envContent = fs.readFileSync(ENV_EXAMPLE_PATH, 'utf8');
  } else {
    throw new Error('No se encontro backend/.env ni backend/.env.example');
  }

  const lines = envContent.split(/\r?\n/);
  const map = new Map();

  for (const line of lines) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match) {
      map.set(match[1], match[2].trim());
    }
  }

  let modified = false;

  // 1. Validar / Generar JWT_SECRET con >= 32 caracteres criptograficos
  const currentJwt = map.get('JWT_SECRET') || '';
  if (!currentJwt || currentJwt.length < 32) {
    const generatedJwt = crypto.randomBytes(32).toString('hex'); // 64 caracteres
    map.set('JWT_SECRET', generatedJwt);
    console.log('-> Generado JWT_SECRET criptografico seguro (64 caracteres hex).');
    modified = true;
  }

  // 2. Validar POSTGRES_PASSWORD
  let pgPass = map.get('POSTGRES_PASSWORD') || '';
  if (!pgPass) {
    pgPass = process.env.POSTGRES_PASSWORD || generateFallbackSecret(16);
    map.set('POSTGRES_PASSWORD', pgPass);
    console.log('-> Establecido POSTGRES_PASSWORD seguro para entorno local.');
    modified = true;
  }

  // 3. Validar DATABASE_URL
  const currentDbUrl = map.get('DATABASE_URL') || '';
  if (!currentDbUrl) {
    const dbUrl = `postgresql://netguard:${pgPass}@127.0.0.1:5432/netguard?schema=public`;
    map.set('DATABASE_URL', dbUrl);
    console.log('-> Configurada DATABASE_URL sincronizada con credenciales de PostgreSQL.');
    modified = true;
  }

  // 4. Validar OPERATOR_PASSWORD
  const currentOpPass = map.get('OPERATOR_PASSWORD') || '';
  if (!currentOpPass) {
    const generatedOpPass = process.env.OPERATOR_PASSWORD || generateFallbackSecret(16);
    map.set('OPERATOR_PASSWORD', generatedOpPass);
    console.log('-> Configurada contrasena inicial de operador.');
    modified = true;
  }

  // 5. Validar EMQX_NODE_COOKIE
  const currentCookie = map.get('EMQX_NODE_COOKIE') || '';
  if (!currentCookie) {
    map.set('EMQX_NODE_COOKIE', crypto.randomBytes(16).toString('hex'));
    modified = true;
  }

  if (modified || !fs.existsSync(ENV_PATH)) {
    const newLines = [];
    const writtenKeys = new Set();

    for (const line of lines) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match) {
        const key = match[1];
        if (map.has(key)) {
          newLines.push(`${key}=${map.get(key)}`);
          writtenKeys.add(key);
        } else {
          newLines.push(line);
        }
      } else {
        newLines.push(line);
      }
    }

    for (const [k, v] of map.entries()) {
      if (!writtenKeys.has(k)) {
        newLines.push(`${k}=${v}`);
      }
    }

    fs.writeFileSync(ENV_PATH, newLines.join('\n'), 'utf8');
    console.log('-> backend/.env actualizado correctamente.');
  } else {
    console.log('-> backend/.env ya contiene las variables requeridas.');
  }
}

async function main() {
  console.log(`\n======================================================`);
  console.log(`  NETGUARD-ESP: Orquestador Central "One-Command"     `);
  console.log(`======================================================\n`);

  // Paso 1: Configurar variables de entorno y JWT
  logStep(1, 7, 'Verificacion y blindaje de variables de entorno (.env)');
  ensureEnvironmentFile();

  // Paso 2: Generar certificados TLS y bootstrap de EMQX
  logStep(2, 7, 'Generacion de Certificados TLS y Bootstrap MQTT');
  const setupMqttPath = path.join(BACKEND_DIR, 'scripts', 'setup-mqtt-lab.cjs');
  run(`node "${setupMqttPath}"`, BACKEND_DIR);

  // Paso 3: Verificar Docker Desktop y levantar infraestructura
  logStep(3, 7, 'Despliegue de Infraestructura Local (Docker Compose)');
  const dockerCheck = runSafe('docker info');
  let dockerRunning = dockerCheck.ok;

  if (dockerRunning) {
    console.log('-> Docker detectado activo. Levantando PostgreSQL y EMQX...');
    const composePath = path.join(BACKEND_DIR, 'compose.yaml');
    run(`docker compose -f "${composePath}" up -d --wait`, BACKEND_DIR);
  } else {
    console.warn('\n[AVISO] Docker Desktop no esta ejecutandose o no esta accesible.');
    console.warn('Inicia Docker Desktop para habilitar la persistencia PostgreSQL y el broker EMQX.');
  }

  // Paso 4: Generacion de Prisma Client
  logStep(4, 7, 'Generacion de Tipos y Cliente Prisma ORM');
  run('npm run prisma:generate', BACKEND_DIR);

  // Paso 5: Migraciones y Seeders (si Docker esta activo)
  logStep(5, 7, 'Migracion de Esquema de Base de Datos y Seeders');
  if (dockerRunning) {
    try {
      console.log('-> Aplicando migraciones de Prisma en PostgreSQL...');
      run('npm run prisma:migrate:deploy', BACKEND_DIR);

      console.log('-> Poblando datos iniciales (Admin, Topologia de Laboratorio y Casos de Prueba)...');
      run('npm run seed:admin', BACKEND_DIR);
      run('npm run seed:topology', BACKEND_DIR);
      run('npm run seed:cases', BACKEND_DIR);
    } catch (err) {
      console.warn(`[AVISO] Ocurrio un problema al ejecutar migraciones/seeders: ${err.message}`);
    }
  } else {
    console.log('-> Se omiten migraciones y seeders debido a que Docker no esta disponible.');
  }

  // Paso 6: Verificacion de Contratos de Comunicacion
  logStep(6, 7, 'Verificacion de Contratos JSON Schema (BE-01)');
  const verifyContractsPath = path.join(ROOT, 'scripts', 'verify-contracts.cjs');
  if (fs.existsSync(verifyContractsPath)) {
    run(`node "${verifyContractsPath}"`, ROOT);
  } else {
    console.log('-> Script de contratos no encontrado aun (en construccion).');
  }

  // Paso 7: Resumen final de servicios
  logStep(7, 7, 'Resumen de Servicios e Inicio del Sistema');
  console.log(`
  ✔ Backend API:        http://localhost:3000
  ✔ Frontend Dashboard: http://localhost:4200
  ✔ Broker EMQX (TLS):  mqtts://localhost:8883
  ✔ PostgreSQL:         localhost:5432 (Base: netguard)
  ✔ Usuario Admin:      admin
  ✔ Contrasena Admin:   (Configurada en backend/.env -> OPERATOR_PASSWORD)

  Para iniciar desarrollo:
    npm run dev:backend   (En una terminal)
    npm run dev:frontend  (En otra terminal)

  O ejecutar pruebas completas:
    npm run test:all
`);
}

main().catch((err) => {
  console.error('\nError fatal durante setup-all:', err.message);
  process.exit(1);
});
