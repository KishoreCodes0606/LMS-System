import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { lanCertificate, type Certificate } from '../services/certificate.js';
import { createLanServer } from '../services/lan.js';

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'smartlearn-certs-'));
let certificate: Certificate;
let server: net.Server;
let port = 0;

interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

function send(secure: boolean, options: https.RequestOptions, body?: string): Promise<Reply> {
  return new Promise((resolve, reject) => {
    // Certificate checks stay on: the test trusts exactly this one certificate.
    const request = (secure ? https : http).request({ host: '127.0.0.1', port, agent: false, ca: certificate.cert, ...options }, (res) => {
      let text = '';
      res.on('data', (part) => (text += part));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text }));
    });
    request.on('error', reject);
    request.end(body);
  });
}

describe('Wi-Fi mode', () => {
  before(async () => {
    certificate = await lanCertificate(folder, ['127.0.0.1', '192.168.1.20']);
    const app = express();
    app.use(express.text({ limit: '1mb' }));
    app.get('/hello', (_req, res) => void res.send('hello'));
    app.post('/size', (req, res) => void res.send(String(req.body.length)));
    server = createLanServer(app, certificate);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as net.AddressInfo).port;
  });

  after(() => {
    server.close();
    fs.rmSync(folder, { recursive: true, force: true });
  });

  it('makes a certificate for this server only', () => {
    const parsed = new X509Certificate(certificate.cert);
    assert.equal(parsed.ca, false, 'it must not be able to sign for other sites');
    assert.ok(parsed.checkIP('192.168.1.20'));
    assert.equal(parsed.checkIP('192.168.1.21'), undefined);
    const days = (new Date(parsed.validTo).getTime() - new Date(parsed.validFrom).getTime()) / 86_400_000;
    assert.ok(days <= 398, 'phones refuse longer ones');
  });

  it('keeps the certificate until an address is new or the file is damaged', async () => {
    assert.equal((await lanCertificate(folder, ['127.0.0.1'])).cert, certificate.cert);
    const other = fs.mkdtempSync(path.join(os.tmpdir(), 'smartlearn-certs-'));
    const first = await lanCertificate(other, ['10.0.0.5']);
    const moved = await lanCertificate(other, ['10.0.0.6']);
    assert.notEqual(moved.cert, first.cert);
    fs.writeFileSync(path.join(other, 'lan-cert.pem'), 'damaged');
    assert.ok(new X509Certificate((await lanCertificate(other, ['10.0.0.6'])).cert).checkIP('10.0.0.6'));
    fs.rmSync(other, { recursive: true, force: true });
  });

  it('serves the app over HTTPS, with large bodies intact', async () => {
    assert.equal((await send(true, { path: '/hello' })).body, 'hello');
    const big = 'x'.repeat(300_000);
    const reply = await send(true, { path: '/size', method: 'POST', headers: { 'content-type': 'text/plain', 'content-length': big.length } }, big);
    assert.equal(reply.body, '300000');
    const many = await Promise.all(Array.from({ length: 60 }, () => send(true, { path: '/hello' })));
    assert.ok(many.every((item) => item.body === 'hello'));
  });

  it('sends a plain address on to the secure one and never answers it with the app', async () => {
    const reply = await send(false, { path: '/pulse?a=1', headers: { host: '192.168.1.20:4443' } });
    assert.equal(reply.status, 307);
    assert.equal(reply.headers.location, 'https://192.168.1.20:4443/pulse?a=1');
    assert.equal(reply.body, '');
    assert.equal((await send(false, { path: '/', headers: { host: 'evil.test/@x' } })).status, 400);
  });

  it('survives a connection that sends nonsense or hangs up', async () => {
    for (const bytes of [Buffer.from([22, 3, 1, 0, 5, 1, 2]), Buffer.from('\0\0\0')]) {
      await new Promise<void>((resolve) => {
        const socket = net.connect(port, '127.0.0.1', () => socket.write(bytes, () => setTimeout(() => socket.destroy(), 50)));
        socket.on('error', () => undefined);
        socket.on('close', () => resolve());
      });
    }
    assert.equal((await send(true, { path: '/hello' })).status, 200);
  });
});
