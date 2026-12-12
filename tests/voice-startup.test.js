import assert from 'node:assert/strict';
import test from 'node:test';
import { createAgoraVoiceSession } from '../src/session.js';
import { createSessionService } from '../examples/server/sessions.js';
import { backend, connection, deferred, fakeRuntime, tick } from './voice-fixtures.js';

test('parallel startup reserves and asks for the microphone before waiting for either', async (t) => {
  const reservation = deferred();
  const microphone = deferred();
  const agent = deferred();
  const reports = [];
  const runtime = fakeRuntime(t, { getUserMedia: () => microphone.promise });
  const voice = createAgoraVoiceSession({
    parallelStart: true,
    backend: backend(runtime, {
      createSession() {
        runtime.order.push('backend.reserve');
        return reservation.promise;
      },
      startAgent() {
        runtime.order.push('agent.start');
        return agent.promise;
      },
      async reportStartup({ diagnostic }) {
        reports.push(diagnostic);
      },
    }),
  });
  t.after(() => voice.stop());
  const started = voice.start();
  assert.deepEqual(runtime.order.slice(0, 3), ['audio.resume', 'backend.reserve', 'capture']);
  reservation.resolve({ id: 'reservation-1', whip: connection });
  await tick();
  assert(runtime.order.includes('agent.start'));
  assert(!runtime.order.includes('whip.connect'));

  microphone.resolve(new runtime.Stream());
  await tick();
  assert.equal(voice.getState().media, 'connected');
  assert.equal(voice.getState().lifecycle, 'starting');
  agent.resolve();
  await started;
  await tick();
  assert.equal(voice.getState().lifecycle, 'running');
  assert.equal(reports[0].status, 'ready');
  assert(reports[0].stages.every((stage) => stage.status === 'ready'));
});

test('a microphone timeout stops a parallel agent and discards a late stream', async (t) => {
  const microphone = deferred();
  const runtime = fakeRuntime(t, { getUserMedia: () => microphone.promise });
  const reports = [];
  const voice = createAgoraVoiceSession({
    parallelStart: true,
    timeout: 40,
    backend: backend(runtime, {
      async reportStartup({ diagnostic }) {
        reports.push(diagnostic);
      },
    }),
  });
  t.after(() => voice.stop());
  await assert.rejects(voice.start(), { code: 'TIMEOUT', stage: 'MICROPHONE' });
  assert(runtime.order.includes('agent.start'));
  assert(runtime.order.includes('agent.stop'));
  assert(!runtime.order.includes('whip.connect'));
  assert.equal(reports[0].errorCode, 'TIMEOUT');
  assert(
    reports[0].stages.some((stage) => stage.stage === 'MICROPHONE' && stage.status === 'pending'),
  );
  const late = new runtime.Stream();
  microphone.resolve(late);
  await tick();
  assert.equal(late.getTracks()[0].readyState, 'ended');
});

test('a WHIP signaling timeout is reported separately from ICE and cloud startup', async (t) => {
  const runtime = fakeRuntime(t, { connect: () => new Promise(() => {}) });
  const reports = [];
  const voice = createAgoraVoiceSession({
    parallelStart: true,
    timeout: 40,
    backend: backend(runtime, {
      async reportStartup({ diagnostic }) {
        reports.push(diagnostic);
      },
    }),
  });
  t.after(() => voice.stop());
  await assert.rejects(voice.start(), { code: 'TIMEOUT', stage: 'WHIP_SIGNALING' });
  assert(!reports[0].stages.some((stage) => stage.stage === 'WHIP_ICE'));
  assert.equal(reports[0].stages.find((stage) => stage.stage === 'AGENT').status, 'ready');
  assert(runtime.order.includes('whip.close'));
});

test('a diagnostic racing with cleanup is owner-only and logged once', async () => {
  const logs = [];
  const service = createSessionService({
    appId: 'a'.repeat(32),
    certificate: 'b'.repeat(32),
    baseURL: connection.baseURL,
    createAgent() {
      throw new Error('Unexpected cloud startup');
    },
    log(event, entry) {
      logs.push({ event, ...entry });
    },
  });
  const { id } = service.createSession('owner');
  await service.stopSession(id, 'owner');
  const report = {
    status: 'failed',
    errorCode: 'TIMEOUT',
    elapsedMs: 25000,
    stages: [
      { stage: 'WHIP_ICE', status: 'pending', elapsedMs: 20000, authorization: 'ignored-field' },
    ],
  };
  assert.throws(() => service.reportStartup(id, 'someone-else', report), {
    code: 'SESSION_NOT_FOUND',
  });
  assert.throws(() => service.reportStartup(id, 'owner', { ...report, elapsedMs: -1 }), {
    code: 'INVALID_VOICE_DIAGNOSTIC',
  });
  assert.deepEqual(service.reportStartup(id, 'owner', report), { recorded: true });
  service.reportStartup(id, 'owner', report);
  const received = logs.filter((entry) => entry.event === 'session.client_startup');
  assert.equal(received.length, 1);
  assert.equal(received[0].stages[0].authorization, undefined);
});
