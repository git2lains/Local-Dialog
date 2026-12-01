import type { DeviceType } from '../../shared/types.ts';

export type ConnectionStatus = 'idle' | 'pairing' | 'connected' | 'disconnected';
export type FileCategory = 'image' | 'video' | 'audio' | 'file';
export type TransferStatus = 'transferring' | 'completed' | 'cancelled' | 'error';

export interface FileAttachment {
  fileId: string;
  name: string;
  size: number;
  mimeType: string;
  category: FileCategory;
  progress: number;
  bytesTransferred: number;
  speedBps: number;
  status: TransferStatus;
  objectUrl?: string;
  rawFile?: File;
  error?: string;
}

export interface PendingShareBatch {
  texts: string[];
  files: File[];
}

export interface ChatMessage {
  id: string;
  sender: 'self' | 'peer' | 'system';
  kind: 'text' | 'file' | 'system';
  timestamp: number;
  text?: string;
  file?: FileAttachment;
}

export interface ConnectedPeer {
  id: string;
  name: string;
  deviceType: DeviceType;
}

export interface ConnectionStats {
  routeType: 'lan' | 'p2p' | 'relay' | 'unknown';
  rttMs: number | null;
}

export interface OfflinePayload {
  v: 1;
  peerId: string;
  name: string;
  deviceType: DeviceType;
  sdp: RTCSessionDescriptionInit;
}
