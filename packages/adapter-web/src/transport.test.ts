/**
 * The real transport. The pinning test opens one socket on the loopback interface of this
 * machine (127.0.0.1); nothing leaves the machine and no name is ever resolved, because
 * the hostname used is under `.invalid`, which no resolver answers, and the pinned
 * lookup is the only thing asked.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer as createHttpsServer } from 'node:https';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createUndiciTransport, pinnedLookup } from './transport';

function hasOpenssl(): boolean {
  try {
    execFileSync('openssl', ['version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** A self-signed certificate made on the spot, valid for one name, deleted afterwards. */
function makeCertificate(name: string): { cert: string; key: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'gopherhole-tls-'));
  const keyPath = join(dir, 'key.pem');
  const certPath = join(dir, 'cert.pem');
  execFileSync(
    'openssl',
    ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', keyPath, '-out', certPath,
      '-days', '1', '-subj', `/CN=${name}`, '-addext', `subjectAltName=DNS:${name}`],
    { stdio: 'ignore' },
  );
  const result = { cert: readFileSync(certPath, 'utf8'), key: readFileSync(keyPath, 'utf8') };
  return { ...result, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function ask(lookup: ReturnType<typeof pinnedLookup>, options: Parameters<ReturnType<typeof pinnedLookup>>[1]) {
  return new Promise<{ err: unknown; address: unknown; family: unknown }>((resolve) => {
    lookup('anything.example', options, (err, address, family) => resolve({ err, address, family }));
  });
}

describe('pinnedLookup', () => {
  const addresses = [
    { address: '208.80.154.224', family: 4 as const },
    { address: '2620:0:862:ed1a::1', family: 6 as const },
  ];

  it('answers with the checked addresses only, whatever name it is asked for', async () => {
    const lookup = pinnedLookup(addresses);
    expect(await ask(lookup, { all: true })).toEqual({ err: null, address: addresses, family: undefined });
    expect(await ask(lookup, {})).toEqual({ err: null, address: '208.80.154.224', family: 4 });
    expect(await ask(lookup, { family: 6 })).toEqual({ err: null, address: '2620:0:862:ed1a::1', family: 6 });
    expect(await ask(lookup, { family: 'IPv6', all: true })).toMatchObject({ address: [addresses[1]] });
  });

  it('fails rather than falling back to DNS when no checked address fits', async () => {
    const lookup = pinnedLookup([{ address: '208.80.154.224', family: 4 }]);
    const { err } = await ask(lookup, { family: 6 });
    expect(err).toMatchObject({ code: 'ENOTFOUND' });
  });
});

describe('createUndiciTransport', () => {
  it('connects to the pinned address, never to what the hostname would resolve to', async () => {
    const seen: { remote: string | undefined; hello: Buffer }[] = [];
    const sockets: Socket[] = [];
    const server = createServer((socket) => {
      sockets.push(socket);
      socket.once('data', (chunk: Buffer) => {
        seen.push({ remote: socket.remoteAddress, hello: chunk });
        socket.destroy(); // no TLS here: we only need to see where the connection went
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address() as AddressInfo;
    try {
      const transport = createUndiciTransport({ timeoutMs: 2000 });
      const controller = new AbortController();
      await expect(
        transport({
          url: `https://pinned-check.invalid:${port}/page`,
          addresses: [{ address: '127.0.0.1', family: 4 }],
          headers: { 'user-agent': 'Gopherhole-test' },
          signal: controller.signal,
        }),
      ).rejects.toBeDefined();
      expect(seen).toHaveLength(1);
      expect(seen[0]?.remote).toBe('127.0.0.1');
      // The TLS ClientHello names the URL's host (SNI), so the certificate is checked
      // against it even though the socket went to a pinned address.
      expect(seen[0]?.hello.includes(Buffer.from('pinned-check.invalid'))).toBe(true);
    } finally {
      for (const s of sockets) s.destroy();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  describe.skipIf(!hasOpenssl())('over TLS to a local server with a throwaway certificate', () => {
    it('sends one GET with only our headers, verifies the certificate by hostname, and streams the body', async () => {
      const { cert, key, cleanup } = makeCertificate('gopherhole-test.invalid');
      const seen: { method?: string; url?: string; headers: Record<string, unknown> }[] = [];
      const server = createHttpsServer({ cert, key }, (req, res) => {
        seen.push({ method: req.method, url: req.url, headers: { ...req.headers } });
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': 'a=b' });
        res.write('<title>');
        res.end('hello</title>');
      });
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
      const { port } = server.address() as AddressInfo;
      try {
        const transport = createUndiciTransport({ timeoutMs: 5000, ca: cert });
        const res = await transport({
          url: `https://gopherhole-test.invalid:${port}/wiki/A?x=1`,
          addresses: [{ address: '127.0.0.1', family: 4 }],
          headers: { 'user-agent': 'Gopherhole-test', accept: 'text/html', 'accept-encoding': 'identity' },
          signal: new AbortController().signal,
        });
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
        const chunks: Uint8Array[] = [];
        for await (const chunk of res.body) chunks.push(chunk);
        res.close();
        expect(Buffer.concat(chunks).toString('utf8')).toBe('<title>hello</title>');
        expect(seen).toHaveLength(1);
        expect(seen[0]?.method).toBe('GET');
        expect(seen[0]?.url).toBe('/wiki/A?x=1');
        expect(seen[0]?.headers.host).toBe(`gopherhole-test.invalid:${port}`);
        expect(Object.keys(seen[0]?.headers ?? {}).sort()).toEqual(['accept', 'accept-encoding', 'connection', 'host', 'user-agent']);

        // The same pinned address under a name the certificate does not cover is refused.
        await expect(
          transport({
            url: `https://other-name.invalid:${port}/`,
            addresses: [{ address: '127.0.0.1', family: 4 }],
            headers: {},
            signal: new AbortController().signal,
          }),
        ).rejects.toThrow();
        expect(seen).toHaveLength(1);
      } finally {
        server.closeAllConnections();
        await new Promise<void>((r) => server.close(() => r()));
        cleanup();
      }
    });

    it('stops when the signal aborts mid-body', async () => {
      const { cert, key, cleanup } = makeCertificate('gopherhole-test.invalid');
      const server = createHttpsServer({ cert, key }, (_req, res) => {
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.write('first chunk'); // and never end
      });
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
      const { port } = server.address() as AddressInfo;
      try {
        const transport = createUndiciTransport({ timeoutMs: 5000, ca: cert });
        const controller = new AbortController();
        const res = await transport({
          url: `https://gopherhole-test.invalid:${port}/`,
          addresses: [{ address: '127.0.0.1', family: 4 }],
          headers: {},
          signal: controller.signal,
        });
        const iterator = res.body[Symbol.asyncIterator]();
        const first = await iterator.next();
        expect(Buffer.from(first.value as Uint8Array).toString()).toBe('first chunk');
        controller.abort(new Error('deadline'));
        await expect(iterator.next()).rejects.toBeDefined();
        res.close();
      } finally {
        server.closeAllConnections();
        await new Promise<void>((r) => server.close(() => r()));
        cleanup();
      }
    });
  });

  it('refuses anything but HTTPS', async () => {
    const transport = createUndiciTransport({ timeoutMs: 1000 });
    await expect(
      transport({ url: 'http://example.invalid/', addresses: [{ address: '127.0.0.1', family: 4 }], headers: {}, signal: new AbortController().signal }),
    ).rejects.toThrow(/HTTPS only/);
  });
});
