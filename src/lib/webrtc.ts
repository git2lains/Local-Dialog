import type { DeviceType } from '../../shared/types.ts';
import { ensureShareableMimeType } from '../../shared/shareHelpers.ts';
import type {
  ChatMessage,
  ConnectedPeer,
  ConnectionStats,
  FileAttachment,
  FileCategory,
} from '../types/chat.ts';
import {
  categorizeFile,
  decodeOfflineCode,
  encodeOfflineCode,
  generateFileId,
  generateUUID,
  triggerDownload,
} from './utils.ts';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
];

const FILE_ID_BYTES = 16;
const HEADER_BYTES = FILE_ID_BYTES + 4;
const HIGH_WATER_MARK = 1024 * 1024; // 1 MB
const LOW_WATER_THRESHOLD = 256 * 1024; // 256 KB
const RECEIVER_BATCH_CHUNKS = 64; // ~4 MB per intermediate Blob spill

type ControlPacket =
  | { type: 'hello'; peerId: string; name: string; deviceType: DeviceType }
  | { type: 'text'; id: string; text: string; timestamp: number }
  | {
      type: 'file-meta';
      fileId: string;
      messageId: string;
      name: string;
      size: number;
      mimeType: string;
      category: FileCategory;
      totalChunks: number;
      timestamp: number;
    }
  | { type: 'file-complete'; fileId: string }
  | { type: 'file-cancel'; fileId: string }
  | { type: 'ping'; ts: number }
  | { type: 'pong'; ts: number };

interface IncomingTransfer {
  fileId: string;
  messageId: string;
  name: string;
  size: number;
  mimeType: string;
  category: FileCategory;
  totalChunks: number;
  receivedChunks: number;
  bytesReceived: number;
  startedAt: number;
  lastUiUpdateAt: number;
  currentBatch: Uint8Array[];
  blobParts: Blob[];
  cancelled: boolean;
}

interface OutgoingQueueItem {
  file: File;
  fileId: string;
  messageId: string;
}

export interface P2PSessionCallbacks {
  onIceCandidate: (candidate: RTCIceCandidateInit) => void;
  onConnected: (peer: ConnectedPeer | null) => void;
  onDisconnected: (reason?: string) => void;
  onPeerProfile: (peer: ConnectedPeer) => void;
  onMessageAdd: (message: ChatMessage) => void;
  onMessageUpdate: (
    messageId: string,
    updater: (msg: ChatMessage) => ChatMessage,
  ) => void;
  onStatsUpdate: (stats: ConnectionStats) => void;
  shouldAutoDownload: () => boolean;
}

export class P2PSession {
  readonly pc: RTCPeerConnection;
  private localProfile: { peerId: string; name: string; deviceType: DeviceType };
  private callbacks: P2PSessionCallbacks;
  private controlChannel: RTCDataChannel | null = null;
  private fileChannel: RTCDataChannel | null = null;
  private closed = false;
  private hasConnected = false;
  private statsTimer: number | null = null;
  private pendingRemoteCandidates: RTCIceCandidateInit[] = [];
  private remoteDescriptionSet = false;

  private incomingTransfers = new Map<string, IncomingTransfer>();
  private cancelledOutgoing = new Set<string>();
  private sendQueue: OutgoingQueueItem[] = [];
  private isSendingFiles = false;
  private textEncoder = new TextEncoder();
  private textDecoder = new TextDecoder();

