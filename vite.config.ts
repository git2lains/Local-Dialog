import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import {
  isValidPeerId,
  isValidSignalType,
  sharedSignalingStore,
} from './shared/signalingCore.ts';
import type { SignalApiRequest } from './shared/types.ts';

function isPrivateOrLoopbackIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '').trim();
  if (!clean || clean === '127.0.0.1' || clean === '::1' || clean === 'localhost') {
    return true;
  }
  if (clean.startsWith('10.') || clean.startsWith('192.168.')) {
    return true;
  }
  if (clean.startsWith('172.')) {
    const second = Number.parseInt(clean.split('.')[1] ?? '', 10);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function getNetworkId(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  const firstForwarded = Array.isArray(forwarded)
    ? forwarded[0]
    : forwarded?.split(',')[0];
  const rawIp = firstForwarded?.trim() || req.socket.remoteAddress || '';
  if (!rawIp || isPrivateOrLoopbackIp(rawIp)) {
    return 'local-lan';
  }
  return crypto
    .createHash('sha256')
    .update(`local-dialog-lan:${rawIp}`)
    .digest('hex')
    .slice(0, 16);
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function localSignalingPlugin(): Plugin {
  return {
    name: 'local-dialog-dev-signaling',
    configureServer(server) {
      server.middlewares.use('/api/signal', (req, res, next) => {
        if (!req.url || (req.url !== '/' && !req.url.startsWith('/?'))) {
          next();
          return;
        }

        const networkId = getNetworkId(req);

        if (req.method === 'GET') {
          sendJson(res, 200, {
            ok: true,
            service: 'local-dialog-vite-dev',
            storage: 'memory',
            networkId,
            serverTime: Date.now(),
          });
          return;
        }

        if (req.method !== 'POST') {
          sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
          return;
        }

        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          let body: SignalApiRequest;
          try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as SignalApiRequest;
          } catch {
            sendJson(res, 400, { ok: false, error: '无效的 JSON 请求体' });
            return;
          }

          if (!body || typeof body !== 'object' || !('action' in body)) {
            sendJson(res, 400, { ok: false, error: '缺少 action 参数' });
            return;
          }

          if (body.action === 'leave') {
            if (!isValidPeerId(body.peerId)) {
              sendJson(res, 400, { ok: false, error: '无效的设备 ID' });
              return;
            }
            sharedSignalingStore.leave(body.peerId);
            sendJson(res, 200, { ok: true });
            return;
          }

          if (body.action === 'heartbeat') {
            if (!isValidPeerId(body.peerId)) {
              sendJson(res, 400, { ok: false, error: '无效的设备 ID' });
              return;
            }
            const result = sharedSignalingStore.heartbeat({
              peerId: body.peerId,
              name: body.name,
              deviceType: body.deviceType,
              networkId,
              roomId: body.roomId,
              ackIds: body.ackIds,
            });
            sendJson(res, 200, result);
            return;
          }

          if (body.action === 'send') {
            if (
              !isValidPeerId(body.from) ||
              typeof body.to !== 'string' ||
              !isValidSignalType(body.type)
            ) {
              sendJson(res, 400, { ok: false, error: '信令参数不合法' });
              return;
            }
            const result = sharedSignalingStore.sendSignal(body);
            sendJson(res, result.ok ? 200 : 404, result);
            return;
          }

          sendJson(res, 400, { ok: false, error: '未知操作类型' });
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localSignalingPlugin()],
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
