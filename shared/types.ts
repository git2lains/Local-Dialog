export type DeviceType = 'desktop' | 'mobile' | 'tablet';

export type SignalType =
  | 'offer'
  | 'answer'
  | 'candidate'
  | 'pair-request'
  | 'pair-reject';

export interface PeerInfo {
  id: string;
  name: string;
  deviceType: DeviceType;
  roomId?: string | null;
  lastSeen: number;
  sameLan?: boolean;
}

export interface SignalEnvelope {
  id: string;
  from: string;
  fromName: string;
  fromDeviceType: DeviceType;
  to: string;
  type: SignalType;
  payload: unknown;
  createdAt: number;
}

export interface HeartbeatRequest {
  action: 'heartbeat';
  peerId: string;
  name: string;
  deviceType: DeviceType;
  roomId?: string | null;
  ackIds?: string[];
}

export interface SendSignalRequest {
  action: 'send';
  from: string;
  fromName: string;
  fromDeviceType: DeviceType;
  to: string;
  type: SignalType;
  payload: unknown;
}

export interface LeaveRequest {
  action: 'leave';
  peerId: string;
}

export type SignalApiRequest = HeartbeatRequest | SendSignalRequest | LeaveRequest;

export interface HeartbeatResponse {
  ok: true;
  serverTime: number;
  networkId: string;
  lanPeers: PeerInfo[];
  roomPeers: PeerInfo[];
  signals: SignalEnvelope[];
}

export interface SendSignalResponse {
  ok: true;
  deliveredTo: string;
  signalId: string;
}

export interface LeaveResponse {
  ok: true;
}

export interface SignalErrorResponse {
  ok: false;
  error: string;
}
