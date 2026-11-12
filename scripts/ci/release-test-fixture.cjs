'use strict';

function releaseFixture() {
  const sha = 'a'.repeat(40);
  const repository = 'DaiserNet/netguard-framework';
  const approved = { status: 'completed', conclusion: 'success' };
  const repositoryInfo = { id: 17, full_name: repository };

  const run = {
    id: 100,
    run_number: 45,
    run_attempt: 1,
    workflow_id: 10,
    repository: { ...repositoryInfo },
    head_repository: { ...repositoryInfo },
    event: 'push',
    head_branch: 'main',
    head_sha: sha,
    ...approved,
  };

  const jobs = [
    'Calidad del backend',
    'Calidad del frontend',
    'Integración del backend',
    'Construcción y smoke de imágenes',
    'Control final de CI',
    'Seguridad de dependencias / Auditoría de dependencias (backend)',
    'Seguridad de dependencias / Auditoría de dependencias (frontend)',
  ].map(name => ({
    name,
    run_id: run.id,
    head_sha: sha,
    steps: [],
    ...approved,
  }));

  jobs.find(job => job.name === 'Calidad del backend').steps = [{
    name: 'Probar controles del release',
    ...approved,
  }];

  jobs.find(job => job.name === 'Construcción y smoke de imágenes').steps = [
    'Construir imagen del backend',
    'Construir imagen del frontend',
    'Analizar imágenes con Trivy',
    'Guardar informes de Trivy',
    'Ejecutar smoke HTTP, WebSocket y autenticación',
    'Exportar imágenes verificadas',
    'Limpiar infraestructura y contexto smoke',
    'Guardar resultados del smoke de imágenes',
    'Guardar imágenes verificadas',
  ].map(name => ({ name, ...approved }));

  jobs.find(job => job.name === 'Control final de CI').steps = [{
    name: 'Exigir éxito de todos los controles',
    ...approved,
  }];

  return {
    tag: 'v1.2.3',
    sha,
    repository,
    workflow: {
      id: 10,
      path: '.github/workflows/ci.yml',
      state: 'active',
    },
    comparison: {
      base_commit: { sha },
      merge_base_commit: { sha },
      status: 'identical',
    },
    run,
    jobs,
    artifacts: [{
      id: 500,
      name: 'tested-images-100-1',
      size_in_bytes: 1024,
      expired: false,
      expires_at: new Date(Date.now() + 86400000).toISOString(),
      digest: `sha256:${'b'.repeat(64)}`,
      workflow_run: {
        id: 100,
        head_sha: sha,
        head_branch: 'main',
        repository_id: 17,
        head_repository_id: 17,
      },
    }],
  };
}

module.exports = { releaseFixture };