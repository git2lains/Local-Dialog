import {
  MAX_SIGNAL_PAYLOAD_BYTES,
  PEER_TTL_MS,
  SIGNAL_TTL_MS,
  SignalingStore,
  createRandomId,
  isValidPeerId,
  isValidSignalType,
  normalizeDeviceType,
  normalizeRoomId,
  sanitizePeerName,
} from '../../shared/signalingCore.ts';
import type {
  HeartbeatResponse,
  PeerInfo,
  SignalApiRequest,
  SignalEnvelope,
} from '../../shared/types.ts';

interface Env {
  DB?: D1Database;
}

const memoryStore = new SignalingStore();
let schemaInitialized = false;

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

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
  if (clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) {
    return true;
  }
  return false;
}

async function deriveNetworkId(request: Request): Promise<string> {
  const rawIp =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    '';

  if (!rawIp || isPrivateOrLoopbackIp(rawIp)) {
    return 'local-lan';
  }

  const encoded = new TextEncoder().encode(`local-dialog-lan:${rawIp}`);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest).slice(0, 8), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}

async function ensureD1Schema(db: D1Database): Promise<void> {
  if (schemaInitialized) return;
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS peers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        device_type TEXT NOT NULL,
        network_id TEXT NOT NULL,
        room_id TEXT,
        last_seen INTEGER NOT NULL
      )`,
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_peers_network ON peers(network_id, last_seen)',
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_peers_room ON peers(room_id, last_seen)',
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS signals (
        id TEXT PRIMARY KEY,
        from_id TEXT NOT NULL,
        from_name TEXT NOT NULL,
        from_device_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        signal_type TEXT NOT NULL,
        payload TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      )`,
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_signals_target ON signals(target_id, created_at)',
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_signals_expires ON signals(expires_at)',
    ),
  ]);
  schemaInitialized = true;
}

interface D1PeerRow {
  id: string;
  name: string;
  device_type: string;
  network_id: string;
  room_id: string | null;
  last_seen: number;
}

interface D1SignalRow {
  id: string;
  from_id: string;
  from_name: string;
  from_device_type: string;
  target_id: string;
  signal_type: string;
  payload: string;
  created_at: number;
}

