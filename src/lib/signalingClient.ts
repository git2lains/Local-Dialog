import type {
  DeviceType,
  HeartbeatResponse,
  PeerInfo,
  SendSignalResponse,
  SignalEnvelope,
  SignalType,
} from '../../shared/types.ts';
import { generateUUID } from './utils.ts';

export interface SignalingClientOptions {
  peerId: string;
  name: string;
  deviceType: DeviceType;
  roomId: string | null;
  onPeersUpdated: (lanPeers: PeerInfo[], roomPeers: PeerInfo[]) => void;
  onSignal: (signal: SignalEnvelope) => void;
  onServerStatus?: (online: boolean) => void;
}

interface BroadcastPacket {
  kind: 'presence' | 'signal' | 'leave';
  peerId: string;
  name: string;
  deviceType: DeviceType;
  roomId: string | null;
  timestamp: number;
  envelope?: SignalEnvelope;
}

const BC_CHANNEL_NAME = 'local-dialog-lan-v1';

export class SignalingClient {
  private opts: SignalingClientOptions;
  private timer: number | null = null;
  private stopped = false;
  private inflight = false;
  private fastMode = false;
  private pendingAckIds: string[] = [];
  private seenSignalIds = new Set<string>();
  private bc: BroadcastChannel | null = null;
  private bcPeers = new Map<string, PeerInfo>();
  private serverLanPeers: PeerInfo[] = [];
  private serverRoomPeers: PeerInfo[] = [];

