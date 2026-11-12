'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { collectReleaseEvidence } = require('./select-release-ci.cjs');
const { releaseFixture } = require('./release-test-fixture.cjs');

function reply(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => structuredClone(body),
  };
}

function mockGitHub(data, override = () => undefined) {
  const calls = [];
  const counts = new Map();
  const base = `/repos/${data.repository}`;

  const fetchImpl = async (address, options) => {
    const url = new URL(address);
    calls.push({ url, options });
    const count = (counts.get(url.pathname) ?? 0) + 1;
    counts.set(url.pathname, count);

    const custom = override(url, count);
    if (custom !== undefined) return custom;

    assert.equal(url.origin, 'https://api.github.com');
    assert(url.pathname.startsWith(base + '/'));
    const route = url.pathname.slice(base.length);

    function page(field, items) {
      const number = Number(url.searchParams.get('page'));
      assert(Number.isInteger(number) && number > 0);
      const start = (number - 1) * 100;
      return reply({
        total_count: items.length,
        [field]: items.slice(start, start + 100),
      });
    }

    if (route === '/actions/workflows/ci.yml') {
      return reply(data.workflow);
    }
    if (route === `/compare/${data.sha}...main`) {
      return reply(data.comparison);
    }
    if (route === `/actions/workflows/${data.workflow.id}/runs`) {
      return page('workflow_runs', data.runs ?? [data.run]);
    }
    if (
      route ===
      `/actions/runs/${data.run.id}/attempts/${data.run.run_attempt}/jobs`
    ) {
      return page('jobs', data.jobs);
    }
    if (route === `/actions/runs/${data.run.id}/artifacts`) {
      return page('artifacts', data.artifacts);
    }

    const detail = /^\/actions\/runs\/([0-9]+)$/.exec(route);
    if (detail) {
      const run = (data.runs ?? [data.run])
        .find(item => item.id === Number(detail[1]));
      assert(run, `Ejecución simulada desconocida: ${route}`);
      return reply(run);
    }

    throw new Error(`Consulta inesperada: ${route}`);
  };

  return { fetchImpl, calls };
}

function collect(data, mock) {
  return collectReleaseEvidence({
    repository: data.repository,
    sha: data.sha,
    tag: data.tag,
    token: 'test-token',
    fetchImpl: mock.fetchImpl,
  });
}

test('consulta el SHA exacto y los jobs del intento seleccionado', async () => {
  const data = releaseFixture();
  const mock = mockGitHub(data);
  const result = await collect(data, mock);

  assert.equal(result.artifactId, '500');
  assert.equal(result.ciRunAttempt, '1');
  assert(mock.calls.some(({ url }) =>
    url.pathname.endsWith('/runs/100/attempts/1/jobs')));

  for (const { url, options } of mock.calls) {
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, 'Bearer test-token');

    if (url.pathname.endsWith('/workflows/10/runs')) {
      assert.equal(url.searchParams.get('head_sha'), data.sha);
      assert.equal(url.searchParams.get('branch'), 'main');
      assert.equal(url.searchParams.get('event'), 'push');
      assert.equal(url.searchParams.get('per_page'), '100');
      assert.equal(url.searchParams.get('status'), null);
    }
  }
});

test('recupera las páginas de ejecuciones, jobs y artefactos', async () => {
  const data = releaseFixture();
  data.run.run_number = 200;
  data.runs = Array.from({ length: 100 }, (_, index) => ({
    ...data.run,
    id: 1000 + index,
    run_number: index + 1,
  }));
  data.runs.push(data.run);

  for (let index = 0; index < 98; index++) {
    data.jobs.push({
      name: `Auxiliar-${index}`,
      run_id: data.run.id,
      head_sha: data.sha,
      status: 'completed',
      conclusion: 'success',
      steps: [],
    });
  }
  for (let index = 0; index < 100; index++) {
    data.artifacts.push({
      ...data.artifacts[0],
      id: 501 + index,
      name: `otro-artefacto-${index}`,
    });
  }

  const mock = mockGitHub(data);
  assert.equal((await collect(data, mock)).artifactId, '500');

  for (const suffix of ['/workflows/10/runs', '/jobs', '/artifacts']) {
    assert(mock.calls.some(({ url }) =>
      url.pathname.endsWith(suffix) && url.searchParams.get('page') === '2'));
  }
});

for (const status of [401, 403, 500]) {
  test(`bloquea ante HTTP ${status}`, async () => {
    const data = releaseFixture();
    const mock = mockGitHub(data, () => reply({}, status));
    await assert.rejects(collect(data, mock), new RegExp(`HTTP ${status}`));
  });
}

test('propaga un error de red', async () => {
  const data = releaseFixture();
  const mock = mockGitHub(data, () => {
    throw new Error('Fallo de red simulado');
  });
  await assert.rejects(collect(data, mock), /Fallo de red simulado/);
});

test('bloquea una respuesta JSON inválida', async () => {
  const data = releaseFixture();
  const mock = mockGitHub(data, () => ({
    ok: true,
    status: 200,
    json: async () => { throw new SyntaxError('JSON inválido simulado'); },
  }));
  await assert.rejects(collect(data, mock), SyntaxError);
});

test('bloquea una paginación incompleta', async () => {
  const data = releaseFixture();
  const mock = mockGitHub(data, url => {
    if (!url.pathname.endsWith('/jobs')) return undefined;
    return reply({
      total_count: data.jobs.length + 1,
      jobs: url.searchParams.get('page') === '1' ? data.jobs : [],
    });
  });
  await assert.rejects(collect(data, mock), /Paginación incompleta/);
});

test('bloquea un recuento que cambia entre páginas', async () => {
  const data = releaseFixture();
  const mock = mockGitHub(data, (url, count) => {
    if (!url.pathname.endsWith('/jobs')) return undefined;
    return reply({
      total_count: data.jobs.length + count,
      jobs: count === 1 ? data.jobs : [],
    });
  });
  await assert.rejects(collect(data, mock), /El listado cambió/);
});

test('bloquea si aparece una CI más reciente durante la consulta', async () => {
  const data = releaseFixture();
  const mock = mockGitHub(data, (url, count) => {
    if (!url.pathname.endsWith('/workflows/10/runs') || count !== 2) {
      return undefined;
    }
    return reply({
      total_count: 2,
      workflow_runs: [
        data.run,
        { ...data.run, id: 101, run_number: 46 },
      ],
    });
  });
  await assert.rejects(collect(data, mock), /Apareció una CI más reciente/);
});

test('bloquea si cambia el intento durante la consulta', async () => {
  const data = releaseFixture();
  const mock = mockGitHub(data, (url, count) => {
    if (!url.pathname.endsWith('/actions/runs/100') || count !== 2) {
      return undefined;
    }
    return reply({ ...data.run, run_attempt: 2 });
  });
  await assert.rejects(collect(data, mock), /El intento de CI cambió/);
});

test('rechaza la CI nueva fallida aunque exista una anterior verde', async () => {
  const data = releaseFixture();
  data.runs = [
    data.run,
    { ...data.run, id: 101, run_number: 46, conclusion: 'failure' },
  ];

  await assert.rejects(
    collect(data, mockGitHub(data)),
    /La CI más reciente no fue aprobada/,
  );
});