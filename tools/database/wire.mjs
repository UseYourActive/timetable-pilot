// A small PostgreSQL client for the database tool (ticket #78, docs/agents/database-tool.md), without
// dependencies. It speaks the frontend/backend protocol 3.0 over TCP and logs in with SCRAM-SHA-256.
//
// Why not psql: psql lets a session run any number of statements, so `SET transaction_read_only = off;
// SELECT lo_create(0)` or `… ALTER ROLE … SET …` could turn the read-only default off and then write.
// Here the reader's text goes to the server as ONE statement of the extended protocol (Parse), which
// the server refuses when it holds more than one command, and it runs inside a transaction that this
// client opens READ ONLY before and rolls back after. A single statement cannot switch that transaction
// to read-write after its own snapshot is taken, so nothing it does is written, and psql never parses
// the text, so meta-commands such as \connect or \! do not exist here.
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import { connect as tcpConnect } from 'node:net';

/** An error of the server or of the connection; `message` is what the agent sees. */
export class PgError extends Error {
  constructor(message, { code, refused = false } = {}) {
    super(message);
    this.code = code;
    this.refused = refused;
  }
}

// ---- messages the client sends

function message(type, ...parts) {
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(type ? 5 : 4);
  if (type) head.write(type, 0, 'latin1');
  head.writeInt32BE(body.length + 4, type ? 1 : 0);
  return Buffer.concat([head, body]);
}
const cstr = (s) => Buffer.from(`${s}\0`, 'utf8');
const int16 = (n) => { const b = Buffer.alloc(2); b.writeInt16BE(n); return b; };
const int32 = (n) => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };

export function startupMessage(params) {
  return message('', int32(196608), ...Object.entries(params).map(([k, v]) => cstr(`${k}\0${v}`)), Buffer.from([0]));
}
export const queryMessage = (sql) => message('Q', cstr(sql));
/** Parse, Bind, Describe and Execute of one unnamed statement, then Sync. */
export function extendedMessages(sql) {
  return Buffer.concat([
    message('P', cstr(''), cstr(sql), int16(0)),
    message('B', cstr(''), cstr(''), int16(0), int16(0), int16(0)),
    message('D', Buffer.from('P'), cstr('')),
    message('E', cstr(''), int32(0)),
    message('S'),
  ]);
}

// ---- SCRAM-SHA-256 (RFC 5802, RFC 7677)

const hmac = (key, text) => createHmac('sha256', key).update(text).digest();
const sha256 = (data) => createHash('sha256').update(data).digest();

/** The client side of SCRAM; `nonce` is fixed only in tests, and PostgreSQL ignores `user` here. */
export function scram(password, nonce = randomBytes(18).toString('base64'), user = '') {
  const clientFirstBare = `n=${user},r=${nonce}`;
  let expectedServerSignature;
  return {
    first: `n,,${clientFirstBare}`,
    final(serverFirst) {
      const attrs = Object.fromEntries(serverFirst.split(',').map((a) => [a[0], a.slice(2)]));
      if (!attrs.r?.startsWith(nonce)) throw new PgError('SCRAM: the server answered with a foreign nonce');
      const salted = pbkdf2Sync(password, Buffer.from(attrs.s, 'base64'), Number(attrs.i), 32, 'sha256');
      const clientKey = hmac(salted, 'Client Key');
      const withoutProof = `c=biws,r=${attrs.r}`;
      const authMessage = `${clientFirstBare},${serverFirst},${withoutProof}`;
      const signature = hmac(sha256(clientKey), authMessage);
      const proof = Buffer.from(clientKey.map((b, i) => b ^ signature[i]));
      expectedServerSignature = hmac(hmac(salted, 'Server Key'), authMessage).toString('base64');
      return `${withoutProof},p=${proof.toString('base64')}`;
    },
    verify(serverFinal) {
      if (serverFinal.split(',').find((a) => a.startsWith('v='))?.slice(2) !== expectedServerSignature) {
        throw new PgError('SCRAM: the server signature does not match');
      }
    },
  };
}

// ---- messages the server sends

/** Splits a byte stream into messages and hands them out one by one. */
class Reader {
  constructor(socket) {
    this.buffer = Buffer.alloc(0);
    this.queue = [];
    this.waiting = null;
    this.failure = null;
    socket.on('data', (chunk) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      while (this.buffer.length >= 5) {
        const length = this.buffer.readInt32BE(1);
        if (this.buffer.length < length + 1) break;
        this.push({ type: String.fromCharCode(this.buffer[0]), body: this.buffer.subarray(5, length + 1) });
        this.buffer = this.buffer.subarray(length + 1);
      }
    });
    socket.on('error', (error) => this.fail(error));
    socket.on('close', () => this.fail(new PgError('the database closed the connection')));
  }
  push(m) {
    if (this.waiting) { const w = this.waiting; this.waiting = null; w.resolve(m); } else this.queue.push(m);
  }
  fail(error) {
    this.failure ??= error;
    if (this.waiting) { const w = this.waiting; this.waiting = null; w.reject(this.failure); }
  }
  next() {
    if (this.queue.length) return Promise.resolve(this.queue.shift());
    if (this.failure) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => { this.waiting = { resolve, reject }; });
  }
}