async function handleWithD1(
  db: D1Database,
  body: SignalApiRequest,
  networkId: string,
): Promise<Response> {
  await ensureD1Schema(db);
  const now = Date.now();
  const peerCutoff = now - PEER_TTL_MS;

  if (body.action === 'leave') {
    if (!isValidPeerId(body.peerId)) {
      return jsonResponse({ ok: false, error: '无效的设备 ID' }, 400);
    }
    await db.batch([
      db.prepare('DELETE FROM peers WHERE id = ?').bind(body.peerId),
      db.prepare('DELETE FROM signals WHERE target_id = ?').bind(body.peerId),
    ]);
    return jsonResponse({ ok: true });
  }

  if (body.action === 'heartbeat') {
    if (!isValidPeerId(body.peerId)) {
      return jsonResponse({ ok: false, error: '无效的设备 ID' }, 400);
    }

    const peerId = body.peerId.trim();
    const name = sanitizePeerName(body.name);
    const deviceType = normalizeDeviceType(body.deviceType);
    const roomId = normalizeRoomId(body.roomId);

    await db
      .prepare(
        `INSERT INTO peers (id, name, device_type, network_id, room_id, last_seen)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           device_type = excluded.device_type,
           network_id = excluded.network_id,
           room_id = excluded.room_id,
           last_seen = excluded.last_seen`,
      )
      .bind(peerId, name, deviceType, networkId, roomId, now)
      .run();

    if (Array.isArray(body.ackIds) && body.ackIds.length > 0) {
      const validAckIds = body.ackIds
        .filter((id) => typeof id === 'string' && id.length > 0 && id.length <= 80)
        .slice(0, 50);
      if (validAckIds.length > 0) {
        const placeholders = validAckIds.map(() => '?').join(',');
        await db
          .prepare(
            `DELETE FROM signals WHERE target_id = ? AND id IN (${placeholders})`,
          )
          .bind(peerId, ...validAckIds)
          .run();
      }
    }

    await db.batch([
      db.prepare('DELETE FROM peers WHERE last_seen < ?').bind(peerCutoff),
      db.prepare('DELETE FROM signals WHERE expires_at <= ?').bind(now),
    ]);

    const lanRes = await db
      .prepare(
        'SELECT id, name, device_type, network_id, room_id, last_seen FROM peers WHERE network_id = ? AND id != ? AND last_seen >= ? ORDER BY last_seen DESC LIMIT 50',
      )
      .bind(networkId, peerId, peerCutoff)
      .all<D1PeerRow>();

    let roomRows: D1PeerRow[] = [];
    if (roomId) {
      const roomRes = await db
        .prepare(
          'SELECT id, name, device_type, network_id, room_id, last_seen FROM peers WHERE room_id = ? AND id != ? AND last_seen >= ? ORDER BY last_seen DESC LIMIT 20',
        )
        .bind(roomId, peerId, peerCutoff)
        .all<D1PeerRow>();
      roomRows = roomRes.results ?? [];
    }

    const sigRes = await db
      .prepare(
        'SELECT id, from_id, from_name, from_device_type, target_id, signal_type, payload, created_at FROM signals WHERE target_id = ? AND expires_at > ? ORDER BY created_at ASC LIMIT 80',
      )
      .bind(peerId, now)
      .all<D1SignalRow>();

    const mapPeer = (row: D1PeerRow, sameLan: boolean): PeerInfo => ({
      id: row.id,
      name: row.name,
      deviceType: normalizeDeviceType(row.device_type),
      roomId: row.room_id,
      lastSeen: row.last_seen,
      sameLan,
    });

    const signals: SignalEnvelope[] = (sigRes.results ?? []).map((row) => {
      let parsedPayload: unknown = null;
      try {
        parsedPayload = JSON.parse(row.payload);
      } catch {
        parsedPayload = null;
      }
      return {
        id: row.id,
        from: row.from_id,
        fromName: row.from_name,
        fromDeviceType: normalizeDeviceType(row.from_device_type),
        to: row.target_id,
        type: row.signal_type as SignalEnvelope['type'],
        payload: parsedPayload,
        createdAt: row.created_at,
      };
    });

    const response: HeartbeatResponse = {
      ok: true,
      serverTime: now,
      networkId,
      lanPeers: (lanRes.results ?? []).map((r) => mapPeer(r, true)),
      roomPeers: roomRows.map((r) => mapPeer(r, r.network_id === networkId)),
      signals,
    };

    return jsonResponse(response);
  }

  if (body.action === 'send') {
    if (
      !isValidPeerId(body.from) ||
      typeof body.to !== 'string' ||
      !isValidSignalType(body.type)
    ) {
      return jsonResponse({ ok: false, error: '信令参数不合法' }, 400);
    }

    const payloadText = JSON.stringify(body.payload ?? null);
    if (payloadText.length > MAX_SIGNAL_PAYLOAD_BYTES) {
      return jsonResponse({ ok: false, error: '信令负载过大' }, 400);
    }

    const targetInput = body.to.trim();
    let resolvedTarget: string | null = null;

    const exact = await db
      .prepare('SELECT id FROM peers WHERE id = ? AND last_seen >= ? LIMIT 1')
      .bind(targetInput, peerCutoff)
      .first<{ id: string }>();

    if (exact) {
      resolvedTarget = exact.id;
    } else {
      const prefixRes = await db
        .prepare('SELECT id FROM peers WHERE id LIKE ? AND last_seen >= ? LIMIT 2')
        .bind(`${targetInput.toLowerCase()}%`, peerCutoff)
        .all<{ id: string }>();
      if ((prefixRes.results?.length ?? 0) === 1) {
        resolvedTarget = prefixRes.results![0].id;
      } else {
        const roomRes = await db
          .prepare('SELECT id FROM peers WHERE room_id = ? AND last_seen >= ? LIMIT 2')
          .bind(targetInput.toUpperCase(), peerCutoff)
          .all<{ id: string }>();
        if ((roomRes.results?.length ?? 0) === 1) {
          resolvedTarget = roomRes.results![0].id;
        } else if (targetInput.length >= 16) {
          resolvedTarget = targetInput;
        }
      }
    }

    if (!resolvedTarget) {
      return jsonResponse({ ok: false, error: '未找到目标设备或对端不在线' }, 404);
    }
    if (resolvedTarget === body.from) {
      return jsonResponse({ ok: false, error: '不能连接本机自身 ID' }, 400);
    }

    const signalId = createRandomId();
    await db
      .prepare(
        `INSERT INTO signals (id, from_id, from_name, from_device_type, target_id, signal_type, payload, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        signalId,
        body.from,
        sanitizePeerName(body.fromName),
        normalizeDeviceType(body.fromDeviceType),
        resolvedTarget,
        body.type,
        payloadText,
        now,
        now + SIGNAL_TTL_MS,
      )
      .run();

    return jsonResponse({
      ok: true,
      deliveredTo: resolvedTarget,
      signalId,
    });
  }

  return jsonResponse({ ok: false, error: '未知操作类型' }, 400);
}

// Edge Cache fallback helper for zero-config Pages deployments without D1
async function getCache(): Promise<Cache | null> {
  try {
    const cacheStorage = caches as unknown as { default?: Cache };
    return cacheStorage.default ?? null;
  } catch {
    return null;
  }
}

async function readCacheJson<T>(cache: Cache | null, key: string): Promise<T | null> {
  if (!cache) return null;
  try {
    const match = await cache.match(new Request(key));
    if (!match) return null;
    return (await match.json()) as T;
  } catch {
    return null;
  }
}

async function writeCacheJson(
  cache: Cache | null,
  key: string,
  data: unknown,
  maxAgeSeconds = 30,
): Promise<void> {
  if (!cache) return;
  try {
    await cache.put(
      new Request(key),
      new Response(JSON.stringify(data), {
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': `public, max-age=${maxAgeSeconds}`,
        },
      }),
    );
  } catch {
    // Ignore cache write failures in restricted environments
  }
}

async function handleWithMemoryAndCache(
  body: SignalApiRequest,
  networkId: string,
): Promise<Response> {
  const cache = await getCache();
  const now = Date.now();

  if (body.action === 'leave') {
    if (!isValidPeerId(body.peerId)) {
      return jsonResponse({ ok: false, error: '无效的设备 ID' }, 400);
    }
    memoryStore.leave(body.peerId);
    return jsonResponse({ ok: true });
  }

  if (body.action === 'heartbeat') {
    if (!isValidPeerId(body.peerId)) {
      return jsonResponse({ ok: false, error: '无效的设备 ID' }, 400);
    }

    const roomId = normalizeRoomId(body.roomId);
    const localResult = memoryStore.heartbeat({
      peerId: body.peerId,
      name: body.name,
      deviceType: body.deviceType,
      networkId,
      roomId,
      ackIds: body.ackIds,
      now,
    });

    // Mirror and merge peer lists & inbox via caches.default for multi-isolate resilience
    if (cache) {
      const netKey = `https://local-dialog.internal/net/${encodeURIComponent(networkId)}`;
      const cachedNetPeers = (await readCacheJson<PeerInfo[]>(cache, netKey)) ?? [];
      const selfPeer: PeerInfo = {
        id: body.peerId,
        name: sanitizePeerName(body.name),
        deviceType: normalizeDeviceType(body.deviceType),
        roomId,
        lastSeen: now,
        sameLan: true,
      };

      const mergedLanMap = new Map<string, PeerInfo>();
      for (const p of [...cachedNetPeers, ...localResult.lanPeers, selfPeer]) {
        if (now - p.lastSeen <= PEER_TTL_MS) {
          const prev = mergedLanMap.get(p.id);
          if (!prev || p.lastSeen > prev.lastSeen) {
            mergedLanMap.set(p.id, p);
          }
        }
      }
      const nextNetList = Array.from(mergedLanMap.values());
      await writeCacheJson(cache, netKey, nextNetList, 25);
      localResult.lanPeers = nextNetList.filter((p) => p.id !== body.peerId);

      if (roomId) {
        const roomKey = `https://local-dialog.internal/room/${encodeURIComponent(roomId)}`;
        const cachedRoomPeers = (await readCacheJson<PeerInfo[]>(cache, roomKey)) ?? [];
        const mergedRoomMap = new Map<string, PeerInfo>();
        for (const p of [...cachedRoomPeers, ...localResult.roomPeers, selfPeer]) {
          if (now - p.lastSeen <= PEER_TTL_MS) {
            const prev = mergedRoomMap.get(p.id);
            if (!prev || p.lastSeen > prev.lastSeen) {
              mergedRoomMap.set(p.id, p);
            }
          }
        }
        const nextRoomList = Array.from(mergedRoomMap.values());
        await writeCacheJson(cache, roomKey, nextRoomList, 25);
        localResult.roomPeers = nextRoomList.filter((p) => p.id !== body.peerId);
      }

      const inboxKey = `https://local-dialog.internal/inbox/${encodeURIComponent(body.peerId)}`;
      const cachedSignals = (await readCacheJson<SignalEnvelope[]>(cache, inboxKey)) ?? [];
      const ackSet = new Set(body.ackIds ?? []);
      const combinedSignals = new Map<string, SignalEnvelope>();
      for (const s of [...cachedSignals, ...localResult.signals]) {
        if (
          now - s.createdAt <= SIGNAL_TTL_MS &&
          !ackSet.has(s.id) &&
          !memoryStore.isAcked(s.id)
        ) {
          combinedSignals.set(s.id, s);
        }
      }
      const nextSignals = Array.from(combinedSignals.values()).sort(
        (a, b) => a.createdAt - b.createdAt,
      );
      await writeCacheJson(cache, inboxKey, nextSignals, 60);
      localResult.signals = nextSignals;
    }

    return jsonResponse(localResult);
  }

  if (body.action === 'send') {
    if (
      !isValidPeerId(body.from) ||
      typeof body.to !== 'string' ||
      !isValidSignalType(body.type)
    ) {
      return jsonResponse({ ok: false, error: '信令参数不合法' }, 400);
    }

    const res = memoryStore.sendSignal(body, now);
    if (!res.ok) {
      return jsonResponse(res, 404);
    }

    if (cache) {
      const inboxKey = `https://local-dialog.internal/inbox/${encodeURIComponent(res.deliveredTo)}`;
      const existing = (await readCacheJson<SignalEnvelope[]>(cache, inboxKey)) ?? [];
      const envelope: SignalEnvelope = {
        id: res.signalId,
        from: body.from,
        fromName: sanitizePeerName(body.fromName),
        fromDeviceType: normalizeDeviceType(body.fromDeviceType),
        to: res.deliveredTo,
        type: body.type,
        payload: body.payload,
        createdAt: now,
      };
      const alive = existing.filter((s) => now - s.createdAt <= SIGNAL_TTL_MS);
      alive.push(envelope);
      await writeCacheJson(cache, inboxKey, alive.slice(-80), 60);
    }

    return jsonResponse(res);
  }

  return jsonResponse({ ok: false, error: '未知操作类型' }, 400);
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const networkId = await deriveNetworkId(context.request);
  return jsonResponse({
    ok: true,
    service: 'local-dialog-signaling',
    storage: context.env.DB ? 'd1' : 'memory+edge-cache',
    networkId,
    serverTime: Date.now(),
  });
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  let body: SignalApiRequest;
  try {
    body = (await context.request.json()) as SignalApiRequest;
  } catch {
    return jsonResponse({ ok: false, error: '无效的 JSON 请求体' }, 400);
  }

  if (!body || typeof body !== 'object' || !('action' in body)) {
    return jsonResponse({ ok: false, error: '缺少 action 参数' }, 400);
  }

  const networkId = await deriveNetworkId(context.request);
  if (context.env.DB) {
    return handleWithD1(context.env.DB, body, networkId);
  }
  return handleWithMemoryAndCache(body, networkId);
};
