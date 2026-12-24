import dgram from 'node:dgram';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import type { Express } from 'express';
import type { Certificate } from './certificate.js';

/** Every IPv4 address of this computer, including those of virtual networks. */
export function localAddresses(): string[] {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((item) => item?.family === 'IPv4')
    .map((item) => item!.address);
}

/**
 * The address on the network that leads to the internet, which is the one phones share.
 * Connecting a UDP socket only picks a route; nothing is sent.
 */
export function mainAddress(): Promise<string | null> {
  return new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    const done = (address: string | null) => {
      socket.close();
      resolve(address);
    };
    socket.once('error', () => done(null));
    socket.connect(53, '192.0.2.1', () => done(socket.address().address));
  });
}

/** The first byte of every TLS connection. */
const TLS_HANDSHAKE = 22;

/**
 * HTTPS and plain HTTP on one port. People type an address without "https://", so a plain
 * request is sent on to the secure address instead of failing.
 */
export function createLanServer(app: Express, certificate: Certificate): net.Server {
  const secure = https.createServer(certificate, app);
  secure.keepAliveTimeout = 75_000;
  secure.headersTimeout = 80_000;
  const plain = http.createServer((req, res) => {
    const host = req.headers.host;
    if (!host || !/^[\w.:[\]-]+$/.test(host)) {
      res.writeHead(400).end();
      return;
    }
    // 307 is not remembered by the browser, so nothing lingers if the port is used differently later.
    res.writeHead(307, { location: `https://${host}${req.url?.startsWith('/') ? req.url : '/'}`, 'cache-control': 'no-store' }).end();
  });
  const server = net.createServer((socket) => {
    socket.setTimeout(10_000, () => socket.destroy());
    socket.once('error', () => socket.destroy());
    socket.once('data', (first) => {
      socket.pause();
      socket.setTimeout(0);
      socket.unshift(first);
      (first[0] === TLS_HANDSHAKE ? secure : plain).emit('connection', socket);
      process.nextTick(() => socket.resume());
    });
  });
  server.on('close', () => {
    secure.closeAllConnections();
    plain.closeAllConnections();
  });
  return server;
}
