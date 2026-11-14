'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createPublicationPlan } = require('./ghcr-publication-policy.cjs');
const { publishWithSession } = require('./ghcr-publish-session.cjs');

const DIRECTORY = '/runner-temp/netguard-ghcr-Ab12CD';
const TOKEN = 'credential-for-test';

function fixture() {
  const context = {
    repository: 'DaiserNet/netguard-framework',
    validationResult: 'success',
    eventName: 'push',
    refType: 'tag',
    mode: 'tag',
    ref: 'refs/tags/v0.1.0',
    version: 'v0.1.0',
    sha: 'a'.repeat(40),
    imageIds: {
      backend: `sha256:${'b'.repeat(64)}`,
      frontend: `sha256:${'c'.repeat(64)}`,
    },
  };

  const trace = [];
  const logs = [];
  const faults = new Map();
  const tagged = new Map();
  const remote = new Map();
  let verifications = 0;
  let pushes = 0;
  let reads = 0;

  function mark(stage) {
    trace.push(stage);
    if (faults.has(stage)) throw faults.get(stage);
  }

  const options = {
    root: '/runner-temp',
    workspace: '/checkout',
    username: 'runner-test',
    token: TOKEN,
    onDirectory: async directory => {
      mark('record');
      assert.equal(directory, DIRECTORY);
    },
    log: message => {
      mark('log');
      logs.push(message);
    },
  };

  function checkDirectory(root, workspace, directory) {
    assert.deepEqual(
      [root, workspace, directory],
      [options.root, options.workspace, DIRECTORY],
    );
  }

  const dependencies = {
    createDirectory: async (root, workspace) => {
      mark('create');
      assert.deepEqual([root, workspace], [options.root, options.workspace]);
      return DIRECTORY;
    },
    verifyDirectory: async (root, workspace, directory) => {
      mark(`verify:${++verifications}`);
      checkDirectory(root, workspace, directory);
      return directory;
    },
    removeDirectory: async (root, workspace, directory) => {
      mark('cleanup');
      checkDirectory(root, workspace, directory);
    },
    createRunner: (value, settings) => {
      mark('runner');
      assert.deepEqual(value, context);
      assert.deepEqual(settings, {
        dockerConfig: DIRECTORY,
        username: options.username,
        token: TOKEN,
      });

      return {
        login: async () => { mark('login'); },
        runDocker: async args => {
          assert.equal(args[0], 'image');

          if (args[1] === 'inspect') {
            mark('inspect');
            if (args[3] === '{{.Id}}') {
              return `${tagged.get(args[4]) || ''}\n`;
            }

            const id = args[4];
            const component = Object.keys(context.imageIds)
              .find(name => context.imageIds[name] === id);
            assert(component);

            return JSON.stringify({
              id,
              os: 'linux',
              architecture: 'amd64',
              user: component === 'backend' ? '65532:65532' : '101:101',
            });
          }

          if (args[1] === 'tag') {
            mark('tag');
            tagged.set(args[3], args[2]);
            return '';
          }

          if (args[1] === 'push') {
            mark(`push:${++pushes}`);
            remote.set(args[2], tagged.get(args[2]));
            return `Pushed ${args[2]}`;
          }

          assert.fail('Operación Docker inesperada');
        },
      };
    },
    createRegistry: (value, settings) => {
      mark('registry');
      assert.deepEqual(value, context);
      assert.deepEqual(settings, { username: options.username, token: TOKEN });

      return {
        inspectRemoteDigest: async ref => {
          mark(`remote:${++reads}`);
          return remote.has(ref) ? remote.get(ref) : null;
        },
      };
    },
  };

  return {
    context, options, dependencies, trace, logs, faults, remote,
    run: () => publishWithSession(context, options, dependencies),
  };
}

test('publica las referencias aprobadas y devuelve el resultado tras limpiar', async () => {
  const w = fixture();
  const result = await w.run();
  const plan = createPublicationPlan(w.context);
  const expectedRefs = Object.values(plan.images)
    .flatMap(image => [image.versionRef, image.shaRef]);

  assert.equal(result.sha, w.context.sha);
  assert.equal(result.publications.length, 4);
  assert(result.publications.every(item => item.action === 'pushed'));
  assert.deepEqual(
    result.publications.map(item => item.ref).sort(),
    expectedRefs.sort(),
  );
  assert.equal(w.trace.at(-1), 'cleanup');
  assert.equal(w.trace.filter(stage => stage === 'cleanup').length, 1);
  assert(w.trace.indexOf('record') < w.trace.indexOf('login'));
  assert(w.trace.indexOf('verify:1') < w.trace.indexOf('login'));
  assert(w.trace.indexOf('login') < w.trace.indexOf('verify:2'));
  assert(w.trace.indexOf('verify:2') < w.trace.indexOf('push:1'));
  assert(!JSON.stringify(result).includes(TOKEN));
  assert(!w.logs.join('\n').includes(TOKEN));
});

test('rechaza ejecución manual antes de crear la sesión', async () => {
  const w = fixture();
  w.context.eventName = 'workflow_dispatch';

  await assert.rejects(w.run);
  assert.deepEqual(w.trace, []);
});

test('propaga un fallo de creación de la sesión', async () => {
  const w = fixture();
  const failure = new Error('creación fallida');
  w.faults.set('create', failure);

  await assert.rejects(w.run, error => error === failure);
  assert.deepEqual(w.trace, ['create']);
});

for (const stage of [
  'record',
  'verify:1',
  'runner',
  'registry',
  'login',
  'verify:2',
  'inspect',
  'remote:1',
  'remote:5',
  'tag',
  'push:1',
  'push:2',
  'log',
]) {
  test(`limpia las credenciales si falla ${stage}`, async () => {
    const w = fixture();
    const failure = new Error(`fallo en ${stage}`);
    w.faults.set(stage, failure);

    await assert.rejects(w.run, error => error === failure);
    assert.equal(w.trace.at(-1), 'cleanup');
    assert.equal(w.trace.filter(value => value === 'cleanup').length, 1);
  });
}

test('rechaza el resultado si falla la limpieza después de publicar', async () => {
  const w = fixture();
  const failure = new Error('limpieza fallida');
  w.faults.set('cleanup', failure);

  await assert.rejects(w.run, error => error === failure);
  assert.equal(w.remote.size, 4);
});

for (const stage of ['login', 'push:2']) {
  test(`conserva el fallo de ${stage} y el de limpieza`, async () => {
    const w = fixture();
    const primary = new Error('operación fallida');
    const cleanup = new Error('limpieza fallida');
    w.faults.set(stage, primary);
    w.faults.set('cleanup', cleanup);

    await assert.rejects(w.run, error => {
      assert(error instanceof AggregateError);
      assert.equal(error.errors[0], primary);
      assert.equal(error.errors[1], cleanup);
      return true;
    });
  });
}

test('espera a que termine la limpieza antes de resolver', { timeout: 2000 }, async () => {
  const w = fixture();
  let release;
  let announce;
  let resolved = false;
  const started = new Promise(resolve => { announce = resolve; });

  w.dependencies.removeDirectory = async () => {
    w.trace.push('cleanup');
    announce();
    await new Promise(resolve => { release = resolve; });
  };

  const pending = w.run().then(result => {
    resolved = true;
    return result;
  });

  await started;
  assert.equal(resolved, false);
  release();
  await pending;
  assert.equal(resolved, true);
});