  constructor(options: SignalingClientOptions) {
    this.opts = options;

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.bc = new BroadcastChannel(BC_CHANNEL_NAME);
        this.bc.onmessage = (event: MessageEvent<BroadcastPacket>) => {
          this.handleBroadcastPacket(event.data);
        };
      } catch {
        this.bc = null;
      }
    }
  }

  start(): void {
    this.stopped = false;
    void this.beat();
    this.scheduleNext();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }

    this.broadcastPacket({
      kind: 'leave',
      peerId: this.opts.peerId,
      name: this.opts.name,
      deviceType: this.opts.deviceType,
      roomId: this.opts.roomId,
      timestamp: Date.now(),
    });

    if (this.bc) {
      this.bc.close();
      this.bc = null;
    }

    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob(
        [JSON.stringify({ action: 'leave', peerId: this.opts.peerId })],
        { type: 'application/json' },
      );
      navigator.sendBeacon('/api/signal', blob);
    }
  }

  updateIdentity(name: string, roomId: string | null): void {
    this.opts.name = name;
    this.opts.roomId = roomId;
    this.emitMergedPeers();
    void this.beat();
  }

  setFastMode(fast: boolean): void {
    if (this.fastMode === fast) return;
    this.fastMode = fast;
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.scheduleNext();
    }
  }

  async sendSignal(to: string, type: SignalType, payload: unknown): Promise<void> {
    const envelope: SignalEnvelope = {
      id: generateUUID(),
      from: this.opts.peerId,
      fromName: this.opts.name,
      fromDeviceType: this.opts.deviceType,
      to,
      type,
      payload,
      createdAt: Date.now(),
    };

    // Instant local tab delivery via BroadcastChannel
    this.broadcastPacket({
      kind: 'signal',
      peerId: this.opts.peerId,
      name: this.opts.name,
      deviceType: this.opts.deviceType,
      roomId: this.opts.roomId,
      timestamp: Date.now(),
      envelope,
    });

    const targetKnownInBc = this.findBcPeer(to) !== null;

    try {
      const res = await fetch('/api/signal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send',
          from: this.opts.peerId,
          fromName: this.opts.name,
          fromDeviceType: this.opts.deviceType,
          to,
          type,
          payload,
        }),
      });

      const data = (await res.json()) as SendSignalResponse | { ok: false; error: string };
      if (!res.ok || !data.ok) {
        if (!targetKnownInBc) {
          throw new Error(data.ok ? '发送信令失败' : data.error);
        }
      }
    } catch (err) {
      if (!targetKnownInBc) {
        throw err instanceof Error ? err : new Error('信令服务不可用');
      }
    }
  }

  private scheduleNext(): void {
    if (this.stopped) return;
    const interval = this.fastMode || this.opts.roomId ? 900 : 2200;
    this.timer = window.setTimeout(() => {
      void this.beat().finally(() => this.scheduleNext());
    }, interval);
  }

  private async beat(): Promise<void> {
    if (this.stopped || this.inflight) return;
    this.inflight = true;

    this.broadcastPacket({
      kind: 'presence',
      peerId: this.opts.peerId,
      name: this.opts.name,
      deviceType: this.opts.deviceType,
      roomId: this.opts.roomId,
      timestamp: Date.now(),
    });

    const ackBatch = this.pendingAckIds.splice(0, 50);

    try {
      const res = await fetch('/api/signal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'heartbeat',
          peerId: this.opts.peerId,
          name: this.opts.name,
          deviceType: this.opts.deviceType,
          roomId: this.opts.roomId,
          ackIds: ackBatch,
        }),
      });

      if (!res.ok) {
        this.opts.onServerStatus?.(false);
        this.emitMergedPeers();
        return;
      }

      const data = (await res.json()) as HeartbeatResponse;
      if (!data.ok) {
        this.opts.onServerStatus?.(false);
        return;
      }

      this.opts.onServerStatus?.(true);
      this.serverLanPeers = data.lanPeers ?? [];
      this.serverRoomPeers = data.roomPeers ?? [];
      this.emitMergedPeers();

      for (const sig of data.signals ?? []) {
        this.pendingAckIds.push(sig.id);
        this.deliverIncomingSignal(sig);
      }
    } catch {
      this.opts.onServerStatus?.(false);
      this.emitMergedPeers();
    } finally {
      this.inflight = false;
    }
  }

  private broadcastPacket(packet: BroadcastPacket): void {
    if (!this.bc) return;
    try {
      this.bc.postMessage(packet);
    } catch {
      // Ignore closed channel
    }
  }

  private findBcPeer(target: string): PeerInfo | null {
    const now = Date.now();
    const cleaned = target.trim().toLowerCase();
    for (const peer of this.bcPeers.values()) {
      if (now - peer.lastSeen > 12_000) continue;
      if (
        peer.id.toLowerCase() === cleaned ||
        peer.id.toLowerCase().startsWith(cleaned) ||
        (peer.roomId && peer.roomId.toLowerCase() === cleaned)
      ) {
        return peer;
      }
    }
    return null;
  }

  private handleBroadcastPacket(packet: BroadcastPacket): void {
    if (!packet || packet.peerId === this.opts.peerId) return;

    if (packet.kind === 'leave') {
      this.bcPeers.delete(packet.peerId);
      this.emitMergedPeers();
      return;
    }

    this.bcPeers.set(packet.peerId, {
      id: packet.peerId,
      name: packet.name,
      deviceType: packet.deviceType,
      roomId: packet.roomId,
      lastSeen: packet.timestamp,
      sameLan: true,
    });

    if (packet.kind === 'presence') {
      this.emitMergedPeers();
      return;
    }

    if (packet.kind === 'signal' && packet.envelope) {
      const to = packet.envelope.to.toLowerCase();
      const myId = this.opts.peerId.toLowerCase();
      const myRoom = this.opts.roomId?.toLowerCase();
      const matchesMe =
        to === myId ||
        myId.startsWith(to) ||
        (myRoom !== undefined && to === myRoom);

      if (matchesMe) {
        this.deliverIncomingSignal(packet.envelope);
      }
    }
  }

  private deliverIncomingSignal(signal: SignalEnvelope): void {
    if (this.seenSignalIds.has(signal.id)) return;
    this.seenSignalIds.add(signal.id);
    if (this.seenSignalIds.size > 400) {
      const first = this.seenSignalIds.values().next().value;
      if (first) this.seenSignalIds.delete(first);
    }
    this.opts.onSignal(signal);
  }

  private emitMergedPeers(): void {
    const now = Date.now();
    for (const [id, peer] of this.bcPeers.entries()) {
      if (now - peer.lastSeen > 12_000) {
        this.bcPeers.delete(id);
      }
    }

    const lanMap = new Map<string, PeerInfo>();
    for (const p of this.serverLanPeers) {
      if (p.id !== this.opts.peerId) lanMap.set(p.id, p);
    }
    for (const p of this.bcPeers.values()) {
      const prev = lanMap.get(p.id);
      if (!prev || p.lastSeen > prev.lastSeen) {
        lanMap.set(p.id, p);
      }
    }

    const roomMap = new Map<string, PeerInfo>();
    for (const p of this.serverRoomPeers) {
      if (p.id !== this.opts.peerId) roomMap.set(p.id, p);
    }
    if (this.opts.roomId) {
      for (const p of this.bcPeers.values()) {
        if (p.roomId === this.opts.roomId) {
          const prev = roomMap.get(p.id);
          if (!prev || p.lastSeen > prev.lastSeen) {
            roomMap.set(p.id, p);
          }
        }
      }
    }

    const lanList = Array.from(lanMap.values()).sort((a, b) => b.lastSeen - a.lastSeen);
    const roomList = Array.from(roomMap.values()).sort((a, b) => b.lastSeen - a.lastSeen);
    this.opts.onPeersUpdated(lanList, roomList);
  }
}
