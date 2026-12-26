import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { PgError, errorText, extendedMessages, readOnly, scram, toCsv } from './wire.mjs';

test('SCRAM-SHA-256 gives the proof and checks the signature of RFC 7677', () => {
  const auth = scram('pencil', 'rOprNGfwEbeRWgbNEkqO', 'user');
  assert.equal(auth.first, 'n,,n=user,r=rOprNGfwEbeRWgbNEkqO');
  const final = auth.final('r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096');
  assert.equal(final, 'c=biws,r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,p=dHzbZapWIk4jUhN+Ute9ytag9zjfMHgsqmmiz7AndVQ=');
  auth.verify('v=6rriTRBi23WpRR/wtup+mMhUZUn/dB5nLTJRsjl95G4=');
  assert.throws(() => auth.verify('v=AAAA'), /signature does not match/);
  assert.throws(() => scram('pencil', 'abc').final('r=xyz,s=AA==,i=1'), /foreign nonce/);
});

test('rows become CSV as psql writes them; COPY output stays as it is', () => {
  assert.equal(toCsv({ columns: ['a', 'b'], rows: [['1', null], ['x,y', 'say "hi"']] }), 'a,b\n1,\n"x,y","say ""hi"""\n');
  assert.equal(toCsv({ columns: null, rows: [] }), '');
  assert.equal(toCsv({ copy: 'a\n1\n' }), 'a\n1\n');
});

test('server errors read like psql: severity, message, detail and hint', () => {
  const body = Buffer.from('SERROR\0VERROR\0C25006\0Mcannot execute DELETE in a read-only transaction\0HUse SELECT.\0\0');
  assert.deepEqual(errorText(body), { text: 'ERROR:  cannot execute DELETE in a read-only transaction\nHINT:  Use SELECT.', code: '25006' });
});

test('the statement goes alone through Parse, so the server refuses a second one', () => {
  const sql = 'SET transaction_read_only = off; SELECT lo_create(0)';
  const bytes = extendedMessages(sql);
  assert.equal(String.fromCharCode(bytes[0]), 'P');
  assert.ok(bytes.includes(Buffer.from(`\0${sql}\0`)), 'the text is sent unchanged, as one query string of Parse');
  assert.equal(String.fromCharCode(bytes[bytes.length - 5]), 'S', 'ends with Sync');
});

/** A fake PostgreSQL that trusts the login, records what the client sends and answers from `answer`. */
async function fakePostgres(answer) {
  const seen = [];
  const msg = (type, body = Buffer.alloc(0)) => {
    const head = Buffer.alloc(5);
    head.write(type, 0, 'latin1');
    head.writeInt32BE(body.length + 4, 1);
    return Buffer.concat([head, body]);
  };
  const ready = (status) => msg('Z', Buffer.from(status));
  const server = createServer((socket) => {
    let buffer = Buffer.alloc(0);
    let started = false;
    let tx = 'I';
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        if (!started) {
          if (buffer.length < 4 || buffer.length < buffer.readInt32BE(0)) return;
          const length = buffer.readInt32BE(0);
          seen.push({ type: 'startup', text: buffer.subarray(8, length).toString('utf8') });
          buffer = buffer.subarray(length);
          started = true;
          socket.write(Buffer.concat([msg('R', Buffer.from([0, 0, 0, 0])), ready('I')]));
          continue;
        }
        if (buffer.length < 5 || buffer.length < buffer.readInt32BE(1) + 1) return;
        const type = String.fromCharCode(buffer[0]);
        const body = buffer.subarray(5, buffer.readInt32BE(1) + 1);
        buffer = buffer.subarray(buffer.readInt32BE(1) + 1);
        const text = body.toString('utf8').replace(/\0+$/, '');
        seen.push({ type, text });
        if (type === 'Q') {
          tx = /^BEGIN/.test(text) ? 'T' : 'I';
          socket.write(Buffer.concat([msg('C', Buffer.from(`${text.split(' ')[0]}\0`)), ready(tx)]));
        } else if (type === 'P') {
          socket.write(answer(text.slice(1).replace(/\0[\s\S]*$/, ''), msg));
        } else if (type === 'S') {
          socket.write(ready(tx));
        } else if (type === 'X') socket.end();
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { port: server.address().port, seen, close: () => server.close() };
}

const column = (name) => Buffer.concat([Buffer.from(`${name}\0`), Buffer.alloc(18)]);
const n16 = (n) => { const b = Buffer.alloc(2); b.writeInt16BE(n); return b; };
const n32 = (n) => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };

test('one session: login with the options, BEGIN READ ONLY, the statement, ROLLBACK, rows back', async () => {
  const pg = await fakePostgres((sql, msg) => Buffer.concat([
    msg('1'), msg('2'),
    msg('T', Buffer.concat([n16(2), column('name'), column('note')])),
    msg('D', Buffer.concat([n16(2), n32(11), Buffer.from('ai-sit.json'), n32(-1)])),
    msg('C', Buffer.from('SELECT 1\0')),
  ]));
  try {
    const result = await readOnly('SELECT name, note FROM dataset', { port: pg.port, user: 'r', password: 'p', database: 'd', options: '-c statement_timeout=30s' });
    assert.deepEqual(result, { columns: ['name', 'note'], rows: [['ai-sit.json', null]] });
    assert.match(pg.seen[0].text, /^user\0r\0database\0d\0options\0-c statement_timeout=30s\0/);
    assert.deepEqual(pg.seen.filter((m) => m.type === 'Q').map((m) => m.text), ['BEGIN TRANSACTION READ ONLY', 'ROLLBACK']);
    assert.match(pg.seen.slice(1).map((m) => m.type).join(''), /^QPBDESQ/, 'begin, the statement (parse, bind, describe, execute, sync), rollback');
  } finally {
    pg.close();
  }
});

test('a refused statement is still rolled back, and its error reaches the caller', async () => {
  const pg = await fakePostgres((sql, msg) => msg('E', Buffer.from('SERROR\0VERROR\0C42601\0Mcannot insert multiple commands into a prepared statement\0\0')));
  try {
    await assert.rejects(
      readOnly('SET transaction_read_only = off; SELECT lo_create(0)', { port: pg.port, user: 'r', password: 'p', database: 'd' }),
      (e) => e instanceof PgError && e.refused && e.code === '42601' && /multiple commands/.test(e.message),
    );
    assert.equal(pg.seen.filter((m) => m.type === 'Q').at(-1).text, 'ROLLBACK');
  } finally {
    pg.close();
  }
});

test('no database on the port is a PgError with the code of the socket', async () => {
  const pg = await fakePostgres(() => Buffer.alloc(0));
  const { port } = pg;
  pg.close();
  await new Promise((resolve) => setTimeout(resolve, 20));
  await assert.rejects(readOnly('SELECT 1', { port, user: 'r', password: 'p', database: 'd' }), (e) => e instanceof PgError && e.code === 'ECONNREFUSED');
});