  constructor(
    localProfile: { peerId: string; name: string; deviceType: DeviceType },
    callbacks: P2PSessionCallbacks,
  ) {
    this.localProfile = localProfile;
    this.callbacks = callbacks;

    this.pc = new RTCPeerConnection({
      iceServers: ICE_SERVERS,
    });

    this.pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.callbacks.onIceCandidate(event.candidate.toJSON());
      }
    };

    this.pc.onconnectionstatechange = () => {
      if (this.closed) return;
      const state = this.pc.connectionState;
      if (state === 'failed' || state === 'closed') {
        this.handleDisconnect('连接已断开');
      } else if (state === 'disconnected' && this.hasConnected) {
        // Give ICE 4 seconds to recover before declaring disconnect
        window.setTimeout(() => {
          if (!this.closed && this.pc.connectionState === 'disconnected') {
            this.handleDisconnect('对端已离线或网络中断');
          }
        }, 4000);
      }
    };

    this.pc.ondatachannel = (event) => {
      const ch = event.channel;
      if (ch.label === 'chat-control') {
        this.attachControlChannel(ch);
      } else if (ch.label === 'file-transfer') {
        this.attachFileChannel(ch);
      }
    };
  }

  async createInitiatorOffer(): Promise<RTCSessionDescriptionInit> {
    const control = this.pc.createDataChannel('chat-control', { ordered: true });
    const file = this.pc.createDataChannel('file-transfer', { ordered: true });
    this.attachControlChannel(control);
    this.attachFileChannel(file);

    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    await this.waitForIceGathering(900);
    return this.pc.localDescription!.toJSON();
  }

  async acceptOfferAndCreateAnswer(
    offer: RTCSessionDescriptionInit,
  ): Promise<RTCSessionDescriptionInit> {
    await this.pc.setRemoteDescription(new RTCSessionDescription(offer));
    this.remoteDescriptionSet = true;
    await this.flushPendingCandidates();

    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    await this.waitForIceGathering(900);
    return this.pc.localDescription!.toJSON();
  }

  async acceptAnswer(answer: RTCSessionDescriptionInit): Promise<void> {
    if (this.pc.signalingState === 'stable') return;
    await this.pc.setRemoteDescription(new RTCSessionDescription(answer));
    this.remoteDescriptionSet = true;
    await this.flushPendingCandidates();
  }

  async addIceCandidate(candidate: RTCIceCandidateInit): Promise<void> {
    if (this.closed) return;
    if (!this.remoteDescriptionSet) {
      this.pendingRemoteCandidates.push(candidate);
      return;
    }
    try {
      await this.pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch {
      // Ignore stale or duplicate ICE candidates
    }
  }

  async createManualOfferCode(): Promise<string> {
    const control = this.pc.createDataChannel('chat-control', { ordered: true });
    const file = this.pc.createDataChannel('file-transfer', { ordered: true });
    this.attachControlChannel(control);
    this.attachFileChannel(file);

    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    await this.waitForIceGathering(2200);

    return encodeOfflineCode({
      v: 1,
      peerId: this.localProfile.peerId,
      name: this.localProfile.name,
      deviceType: this.localProfile.deviceType,
      sdp: this.pc.localDescription!.toJSON(),
    });
  }

  async acceptManualOfferAndCreateAnswerCode(
    offerCode: string,
  ): Promise<{ answerCode: string; peer: ConnectedPeer }> {
    const parsed = decodeOfflineCode(offerCode);
    if (!parsed || parsed.sdp.type !== 'offer') {
      throw new Error('无效的发起方连接码 (Offer)');
    }

    await this.pc.setRemoteDescription(new RTCSessionDescription(parsed.sdp));
    this.remoteDescriptionSet = true;
    await this.flushPendingCandidates();

    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    await this.waitForIceGathering(2200);

    const answerCode = encodeOfflineCode({
      v: 1,
      peerId: this.localProfile.peerId,
      name: this.localProfile.name,
      deviceType: this.localProfile.deviceType,
      sdp: this.pc.localDescription!.toJSON(),
    });

    return {
      answerCode,
      peer: {
        id: parsed.peerId,
        name: parsed.name,
        deviceType: parsed.deviceType,
      },
    };
  }

  async acceptManualAnswerCode(answerCode: string): Promise<ConnectedPeer> {
    const parsed = decodeOfflineCode(answerCode);
    if (!parsed || parsed.sdp.type !== 'answer') {
      throw new Error('无效的应答方连接码 (Answer)');
    }
    await this.acceptAnswer(parsed.sdp);
    return {
      id: parsed.peerId,
      name: parsed.name,
      deviceType: parsed.deviceType,
    };
  }

  sendText(text: string): ChatMessage | null {
    const trimmed = text.trim();
    if (!trimmed || this.controlChannel?.readyState !== 'open') {
      return null;
    }
    const id = generateUUID();
    const timestamp = Date.now();
    this.sendControl({ type: 'text', id, text: trimmed, timestamp });

    const msg: ChatMessage = {
      id,
      sender: 'self',
      kind: 'text',
      text: trimmed,
      timestamp,
    };
    this.callbacks.onMessageAdd(msg);
    return msg;
  }

  sendFiles(files: File[] | FileList): void {
    const list = Array.from(files);
    if (list.length === 0 || this.closed) return;

    for (const file of list) {
      const fileId = generateFileId();
      const messageId = generateUUID();
      const category = categorizeFile(file.type, file.name);
      const previewUrl =
        category === 'image' || category === 'video' || category === 'audio'
          ? URL.createObjectURL(file)
          : undefined;

      const attachment: FileAttachment = {
        fileId,
        name: file.name,
        size: file.size,
        mimeType: file.type || 'application/octet-stream',
        category,
        progress: 0,
        bytesTransferred: 0,
        speedBps: 0,
        status: 'transferring',
        objectUrl: previewUrl,
        rawFile: file,
      };

      this.callbacks.onMessageAdd({
        id: messageId,
        sender: 'self',
        kind: 'file',
        timestamp: Date.now(),
        file: attachment,
      });

      this.sendQueue.push({ file, fileId, messageId });
    }

    if (!this.isSendingFiles) {
      void this.processSendQueue();
    }
  }

  cancelTransfer(fileId: string): void {
    this.cancelledOutgoing.add(fileId);
    const incoming = this.incomingTransfers.get(fileId);
    if (incoming) {
      incoming.cancelled = true;
      incoming.currentBatch = [];
      incoming.blobParts = [];
      this.incomingTransfers.delete(fileId);
      this.callbacks.onMessageUpdate(incoming.messageId, (msg) =>
        msg.file
          ? {
              ...msg,
              file: { ...msg.file, status: 'cancelled', speedBps: 0 },
            }
          : msg,
      );
    }

    this.sendControl({ type: 'file-cancel', fileId });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.statsTimer !== null) {
      window.clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    this.sendQueue = [];
    this.incomingTransfers.clear();
    try {
      this.controlChannel?.close();
    } catch {
      // Ignore
    }
    try {
      this.fileChannel?.close();
    } catch {
      // Ignore
    }
    try {
      this.pc.close();
    } catch {
      // Ignore
    }
  }

  private async flushPendingCandidates(): Promise<void> {
    while (this.pendingRemoteCandidates.length > 0) {
      const candidate = this.pendingRemoteCandidates.shift()!;
      try {
        await this.pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore invalid candidate
      }
    }
  }

  private waitForIceGathering(timeoutMs: number): Promise<void> {
    if (this.pc.iceGatheringState === 'complete') {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      let resolved = false;
      let hasCandidate = false;
      let softTimer: number | null = null;

      const finish = () => {
        if (resolved) return;
        resolved = true;
        if (softTimer !== null) window.clearTimeout(softTimer);
        window.clearTimeout(hardTimer);
        this.pc.removeEventListener('icegatheringstatechange', onStateChange);
        this.pc.removeEventListener('icecandidate', onCandidate);
        resolve();
      };

      const onStateChange = () => {
        if (this.pc.iceGatheringState === 'complete') {
          finish();
        }
      };

      const onCandidate = (e: RTCPeerConnectionIceEvent) => {
        if (e.candidate && !hasCandidate) {
          hasCandidate = true;
          softTimer = window.setTimeout(finish, 350);
        } else if (!e.candidate) {
          finish();
        }
      };

      const hardTimer = window.setTimeout(finish, timeoutMs);
      this.pc.addEventListener('icegatheringstatechange', onStateChange);
      this.pc.addEventListener('icecandidate', onCandidate);
    });
  }

  private attachControlChannel(channel: RTCDataChannel): void {
    this.controlChannel = channel;
    channel.onopen = () => {
      this.sendControl({
        type: 'hello',
        peerId: this.localProfile.peerId,
        name: this.localProfile.name,
        deviceType: this.localProfile.deviceType,
      });
      this.checkReady();
    };
    channel.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      try {
        const packet = JSON.parse(event.data) as ControlPacket;
        this.handleControlPacket(packet);
      } catch {
        // Ignore malformed packet
      }
    };
    channel.onclose = () => {
      this.handleDisconnect('数据通道已关闭');
    };
  }

  private attachFileChannel(channel: RTCDataChannel): void {
    this.fileChannel = channel;
    channel.binaryType = 'arraybuffer';
    channel.bufferedAmountLowThreshold = LOW_WATER_THRESHOLD;

    channel.onopen = () => {
      this.checkReady();
    };
    channel.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer) {
        this.handleBinaryFrame(event.data);
      } else if (event.data instanceof Blob) {
        void event.data.arrayBuffer().then((buf) => this.handleBinaryFrame(buf));
      }
    };
    channel.onclose = () => {
      this.handleDisconnect('文件通道已关闭');
    };
  }

  private checkReady(): void {
    if (
      !this.hasConnected &&
      this.controlChannel?.readyState === 'open' &&
      this.fileChannel?.readyState === 'open'
    ) {
      this.hasConnected = true;
      this.callbacks.onConnected(null);
      this.startStatsPoller();
      if (this.sendQueue.length > 0 && !this.isSendingFiles) {
        void this.processSendQueue();
      }
    }
  }

  private handleDisconnect(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    if (this.statsTimer !== null) {
      window.clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    this.callbacks.onDisconnected(reason);
  }

  private sendControl(packet: ControlPacket): void {
    if (this.controlChannel?.readyState === 'open') {
      this.controlChannel.send(JSON.stringify(packet));
    }
  }

  private handleControlPacket(packet: ControlPacket): void {
    switch (packet.type) {
      case 'hello': {
        this.callbacks.onPeerProfile({
          id: packet.peerId,
          name: packet.name,
          deviceType: packet.deviceType,
        });
        break;
      }
      case 'text': {
        this.callbacks.onMessageAdd({
          id: packet.id,
          sender: 'peer',
          kind: 'text',
          text: packet.text,
          timestamp: packet.timestamp,
        });
        break;
      }
      case 'file-meta': {
        const incoming: IncomingTransfer = {
          fileId: packet.fileId,
          messageId: generateUUID(),
          name: packet.name,
          size: packet.size,
          mimeType: packet.mimeType,
          category: packet.category,
          totalChunks: packet.totalChunks,
          receivedChunks: 0,
          bytesReceived: 0,
          startedAt: Date.now(),
          lastUiUpdateAt: 0,
          currentBatch: [],
          blobParts: [],
          cancelled: false,
        };

        this.incomingTransfers.set(packet.fileId, incoming);
        this.callbacks.onMessageAdd({
          id: incoming.messageId,
          sender: 'peer',
          kind: 'file',
          timestamp: packet.timestamp,
          file: {
            fileId: packet.fileId,
            name: packet.name,
            size: packet.size,
            mimeType: packet.mimeType,
            category: packet.category,
            progress: packet.size === 0 ? 100 : 0,
            bytesTransferred: 0,
            speedBps: 0,
            status: 'transferring',
          },
        });
        break;
      }
      case 'file-complete': {
        const transfer = this.incomingTransfers.get(packet.fileId);
        if (!transfer || transfer.cancelled) return;

        if (transfer.currentBatch.length > 0) {
          transfer.blobParts.push(new Blob(transfer.currentBatch as BlobPart[]));
          transfer.currentBatch = [];
        }

        const resolvedMimeType = ensureShareableMimeType(
          transfer.name,
          transfer.mimeType,
        );
        const blob = new Blob(transfer.blobParts, {
          type: resolvedMimeType,
        });
        const objectUrl = URL.createObjectURL(blob);
        const rawFile = new File([blob], transfer.name, {
          type: resolvedMimeType,
        });
        transfer.blobParts = [];
        this.incomingTransfers.delete(packet.fileId);

        this.callbacks.onMessageUpdate(transfer.messageId, (msg) =>
          msg.file
            ? {
                ...msg,
                file: {
                  ...msg.file,
                  progress: 100,
                  bytesTransferred: transfer.size,
                  speedBps: 0,
                  status: 'completed',
                  objectUrl,
                  rawFile,
                },
              }
            : msg,
        );

        if (this.callbacks.shouldAutoDownload()) {
          triggerDownload(objectUrl, transfer.name);
        }
        break;
      }
      case 'file-cancel': {
        this.cancelledOutgoing.add(packet.fileId);
        const incoming = this.incomingTransfers.get(packet.fileId);
        if (incoming) {
          incoming.cancelled = true;
          incoming.currentBatch = [];
          incoming.blobParts = [];
          this.incomingTransfers.delete(packet.fileId);
          this.callbacks.onMessageUpdate(incoming.messageId, (msg) =>
            msg.file
              ? {
                  ...msg,
                  file: { ...msg.file, status: 'cancelled', speedBps: 0 },
                }
              : msg,
          );
        }
        break;
      }
      case 'ping': {
        this.sendControl({ type: 'pong', ts: packet.ts });
        break;
      }
      case 'pong': {
        const rtt = Math.max(1, Date.now() - packet.ts);
        this.callbacks.onStatsUpdate({ routeType: 'lan', rttMs: rtt });
        break;
      }
    }
  }

  private handleBinaryFrame(buffer: ArrayBuffer): void {
    if (buffer.byteLength < HEADER_BYTES) return;
    const view = new Uint8Array(buffer);
    const fileId = this.textDecoder.decode(view.subarray(0, FILE_ID_BYTES));
    const transfer = this.incomingTransfers.get(fileId);
    if (!transfer || transfer.cancelled) return;

    const chunkPayload = view.slice(HEADER_BYTES);
    transfer.currentBatch.push(chunkPayload);
    transfer.receivedChunks += 1;
    transfer.bytesReceived += chunkPayload.byteLength;

    if (transfer.currentBatch.length >= RECEIVER_BATCH_CHUNKS) {
      transfer.blobParts.push(new Blob(transfer.currentBatch as BlobPart[]));
      transfer.currentBatch = [];
    }

    const now = Date.now();
    if (
      now - transfer.lastUiUpdateAt >= 90 ||
      transfer.receivedChunks >= transfer.totalChunks
    ) {
      transfer.lastUiUpdateAt = now;
      const elapsedSec = Math.max(0.05, (now - transfer.startedAt) / 1000);
      const speedBps = transfer.bytesReceived / elapsedSec;
      const progress =
        transfer.size > 0
          ? Math.min(99, Math.round((transfer.bytesReceived / transfer.size) * 100))
          : 100;

      this.callbacks.onMessageUpdate(transfer.messageId, (msg) =>
        msg.file
          ? {
              ...msg,
              file: {
                ...msg.file,
                progress,
                bytesTransferred: transfer.bytesReceived,
                speedBps,
              },
            }
          : msg,
      );
    }
  }

  private async processSendQueue(): Promise<void> {
    if (this.isSendingFiles) return;
    if (
      this.controlChannel?.readyState !== 'open' ||
      this.fileChannel?.readyState !== 'open'
    ) {
      return;
    }

    this.isSendingFiles = true;
    try {
      while (this.sendQueue.length > 0 && !this.closed) {
        const item = this.sendQueue.shift()!;
        await this.sendSingleFile(item);
      }
    } finally {
      this.isSendingFiles = false;
    }
  }

  private async sendSingleFile(item: OutgoingQueueItem): Promise<void> {
    const { file, fileId, messageId } = item;
    if (this.cancelledOutgoing.has(fileId)) {
      this.callbacks.onMessageUpdate(messageId, (msg) =>
        msg.file ? { ...msg, file: { ...msg.file, status: 'cancelled', speedBps: 0 } } : msg,
      );
      return;
    }

    const maxSctp = this.pc.sctp?.maxMessageSize ?? 65536;
    const chunkSize = Math.min(64 * 1024, Math.max(16 * 1024, maxSctp - 64));
    const totalChunks = file.size === 0 ? 0 : Math.ceil(file.size / chunkSize);
    const category = categorizeFile(file.type, file.name);
    const fileIdBytes = this.textEncoder.encode(fileId);

    this.sendControl({
      type: 'file-meta',
      fileId,
      messageId,
      name: file.name,
      size: file.size,
      mimeType: file.type || 'application/octet-stream',
      category,
      totalChunks,
      timestamp: Date.now(),
    });

    const startedAt = Date.now();
    let lastUiUpdateAt = 0;
    let offset = 0;
    let chunkIndex = 0;

    while (offset < file.size) {
      if (this.closed || this.fileChannel?.readyState !== 'open') {
        this.callbacks.onMessageUpdate(messageId, (msg) =>
          msg.file
            ? { ...msg, file: { ...msg.file, status: 'error', error: '通道已断开', speedBps: 0 } }
            : msg,
        );
        return;
      }

      if (this.cancelledOutgoing.has(fileId)) {
        this.sendControl({ type: 'file-cancel', fileId });
        this.callbacks.onMessageUpdate(messageId, (msg) =>
          msg.file ? { ...msg, file: { ...msg.file, status: 'cancelled', speedBps: 0 } } : msg,
        );
        return;
      }

      if (this.fileChannel.bufferedAmount > HIGH_WATER_MARK) {
        await this.waitForBufferDrain();
      }

      const end = Math.min(offset + chunkSize, file.size);
      const sliceBuf = await file.slice(offset, end).arrayBuffer();
      const frame = new Uint8Array(HEADER_BYTES + sliceBuf.byteLength);
      frame.set(fileIdBytes, 0);
      const dv = new DataView(frame.buffer);
      dv.setUint32(FILE_ID_BYTES, chunkIndex, false);
      frame.set(new Uint8Array(sliceBuf), HEADER_BYTES);

      this.fileChannel.send(frame);

      offset = end;
      chunkIndex += 1;

      const now = Date.now();
      if (now - lastUiUpdateAt >= 90 || offset >= file.size) {
        lastUiUpdateAt = now;
        const elapsedSec = Math.max(0.05, (now - startedAt) / 1000);
        const speedBps = offset / elapsedSec;
        const progress =
          file.size > 0 ? Math.min(99, Math.round((offset / file.size) * 100)) : 100;

        this.callbacks.onMessageUpdate(messageId, (msg) =>
          msg.file
            ? {
                ...msg,
                file: {
                  ...msg.file,
                  progress,
                  bytesTransferred: offset,
                  speedBps,
                },
              }
            : msg,
        );
      }
    }

    this.sendControl({ type: 'file-complete', fileId });
    this.callbacks.onMessageUpdate(messageId, (msg) =>
      msg.file
        ? {
            ...msg,
            file: {
              ...msg.file,
              progress: 100,
              bytesTransferred: file.size,
              speedBps: 0,
              status: 'completed',
            },
          }
        : msg,
    );
  }

  private waitForBufferDrain(): Promise<void> {
    const channel = this.fileChannel;
    if (!channel || channel.bufferedAmount <= LOW_WATER_THRESHOLD) {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        window.clearTimeout(fallbackTimer);
        channel.removeEventListener('bufferedamountlow', finish);
        resolve();
      };

      const fallbackTimer = window.setTimeout(finish, 60);
      channel.addEventListener('bufferedamountlow', finish);
    });
  }

  private startStatsPoller(): void {
    const sample = async () => {
      if (this.closed) return;
      try {
        const stats = await this.pc.getStats();
        let routeType: ConnectionStats['routeType'] = 'unknown';
        let rttMs: number | null = null;

        let activePair: Record<string, unknown> | null = null;
        const localCandidates = new Map<string, Record<string, unknown>>();
        const remoteCandidates = new Map<string, Record<string, unknown>>();

        stats.forEach((report) => {
          if (report.type === 'candidate-pair' && (report.nominated || report.state === 'succeeded')) {
            activePair = report as unknown as Record<string, unknown>;
          } else if (report.type === 'local-candidate') {
            localCandidates.set(report.id, report as unknown as Record<string, unknown>);
          } else if (report.type === 'remote-candidate') {
            remoteCandidates.set(report.id, report as unknown as Record<string, unknown>);
          }
        });

        if (activePair) {
          const pair = activePair as Record<string, unknown>;
          if (typeof pair.currentRoundTripTime === 'number') {
            rttMs = Math.max(1, Math.round(pair.currentRoundTripTime * 1000));
          }
          const local = localCandidates.get(String(pair.localCandidateId ?? ''));
          const remote = remoteCandidates.get(String(pair.remoteCandidateId ?? ''));
          const lType = String(local?.candidateType ?? '');
          const rType = String(remote?.candidateType ?? '');

          if (lType === 'relay' || rType === 'relay') {
            routeType = 'relay';
          } else if (lType === 'host' && rType === 'host') {
            routeType = 'lan';
          } else if (lType || rType) {
            routeType = 'p2p';
          }
        }

        this.callbacks.onStatsUpdate({ routeType, rttMs });
      } catch {
        // Ignore stats failures
      }
    };

    void sample();
    this.statsTimer = window.setInterval(() => {
      void sample();
    }, 3000);
  }
}
