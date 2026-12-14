// Минимальный WebSocket-сервер (RFC 6455) на встроенных модулях Node, без npm-зависимостей.
// Поддерживает: рукопожатие, текстовые кадры (в т.ч. фрагментированные), ping/pong, close.
// Расширения (permessage-deflate) не согласуются — браузеры тогда шлют кадры без сжатия.
import { createHash } from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const OP_CONT = 0x0, OP_TEXT = 0x1, OP_BIN = 0x2, OP_CLOSE = 0x8, OP_PING = 0x9, OP_PONG = 0xa;

/** Сокет одного клиента поверх net.Socket после рукопожатия. */
export class WsConn {
  constructor(socket, { maxPayload = 256 * 1024, maxBuffered = 4 * 1024 * 1024 } = {}) {
    this.socket = socket;
    this.maxPayload = maxPayload;
    this.maxBuffered = maxBuffered;
    this.buf = Buffer.alloc(0);
    this.frag = null;          // собираемое фрагментированное сообщение: Buffer[]
    this.fragLen = 0;
    this.open = true;
    this.lastSeen = Date.now();
    this.onmessage = null;     // (text) => void
    this.onclose = null;       // (code, reason) => void
    socket.setNoDelay(true);
    socket.on('data', (d) => this._data(d));
    socket.on('close', () => this._closed(1006, 'socket closed'));
    socket.on('error', () => this._closed(1006, 'socket error'));
    socket.on('end', () => this._closed(1006, 'socket end'));
  }

  _data(d) {
    if (!this.open) return;
    this.lastSeen = Date.now();
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    try {
      while (this._frame()) { /* разбираем все целые кадры */ }
    } catch (err) {
      this.close(err.code || 1002, err.message || 'protocol error');
    }
  }

  // Разобрать один кадр из буфера. false — нужно больше данных.
  _frame() {
    const b = this.buf;
    if (b.length < 2) return false;
    const fin = (b[0] & 0x80) !== 0;
    if (b[0] & 0x70) throw Object.assign(new Error('RSV bits set'), { code: 1002 });
    const op = b[0] & 0x0f;
    const masked = (b[1] & 0x80) !== 0;
    let len = b[1] & 0x7f;
    let off = 2;
    if (len === 126) { if (b.length < 4) return false; len = b.readUInt16BE(2); off = 4; }
    else if (len === 127) {
      if (b.length < 10) return false;
      const hi = b.readUInt32BE(2), lo = b.readUInt32BE(6);
      if (hi !== 0) throw Object.assign(new Error('frame too large'), { code: 1009 });
      len = lo; off = 10;
    }
    if (!masked) throw Object.assign(new Error('client frames must be masked'), { code: 1002 });
    if (len > this.maxPayload) throw Object.assign(new Error('frame too large'), { code: 1009 });
    if (b.length < off + 4 + len) return false;
    const mask = b.subarray(off, off + 4);
    off += 4;
    const payload = Buffer.allocUnsafe(len);
    for (let i = 0; i < len; i++) payload[i] = b[off + i] ^ mask[i & 3];
    this.buf = b.subarray(off + len);
    if (op >= 0x8) { // управляющие кадры
      if (!fin || len > 125) throw Object.assign(new Error('bad control frame'), { code: 1002 });
      if (op === OP_CLOSE) {
        const code = len >= 2 ? payload.readUInt16BE(0) : 1005;
        this.close(code === 1005 ? 1000 : code, '');
        return false;
      }
      if (op === OP_PING) this._send(OP_PONG, payload);
      return true; // pong — только отметка lastSeen
    }
    if (op === OP_BIN) throw Object.assign(new Error('binary frames are not supported'), { code: 1003 });
    if (op === OP_TEXT) {
      if (this.frag) throw Object.assign(new Error('unexpected new message'), { code: 1002 });
      if (fin) { this._emit(payload); return true; }
      this.frag = [payload]; this.fragLen = len;
      return true;
    }
    if (op === OP_CONT) {
      if (!this.frag) throw Object.assign(new Error('unexpected continuation'), { code: 1002 });
      this.fragLen += len;
      if (this.fragLen > this.maxPayload) throw Object.assign(new Error('message too large'), { code: 1009 });
      this.frag.push(payload);
      if (fin) { const all = Buffer.concat(this.frag); this.frag = null; this.fragLen = 0; this._emit(all); }
      return true;
    }
    throw Object.assign(new Error('unknown opcode'), { code: 1002 });
  }

  _emit(payload) {
    if (!this.onmessage) return;
    try { this.onmessage(payload.toString('utf8')); } catch (err) { console.error('[ws] handler error', err); }
  }

  _send(op, payload) {
    if (!this.open || this.socket.destroyed) return false;
    const len = payload.length;
    let head;
    if (len < 126) { head = Buffer.allocUnsafe(2); head[1] = len; }
    else if (len < 65536) { head = Buffer.allocUnsafe(4); head[1] = 126; head.writeUInt16BE(len, 2); }
    else { head = Buffer.allocUnsafe(10); head[1] = 127; head.writeUInt32BE(0, 2); head.writeUInt32BE(len, 6); }
    head[0] = 0x80 | op;
    this.socket.write(head);
    if (len) this.socket.write(payload);
    // медленный клиент не должен копить память на сервере
    if (this.socket.writableLength > this.maxBuffered) { this.terminate(); return false; }
    return true;
  }

  /** Отправить текст (строку). */
  send(text) { return this._send(OP_TEXT, Buffer.from(text, 'utf8')); }
  ping() { return this._send(OP_PING, Buffer.alloc(0)); }

  close(code = 1000, reason = '') {
    if (!this.open) return;
    const r = Buffer.from(String(reason).slice(0, 100), 'utf8');
    const p = Buffer.allocUnsafe(2 + r.length);
    p.writeUInt16BE(code, 0); r.copy(p, 2);
    this._send(OP_CLOSE, p);
    this.socket.end();
    setTimeout(() => this.socket.destroy(), 1000).unref?.();
    this._closed(code, reason);
  }

  terminate() {
    this.socket.destroy();
    this._closed(1006, 'terminated');
  }

  _closed(code, reason) {
    if (!this.open) return;
    this.open = false;
    try { this.onclose?.(code, reason); } catch (err) { console.error('[ws] close handler error', err); }
  }
}

/**
 * Обработать HTTP upgrade. Возвращает WsConn или null (ответ об ошибке уже отправлен).
 * Вызывать из server.on('upgrade', (req, socket, head) => ...).
 */
export function acceptUpgrade(req, socket, head, opts) {
  const key = req.headers['sec-websocket-key'];
  const upgrade = String(req.headers.upgrade || '').toLowerCase();
  if (req.method !== 'GET' || upgrade !== 'websocket' || !key || req.headers['sec-websocket-version'] !== '13') {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return null;
  }
  const accept = createHash('sha1').update(key + GUID).digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`);
  const conn = new WsConn(socket, opts);
  if (head && head.length) conn._data(head);
  return conn;
}
