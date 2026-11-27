import type {
  DeviceType,
  HeartbeatResponse,
  PeerInfo,
  SendSignalRequest,
  SendSignalResponse,
  SignalEnvelope,
  SignalType,
} from './types.ts';

export const PEER_TTL_MS = 25_000;
export const SIGNAL_TTL_MS = 60_000;
export const MAX_SIGNAL_PAYLOAD_BYTES = 64 * 1024;
const MAX_INBOX_PER_PEER = 80;

interface StoredPeer extends PeerInfo {
  networkId: string;
}

interface StoredSignal extends SignalEnvelope {
  expiresAt: number;
}

export interface HeartbeatInput {
  peerId: string;
  name: string;
  deviceType: DeviceType;
  networkId: string;
  roomId?: string | null;
  ackIds?: string[];
  now?: number;
}

const VALID_DEVICE_TYPES = new Set<DeviceType>(['desktop', 'mobile', 'tablet']);
const VALID_SIGNAL_TYPES = new Set<SignalType>([
  'offer',
  'answer',
  'candidate',
  'pair-request',
  'pair-reject',
]);

export function normalizeDeviceType(value: unknown): DeviceType {
  if (typeof value === 'string' && VALID_DEVICE_TYPES.has(value as DeviceType)) {
    return value as DeviceType;
  }
  return 'desktop';
}

export function normalizeRoomId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!cleaned || cleaned.length > 32) return null;
  return cleaned;
}

export function sanitizePeerName(value: unknown): string {
  if (typeof value !== 'string') return '未知设备';
  const trimmed = value.trim().slice(0, 48);
  return trimmed || '未知设备';
}

export function isValidPeerId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 4 &&
    value.length <= 64 &&
    /^[a-zA-Z0-9_-]+$/.test(value)
  );
}

export function isValidSignalType(value: unknown): value is SignalType {
  return typeof value === 'string' && VALID_SIGNAL_TYPES.has(value as SignalType);
}

