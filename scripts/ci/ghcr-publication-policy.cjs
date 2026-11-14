'use strict';

const assert = require('node:assert/strict');
const { validateVersion } = require('./release-policy.cjs');

function createPublicationPlan(context) {
  assert.equal(context.repository, 'DaiserNet/netguard-framework');
  assert.equal(context.validationResult, 'success');
  assert.equal(context.eventName, 'push');
  assert.equal(context.refType, 'tag');
  assert.equal(context.mode, 'tag');

  const version = validateVersion(context.version);
  assert.equal(context.ref, `refs/tags/${version}`);
  assert.match(context.sha, /^[a-f0-9]{40}$/);

  const imageIds = context.imageIds;
  assert(imageIds && typeof imageIds === 'object');
  assert.deepEqual(
    Object.keys(imageIds).sort(),
    ['backend', 'frontend'],
    'Se requieren exactamente las dos imágenes aprobadas.',
  );

  const images = {};

  for (const component of ['backend', 'frontend']) {
    const imageId = imageIds[component];
    assert.match(imageId, /^sha256:[a-f0-9]{64}$/);

    const repository =
      `ghcr.io/${context.repository.toLowerCase()}-${component}`;

    images[component] = {
      imageId,
      versionRef: `${repository}:${version}`,
      shaRef: `${repository}:sha-${context.sha}`,
      digestRef: `${repository}@${imageId}`,
    };
  }

  return {
    schemaVersion: 1,
    repository: context.repository,
    version,
    sha: context.sha,
    images,
  };
}

module.exports = { createPublicationPlan };