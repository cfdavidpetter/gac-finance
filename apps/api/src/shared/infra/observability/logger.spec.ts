import { describe, expect, it } from 'vitest';
import { LogCapture } from '../../../../test/logs.js';
import { requestContext } from './RequestContext.js';
import { createRootLogger, PinoLogger, PinoNestLogger } from './logger.js';

function setup(level = 'info') {
  const logs = new LogCapture();
  const root = createRootLogger(level, logs);
  return { logs, root };
}

describe('root logger', () => {
  it('writes JSON with the service, a readable level and an ISO time', () => {
    const { logs, root } = setup();

    root.info({ a: 1 }, 'hello');

    expect(logs.lines[0]).toMatchObject({ service: 'gac-finance-api', level: 'info', msg: 'hello', a: 1 });
    expect(logs.lines[0]!.time).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('stamps every line with the trace and the user of the flow', () => {
    const { logs, root } = setup();

    requestContext.run({ traceId: 'abc' }, () => {
      root.info('before sign in');
      requestContext.setUser('u-1');
      root.info('after sign in');
    });
    root.info('outside');

    expect(logs.lines.map((l) => [l.msg, l.trace_id, l.user_id])).toEqual([
      ['before sign in', 'abc', undefined],
      ['after sign in', 'abc', 'u-1'],
      ['outside', undefined, undefined],
    ]);
  });

  it('removes credentials that slip into the fields', () => {
    const { logs, root } = setup();

    root.info({ body: { email: 'a@b.co', password: 'x', refreshToken: 'y' }, headers: { authorization: 'Bearer z' } }, 'request');

    expect(logs.lines[0]!.body).toEqual({ email: 'a@b.co' });
    expect(logs.lines[0]!.headers).toEqual({});
  });

  it('respects the level', () => {
    const { logs, root } = setup('warn');
    root.info('hidden');
    root.warn('shown');
    expect(logs.lines.map((l) => l.msg)).toEqual(['shown']);
  });
});

describe('PinoLogger (core port)', () => {
  it('logs the message with its context fields', () => {
    const { logs, root } = setup();

    new PinoLogger(root).warn('ledger outcome unknown', { operationId: 'op-1' });

    expect(logs.lines[0]).toMatchObject({ level: 'warn', msg: 'ledger outcome unknown', operationId: 'op-1' });
  });
});

describe('PinoNestLogger', () => {
  it('takes the class name Nest passes last as the context', () => {
    const { logs, root } = setup();

    new PinoNestLogger(root).log('Nest application successfully started', 'NestApplication');

    expect(logs.lines[0]).toMatchObject({ level: 'info', msg: 'Nest application successfully started', context: 'NestApplication' });
  });

  it('spreads an object message into fields, using its msg', () => {
    const { logs, root } = setup();

    new PinoNestLogger(root).warn({ msg: 'event delivery failed', eventId: 'e1' }, 'OutboxRelay');

    expect(logs.lines[0]).toMatchObject({ level: 'warn', msg: 'event delivery failed', eventId: 'e1', context: 'OutboxRelay' });
  });

  it('keeps the stack of Logger.error(message, stack)', () => {
    const { logs, root } = setup();

    new PinoNestLogger(root).error('boom', 'Error: boom\n    at x', 'ExceptionsHandler');

    expect(logs.lines[0]).toMatchObject({ level: 'error', msg: 'boom', stack: 'Error: boom\n    at x', context: 'ExceptionsHandler' });
  });

  it('serializes an Error message', () => {
    const { logs, root } = setup();

    new PinoNestLogger(root).error(new Error('db down'));

    expect(logs.lines[0]).toMatchObject({ msg: 'db down', err: { type: 'Error', message: 'db down' } });
  });
});
