'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  validateVersion,
  selectLatestRun,
  validateReleaseEvidence,
} = require('./release-policy.cjs');
const { releaseFixture } = require('./release-test-fixture.cjs');

for (const tag of ['v0.0.0', 'v1.2.3', 'v10.20.30']) {
  test(`acepta la versión ${tag}`, () => {
    assert.equal(validateVersion(tag), tag);
  });
}

for (const tag of [
  '1.2.3',
  'v1.2',
  'v01.2.3',
  'v1.02.3',
  'v1.2.03',
  'v1.2.3-rc.1',
  'v1.2.3+build',
  'v1.2.3\n',
  'v1.2.3\r',
  ' v1.2.3',
  'v1.2.3 ',
  `v${'1'.repeat(128)}.0.0`,
  null,
  42,
]) {
  test(`rechaza la versión ${JSON.stringify(tag)}`, () => {
    assert.throws(() => validateVersion(tag));
  });
}

const previousGreen = {
  id: 100,
  run_number: 45,
  status: 'completed',
  conclusion: 'success',
};

for (const state of ['failure', 'cancelled', 'in_progress']) {
  test(`selecciona la CI nueva con ${state}, sin recurrir a la verde anterior`, () => {
    const newer = {
      id: 101,
      run_number: 46,
      status: state === 'in_progress' ? 'in_progress' : 'completed',
      conclusion: state === 'in_progress' ? null : state,
    };

    for (const runs of [
      [previousGreen, newer],
      [newer, previousGreen],
    ]) {
      assert.equal(selectLatestRun(runs).id, newer.id);
    }
  });
}

test('selecciona por número de ejecución, independientemente del orden', () => {
  const newest = { id: 102, run_number: 47 };
  const middle = { id: 101, run_number: 46 };

  assert.equal(
    selectLatestRun([middle, newest, previousGreen]).id,
    newest.id,
  );
});

test('rechaza la ausencia de CI candidata', () => {
  assert.throws(() => selectLatestRun([]));
});

test('rechaza una selección ambigua de la CI más reciente', () => {
  assert.throws(() => selectLatestRun([
    { id: 100, run_number: 45 },
    { id: 101, run_number: 45 },
  ]));
});

function imageStep(data, name) {
  return data.jobs
    .find(job => job.name === 'Construcción y smoke de imágenes')
    .steps.find(step => step.name === name);
}

test('autoriza evidencia completa y devuelve las referencias verificadas', () => {
  const data = releaseFixture();
  const result = validateReleaseEvidence(data);

  assert.equal(result.sha, data.sha);
  assert.equal(result.version, data.tag);
  assert.equal(result.ciRunId, '100');
  assert.equal(result.ciRunAttempt, '1');
  assert.equal(result.artifactId, '500');
  assert.equal(result.artifactDigest, data.artifacts[0].digest);
});

test('acepta un commit integrado aunque main haya avanzado', () => {
  const data = releaseFixture();
  data.comparison.status = 'ahead';
  assert.equal(validateReleaseEvidence(data).sha, data.sha);
});

const rejectionCases = [
  ['commit fuera de main', data => {
    data.comparison.merge_base_commit.sha = 'c'.repeat(40);
  }],
  ['historia divergente', data => {
    data.comparison.status = 'diverged';
  }],
  ['otro workflow', data => {
    data.run.workflow_id = 999;
  }],
  ['CI de pull_request', data => {
    data.run.event = 'pull_request';
  }],
  ['CI manual', data => {
    data.run.event = 'workflow_dispatch';
  }],
  ['CI de otra rama', data => {
    data.run.head_branch = 'develop';
  }],
  ['CI de otro SHA', data => {
    data.run.head_sha = 'c'.repeat(40);
  }],
  ['CI procedente de un fork', data => {
    data.run.head_repository.id = 999;
  }],
  ['CI todavía en ejecución', data => {
    data.run.status = 'in_progress';
    data.run.conclusion = null;
  }],
  ['gate ausente', data => {
    data.jobs = data.jobs.filter(job => job.name !== 'Control final de CI');
  }],
  ['auditoría ausente', data => {
    data.jobs.pop();
  }],
  ['gate duplicado', data => {
    data.jobs.push(structuredClone(
      data.jobs.find(job => job.name === 'Control final de CI'),
    ));
  }],
  ['job de otra ejecución', data => {
    data.jobs[0].run_id = 999;
  }],
  ['Trivy omitido aunque el job figure verde', data => {
    imageStep(data, 'Analizar imágenes con Trivy').conclusion = 'skipped';
  }],
  ['subida omitida aunque el job figure verde', data => {
    imageStep(data, 'Guardar imágenes verificadas').conclusion = 'skipped';
  }],
  ['paso del gate omitido aunque el job figure verde', data => {
    data.jobs.find(job => job.name === 'Control final de CI')
      .steps[0].conclusion = 'skipped';
  }],
  ['artefacto ausente', data => {
    data.artifacts = [];
  }],
  ['artefacto duplicado', data => {
    data.artifacts.push(structuredClone(data.artifacts[0]));
  }],
  ['artefacto de otro intento', data => {
    data.artifacts[0].name = 'tested-images-100-2';
  }],
  ['artefacto marcado como expirado', data => {
    data.artifacts[0].expired = true;
  }],
  ['fecha vencida aunque expired sea false', data => {
    data.artifacts[0].expires_at = '2000-01-01T00:00:00Z';
  }],
  ['artefacto de otro SHA', data => {
    data.artifacts[0].workflow_run.head_sha = 'c'.repeat(40);
  }],
  ['digest ausente', data => {
    delete data.artifacts[0].digest;
  }],
  ['digest con salto de línea', data => {
    data.artifacts[0].digest += '\n';
  }],
  ['SHA con salto de línea', data => {
    data.sha += '\n';
  }],
  ['repositorio con salto de línea', data => {
    data.repository += '\n';
  }],
  ['pruebas del release ausentes', data => {
    data.jobs.find(job => job.name === 'Calidad del backend').steps = [];
  }],
  ['pruebas del release omitidas aunque el job figure verde', data => {
    data.jobs.find(job => job.name === 'Calidad del backend')
      .steps.find(step => step.name === 'Probar controles del release')
      .conclusion = 'skipped';
  }],
];

for (const [name, change] of rejectionCases) {
  test(`bloquea autorización: ${name}`, () => {
    const data = releaseFixture();
    change(data);
    assert.throws(
      () => validateReleaseEvidence(data),
      { code: 'ERR_ASSERTION' },
    );
  });
}

for (const jobName of releaseFixture().jobs.map(job => job.name)) {
  for (const state of ['failure', 'cancelled', 'skipped']) {
    test(`bloquea ${jobName} con resultado ${state}`, () => {
      const data = releaseFixture();
      data.jobs.find(job => job.name === jobName).conclusion = state;
      assert.throws(
        () => validateReleaseEvidence(data),
        { code: 'ERR_ASSERTION' },
      );
    });
  }
}

test('una CI nueva fallida bloquea aunque exista una anterior verde', () => {
  const data = releaseFixture();
  const newer = {
    ...data.run,
    id: 101,
    run_number: 46,
    conclusion: 'failure',
  };

  data.run = selectLatestRun([data.run, newer]);

  assert.throws(
    () => validateReleaseEvidence(data),
    /CI seleccionada: resultado no aprobado/,
  );
});