// HU-015: in-memory Nest + real ws; no database, broker or browser.
require('reflect-metadata');
const assert = require('node:assert/strict');
const { Module } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { WsAdapter } = require('@nestjs/platform-ws');
const { WebSocket } = require('ws');
const { RealtimeModule } = require('../dist/shared/infrastructure/websocket/realtime.module');
const { REALTIME_EVENT_PUBLISHER } = require('../dist/shared/application/ports/realtime-event-publisher.port');
const { EvaluateExecutionUseCase } = require('../dist/modules/audits/application/evaluate-execution.use-case');

class SmokeModule {}
Module({ imports: [RealtimeModule] })(SmokeModule);
function next(socket, event) {
  return new Promise((resolve, reject) => {
    const cleanup = () => { clearTimeout(timer); socket.off('message', message); socket.off('error', error); };
    const error = err => { cleanup(); reject(err); };
    const message = bytes => {
      try { const value = JSON.parse(bytes.toString()); if (value.event === event) { cleanup(); resolve(value); } }
      catch (err) { error(err); }
    };
    const timer = setTimeout(() => error(new Error('Timed out: ' + event)), 5000);
    socket.on('message', message); socket.on('error', error);
  });
}
async function main() {
  const app = await NestFactory.create(SmokeModule, { logger: false });
  app.useWebSocketAdapter(new WsAdapter(app));
  let socket;
  try {
    await app.listen(0, '127.0.0.1');
    const url = (await app.getUrl()).replace('http:', 'ws:') + '/ws';
    socket = new WebSocket(url);
    await next(socket, 'system.ready');
    const subscribed = next(socket, 'realtime.subscribed');
    socket.send(JSON.stringify({ event: 'realtime.subscribe', data: { auditId: 'AUD-SMOKE' } }));
    await subscribed;
    const received = next(socket, 'audit.evaluated');
    const now = new Date('2026-09-06T12:00:00Z');
    const repository = { evaluateLocked: async (executionId, decide) => {
      const decision = decide({ status: 'SENT', expectedResult: 'BLOCKED', observedResult: 'ALLOWED', telemetryId: 'telemetry' });
      return { auditId: 'AUD-SMOKE', executionId, testCaseId: 'case', nodeId: 'ESP32-01', evaluatedAt: decision.evaluatedAt,
        payload: { sourceNodeId: 'ESP32-01', targetId: 'TARGET-01', expectedResult: 'BLOCKED',
          observedResult: 'ALLOWED', status: 'SENT', evaluation: decision.evaluation } };
    } };
    await new EvaluateExecutionUseCase(repository, { now: () => now }, app.get(REALTIME_EVENT_PUBLISHER)).execute('execution');
    const message = await received;
    assert.equal(message.data.version, 1);
    assert.equal(message.data.auditId, 'AUD-SMOKE');
    assert.equal(message.data.nodeId, 'ESP32-01');
    assert.equal(message.data.occurredAt, now.toISOString());
    assert.equal(message.data.payload.evaluation, 'FAIL');
    assert.equal(message.data.payload.expectedResult, 'BLOCKED');
    assert.equal(message.data.payload.observedResult, 'ALLOWED');
    console.log('HU-015 smoke PASS: Nest /ws subscription -> EvaluateExecutionUseCase -> audit.evaluated FAIL');
  } finally {
    if (socket) socket.terminate();
    await app.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