export function createRandomId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export class SignalingStore {
  private peers = new Map<string, StoredPeer>();
  private inboxes = new Map<string, StoredSignal[]>();
  private ackedIds = new Map<string, number>();

  prune(now = Date.now()): void {
    for (const [id, peer] of this.peers.entries()) {
      if (now - peer.lastSeen > PEER_TTL_MS) {
        this.peers.delete(id);
      }
    }

    for (const [targetId, list] of this.inboxes.entries()) {
      const alive = list.filter((item) => item.expiresAt > now);
      if (alive.length === 0) {
        this.inboxes.delete(targetId);
      } else if (alive.length !== list.length) {
        this.inboxes.set(targetId, alive);
      }
    }

    for (const [ackId, expiresAt] of this.ackedIds.entries()) {
      if (expiresAt <= now) {
        this.ackedIds.delete(ackId);
      }
    }
  }

  heartbeat(input: HeartbeatInput): HeartbeatResponse {
    const now = input.now ?? Date.now();
    this.prune(now);

    const peerId = input.peerId.trim();
    const roomId = normalizeRoomId(input.roomId);
    const name = sanitizePeerName(input.name);
    const deviceType = normalizeDeviceType(input.deviceType);

    const existing = this.peers.get(peerId);
    this.peers.set(peerId, {
      id: peerId,
      name,
      deviceType,
      networkId: input.networkId,
      roomId,
      lastSeen: now,
      sameLan: existing?.sameLan ?? true,
    });

    if (Array.isArray(input.ackIds) && input.ackIds.length > 0) {
      const ackSet = new Set(input.ackIds.filter((id) => typeof id === 'string'));
      for (const id of ackSet) {
        this.ackedIds.set(id, now + SIGNAL_TTL_MS);
      }
      const currentInbox = this.inboxes.get(peerId);
      if (currentInbox) {
        const remaining = currentInbox.filter((msg) => !ackSet.has(msg.id));
        if (remaining.length === 0) {
          this.inboxes.delete(peerId);
        } else {
          this.inboxes.set(peerId, remaining);
        }
      }
    }

    const lanPeers: PeerInfo[] = [];
    const roomPeers: PeerInfo[] = [];

    for (const peer of this.peers.values()) {
      if (peer.id === peerId) continue;

      if (peer.networkId === input.networkId) {
        lanPeers.push({
          id: peer.id,
          name: peer.name,
          deviceType: peer.deviceType,
          roomId: peer.roomId,
          lastSeen: peer.lastSeen,
          sameLan: true,
        });
      }

      if (roomId && peer.roomId === roomId) {
        roomPeers.push({
          id: peer.id,
          name: peer.name,
          deviceType: peer.deviceType,
          roomId: peer.roomId,
          lastSeen: peer.lastSeen,
          sameLan: peer.networkId === input.networkId,
        });
      }
    }

    lanPeers.sort((a, b) => b.lastSeen - a.lastSeen);
    roomPeers.sort((a, b) => b.lastSeen - a.lastSeen);

    const signals = (this.inboxes.get(peerId) ?? []).map(
      ({ expiresAt: _expiresAt, ...envelope }) => envelope,
    );

    return {
      ok: true,
      serverTime: now,
      networkId: input.networkId,
      lanPeers,
      roomPeers,
      signals,
    };
  }

  resolveTargetPeerId(rawTarget: string, now = Date.now()): string | null {
    this.prune(now);
    const cleaned = rawTarget.trim();
    if (!cleaned) return null;

    if (this.peers.has(cleaned)) {
      return cleaned;
    }

    const lower = cleaned.toLowerCase();
    const prefixMatches: string[] = [];
    for (const peerId of this.peers.keys()) {
      if (peerId.toLowerCase().startsWith(lower)) {
        prefixMatches.push(peerId);
      }
    }
    if (prefixMatches.length === 1) {
      return prefixMatches[0];
    }

    // Also allow targeting a single waiting peer inside a room by room code
    const upper = cleaned.toUpperCase();
    const roomMatches: string[] = [];
    for (const peer of this.peers.values()) {
      if (peer.roomId === upper) {
        roomMatches.push(peer.id);
      }
    }
    if (roomMatches.length === 1) {
      return roomMatches[0];
    }

    // If caller sent full UUID for an offline/unregistered peer, still allow direct ID delivery
    if (cleaned.length >= 16) {
      return cleaned;
    }

    return null;
  }

  sendSignal(req: SendSignalRequest, now = Date.now()): SendSignalResponse | { ok: false; error: string } {
    this.prune(now);

    const payloadJson = JSON.stringify(req.payload ?? null);
    if (payloadJson.length > MAX_SIGNAL_PAYLOAD_BYTES) {
      return { ok: false, error: '信令负载过大' };
    }

    const resolvedTarget = this.resolveTargetPeerId(req.to, now);
    if (!resolvedTarget) {
      return { ok: false, error: '未找到目标设备或对端不在线' };
    }

    if (resolvedTarget === req.from) {
      return { ok: false, error: '不能连接本机自身 ID' };
    }

    const signalId = createRandomId();
    const envelope: StoredSignal = {
      id: signalId,
      from: req.from,
      fromName: sanitizePeerName(req.fromName),
      fromDeviceType: normalizeDeviceType(req.fromDeviceType),
      to: resolvedTarget,
      type: req.type,
      payload: req.payload,
      createdAt: now,
      expiresAt: now + SIGNAL_TTL_MS,
    };

    const existing = this.inboxes.get(resolvedTarget) ?? [];
    existing.push(envelope);
    if (existing.length > MAX_INBOX_PER_PEER) {
      existing.splice(0, existing.length - MAX_INBOX_PER_PEER);
    }
    this.inboxes.set(resolvedTarget, existing);

    return {
      ok: true,
      deliveredTo: resolvedTarget,
      signalId,
    };
  }

  leave(peerId: string): void {
    this.peers.delete(peerId);
    this.inboxes.delete(peerId);
  }

  isAcked(signalId: string): boolean {
    return this.ackedIds.has(signalId);
  }

  getAllActivePeers(now = Date.now()): StoredPeer[] {
    this.prune(now);
    return Array.from(this.peers.values());
  }
}

export const sharedSignalingStore = new SignalingStore();