/** ErrorResponse fields as psql shows them: `ERROR:  message` and DETAIL/HINT lines. */
export function errorText(body) {
  const fields = {};
  for (let i = 0; i < body.length && body[i] !== 0;) {
    const end = body.indexOf(0, i + 1);
    fields[String.fromCharCode(body[i])] = body.subarray(i + 1, end).toString('utf8');
    i = end + 1;
  }
  const lines = [`${fields.V ?? fields.S ?? 'ERROR'}:  ${fields.M ?? 'unknown error'}`];
  if (fields.D) lines.push(`DETAIL:  ${fields.D}`);
  if (fields.H) lines.push(`HINT:  ${fields.H}`);
  return { text: lines.join('\n'), code: fields.C };
}

function columnsOf(body) {
  const names = [];
  let at = 2;
  for (let n = body.readInt16BE(0); n > 0; n -= 1) {
    const end = body.indexOf(0, at);
    names.push(body.subarray(at, end).toString('utf8'));
    at = end + 1 + 18;
  }
  return names;
}

function rowOf(body) {
  const values = [];
  let at = 2;
  for (let n = body.readInt16BE(0); n > 0; n -= 1) {
    const length = body.readInt32BE(at);
    at += 4;
    if (length < 0) values.push(null);
    else { values.push(body.subarray(at, at + length).toString('utf8')); at += length; }
  }
  return values;
}

/** Rows as psql --csv writes them: a header, then one line per row; NULL is empty. */
export function toCsv({ columns, rows, copy }) {
  if (copy !== undefined) return copy;
  if (!columns) return '';
  const cell = (v) => (v === null ? '' : /[",\n\r]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
  return [columns, ...rows].map((r) => r.map(cell).join(',')).join('\n') + '\n';
}

// ---- one read-only statement

/**
 * Runs `sql` as one statement in a READ ONLY transaction that is rolled back afterwards, and returns
 * `{ columns, rows }` (or `{ copy }` for COPY … TO STDOUT). `options` are sent at the login, so they
 * win over settings the role may have.
 */
export async function readOnly(sql, { host = '127.0.0.1', port, user, password, database, options = '', timeout = 60_000, connect = tcpConnect } = {}) {
  const socket = connect({ host, port });
  const reader = new Reader(socket);
  const timer = setTimeout(() => socket.destroy(new PgError(`the database did not answer within ${timeout / 1000} s`)), timeout);
  const send = (buffer) => socket.write(buffer);
  const until = async (onMessage) => {
    for (;;) {
      const m = await reader.next();
      if (m.type === 'Z') return;
      onMessage(m);
    }
  };
  try {
    await new Promise((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('error', reject);
    });
    send(startupMessage({ user, database, options, application_name: 'database-tool', client_encoding: 'UTF8' }));
    let auth;
    await until((m) => {
      if (m.type === 'E') throw new PgError(errorText(m.body).text, { code: errorText(m.body).code });
      if (m.type !== 'R') return;
      const kind = m.body.readInt32BE(0);
      if (kind === 0) return;
      if (kind === 3) { send(message('p', cstr(password))); return; }
      if (kind === 10) {
        auth = scram(password);
        send(message('p', cstr('SCRAM-SHA-256'), int32(Buffer.byteLength(auth.first)), Buffer.from(auth.first)));
      } else if (kind === 11) send(message('p', Buffer.from(auth.final(m.body.subarray(4).toString('utf8')))));
      else if (kind === 12) auth.verify(m.body.subarray(4).toString('utf8'));
      else throw new PgError(`the database asks for a login method this tool does not speak (${kind})`);
    });

    let failed;
    const expectOk = (m) => { if (m.type === 'E') failed ??= errorText(m.body); };
    send(queryMessage('BEGIN TRANSACTION READ ONLY'));
    await until(expectOk);
    if (failed) throw new PgError(failed.text, { code: failed.code });

    const result = { columns: null, rows: [] };
    let copy;
    send(extendedMessages(sql));
    await until((m) => {
      if (m.type === 'E') failed ??= errorText(m.body);
      else if (m.type === 'T') result.columns = columnsOf(m.body);
      else if (m.type === 'D') result.rows.push(rowOf(m.body));
      else if (m.type === 'H') copy = '';
      else if (m.type === 'd') copy += m.body.toString('utf8');
      else if (m.type === 'G') send(message('f', cstr('COPY FROM is refused: the database tool only reads')));
    });
    send(queryMessage('ROLLBACK'));
    await until(() => {});
    send(message('X'));
    if (failed) throw new PgError(failed.text, { code: failed.code, refused: true });
    return copy === undefined ? result : { copy };
  } catch (error) {
    if (error instanceof PgError) throw error;
    throw new PgError(`could not reach the database (${error.code ?? error.message})`, { code: error.code });
  } finally {
    clearTimeout(timer);
    socket.end();
  }
}
