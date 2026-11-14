'use strict';

const assert = require('node:assert/strict');
const { createPublicationPlan } = require('./ghcr-publication-policy.cjs');

function createDockerOperations(context, runDocker) {
  const plan = createPublicationPlan(context);
  assert.equal(typeof runDocker, 'function');

  const approvedIds = new Set();
  const approvedRefs = new Map();

  for (const image of Object.values(plan.images)) {
    approvedIds.add(image.imageId);
    approvedRefs.set(image.versionRef, image.imageId);
    approvedRefs.set(image.shaRef, image.imageId);
  }

  function expectedIdFor(ref) {
    assert(approvedRefs.has(ref), 'Referencia fuera del plan aprobado.');
    return approvedRefs.get(ref);
  }

  async function inspectLocalImage(imageId) {
    assert(approvedIds.has(imageId), 'Imagen fuera del plan aprobado.');

    const template =
      '{"id":{{json .Id}},"os":{{json .Os}},' +
      '"architecture":{{json .Architecture}},"user":{{json .Config.User}}}';

    const output = await runDocker([
      'image', 'inspect', '--format', template, imageId,
    ]);
    assert.equal(typeof output, 'string');

    const inspected = JSON.parse(output);
    assert(
      inspected !== null &&
        typeof inspected === 'object' &&
        !Array.isArray(inspected),
      'Respuesta de Docker inválida.',
    );

    return inspected;
  }

  async function tagImage(imageId, ref) {
    const expected = expectedIdFor(ref);
    assert.equal(imageId, expected, 'La referencia corresponde a otra imagen.');

    await runDocker(['image', 'tag', imageId, ref]);
  }

  async function pushImage(ref) {
    const expected = expectedIdFor(ref);
    const output = await runDocker([
      'image', 'inspect', '--format', '{{.Id}}', ref,
    ]);

    assert.equal(typeof output, 'string');
    assert.equal(
      output.trim(),
      expected,
      'La referencia local cambió antes del push.',
    );

    await runDocker(['image', 'push', ref]);
  }

  return { inspectLocalImage, tagImage, pushImage };
}

module.exports = { createDockerOperations };