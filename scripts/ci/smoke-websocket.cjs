'use strict';

const assert = require('node:assert/strict');
const { WebSocket } = require('ws');

const subscription = { auditId: 'AUD-SMOKE-PROXY' };

const steps = [
  {
    expected: {
      event: 'system.ready',
      data: { service: 'netguard-api' },
    },
    label: 'upgrade HTTP 101 y system.ready',
    send: { event: 'realtime.subscribe', data: subscription },
  },
  {
    expected: {
      event: 'realtime.subscribed',
      data: subscription,
    },
    label: 'suscripción confirmada',
    send: { event: 'realtime.unsubscribe', data: subscription },
  },
  {
    expected: {
      event: 'realtime.unsubscribed',
      data: subscription,
    },
    label: 'cancelación confirmada',
    send: { event: 'realtime.subscribe', data: {} },
  },
  {
    expected: {
      event: 'realtime.error',
      data: { code: 'INVALID_SUBSCRIPTION' },
    },
    label: 'suscripción inválida rechazada',
  },
];

function main() {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket('ws://frontend:8080/ws', {
      origin: 'http://frontend:8080',
      handshakeTimeout: 5000,
      maxPayload: 65536,
    });

    let position = 0;
    let upgradeStatus;
    let settled = false;

    const timer = setTimeout(
      () => finish(new Error('Tiempo agotado en smoke WebSocket')),
      15000,
    );

    function finish(error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.terminate();
      if (error) reject(error);
      else resolve();
    }

    socket.on('upgrade', (response) => {
      upgradeStatus = response.statusCode;
    });

    socket.on('error', finish);

    socket.on('message', (bytes) => {
      if (settled) return;

      try {
        assert.equal(upgradeStatus, 101, 'Upgrade distinto de HTTP 101');
        assert(position < steps.length, 'Mensaje adicional inesperado');

        const step = steps[position];
        const message = JSON.parse(bytes.toString('utf8'));
        assert.deepEqual(message, step.expected);
        console.log(`PASS: ${step.label}`);
        position += 1;

        if (step.send) socket.send(JSON.stringify(step.send));
        else socket.close(1000);
      } catch (error) {
        finish(error);
      }
    });

    socket.on('close', (code) => {
      if (settled) return;

      if (position === steps.length && code === 1000) {
        console.log('PASS: cierre WebSocket normal');
        finish();
      } else {
        finish(new Error(`Cierre inesperado: código ${code}, paso ${position}`));
      }
    });
  });
}

main().then(
  () => console.log('Smoke WebSocket aprobado.'),
  (error) => {
    console.error(`FAIL: ${error.message}`);
    process.exitCode = 1;
  },
);