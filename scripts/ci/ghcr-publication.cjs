'use strict';

const assert = require('node:assert/strict');
const { createPublicationPlan } = require('./ghcr-publication-policy.cjs');

async function publishApprovedImages(context, io) {
  const plan = createPublicationPlan(context);

  for (const operation of [
    'inspectLocalImage',
    'inspectRemoteDigest',
    'tagImage',
    'pushImage',
  ]) {
    assert.equal(typeof io[operation], 'function', `Falta ${operation}`);
  }

  const users = {
    backend: '65532:65532',
    frontend: '101:101',
  };

  // Verificar las dos imágenes antes de modificar referencias.
  for (const [component, image] of Object.entries(plan.images)) {
    const local = await io.inspectLocalImage(image.imageId);

    assert.equal(local.id, image.imageId, `ID local diferente: ${component}`);
    assert.equal(local.os, 'linux');
    assert.equal(local.architecture, 'amd64');
    assert.equal(local.user, users[component]);
  }

  const destinations = [];

  // null significa exclusivamente que la referencia remota no existe.
  // Los errores de autenticación, red o servidor deben lanzar una excepción.
  for (const [component, image] of Object.entries(plan.images)) {
    for (const ref of [image.versionRef, image.shaRef]) {
      const existingDigest = await io.inspectRemoteDigest(ref);

      assert(
        existingDigest === null ||
          (
            typeof existingDigest === 'string' &&
            /^sha256:[a-f0-9]{64}$/.test(existingDigest)
          ),
        `Respuesta de registro inválida: ${ref}`,
      );

      assert(
        existingDigest === null || existingDigest === image.imageId,
        `La referencia ya apunta a otra imagen: ${ref}`,
      );

      destinations.push({
        component,
        ref,
        imageId: image.imageId,
        existingDigest,
      });
    }
  }

  const publications = [];

  for (const destination of destinations) {
    const { component, ref, imageId, existingDigest } = destination;
    let digest = existingDigest;
    let action = 'reused';

    if (existingDigest === null) {
      await io.tagImage(imageId, ref);
      await io.pushImage(ref);

      digest = await io.inspectRemoteDigest(ref);
      assert.equal(
        digest,
        imageId,
        `El registro no conserva el digest aprobado: ${ref}`,
      );

      action = 'pushed';
    }

    publications.push({ component, ref, digest, action });
  }

  return {
    ...plan,
    publications,
  };
}

module.exports = { publishApprovedImages };