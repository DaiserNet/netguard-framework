'use strict';

const assert = require('node:assert/strict');
const { createPublicationPlan } = require('./ghcr-publication-policy.cjs');
const {
  createCredentialDirectory,
  verifyCredentialDirectory,
  removeCredentialDirectory,
} = require('./ghcr-credential-directory.cjs');
const { createDockerRunner } = require('./ghcr-docker-runner.cjs');
const { createDockerOperations } = require('./ghcr-docker.cjs');
const { createGhcrRegistry } = require('./ghcr-registry.cjs');
const { publishApprovedImages } = require('./ghcr-publication.cjs');

const defaults = {
  createDirectory: createCredentialDirectory,
  verifyDirectory: verifyCredentialDirectory,
  removeDirectory: removeCredentialDirectory,
  createRunner: createDockerRunner,
  createOperations: createDockerOperations,
  createRegistry: createGhcrRegistry,
  publishImages: publishApprovedImages,
};

async function publishWithSession(context, {
  root,
  workspace,
  username,
  token,
  onDirectory = () => {},
  log = message => console.log(message),
}, dependencies = {}) {
  createPublicationPlan(context);
  assert.equal(typeof onDirectory, 'function');
  assert.equal(typeof log, 'function');

  const services = { ...defaults, ...dependencies };
  for (const name of Object.keys(defaults)) {
    assert.equal(typeof services[name], 'function', `Falta ${name}`);
  }

  const directory = await services.createDirectory(root, workspace);
  let publication;
  let primaryError;
  let failed = false;

  try {
    await onDirectory(directory);
    await services.verifyDirectory(root, workspace, directory);

    const runner = services.createRunner(context, {
      dockerConfig: directory,
      username,
      token,
    });
    const registry = services.createRegistry(context, { username, token });
    const operations = services.createOperations(context, async args => {
      const output = await runner.runDocker(args);
      if (args[1] === 'push' && output) {
        log(output);
      }
      return output;
    });

    await runner.login();
    log('Autenticación Docker en GHCR completada.');
    await services.verifyDirectory(root, workspace, directory);

    publication = await services.publishImages(context, {
      ...operations,
      inspectRemoteDigest: async ref => {
        const digest = await registry.inspectRemoteDigest(ref);
        log(JSON.stringify({ registryRef: ref, digest }));
        return digest;
      },
    });
  } catch (error) {
    failed = true;
    primaryError = error;
  }

  try {
    await services.removeDirectory(root, workspace, directory);
  } catch (cleanupError) {
    if (failed) {
      throw new AggregateError(
        [primaryError, cleanupError],
        'Fallaron la operación de publicación y la limpieza de credenciales.',
      );
    }
    throw cleanupError;
  }

  if (failed) {
    throw primaryError;
  }

  return publication;
}

module.exports = { publishWithSession };