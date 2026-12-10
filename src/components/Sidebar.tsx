import {
  Check,
  Copy,
  Edit3,
  Laptop,
  Link2,
  Loader2,
  QrCode,
  Radio,
  Share2,
  Signal,
  Wifi,
} from 'lucide-react';
import { useState } from 'react';
import type { DeviceType, PeerInfo } from '../../shared/types.ts';
import type { ConnectedPeer, ConnectionStatus } from '../types/chat.ts';
import { copyText } from '../lib/utils.ts';
import { DeviceIcon } from './DeviceIcon.tsx';

interface SidebarProps {
  peerId: string;
  deviceName: string;
  deviceType: DeviceType;
  onRenameDevice: (name: string) => void;
  status: ConnectionStatus;
  connectedPeer: ConnectedPeer | null;
  pairingPeerId: string | null;
  activeRoomId: string | null;
  discoveredPeers: PeerInfo[];
  serverOnline: boolean;
  onOpenRoomModal: () => void;
  onOpenManualModal: () => void;
  onOpenSystemShareModal: () => void;
  isPwaInstalled: boolean;
  canPromptInstall: boolean;
  onConnectPeer: (peer: PeerInfo) => void;
  className?: string;
}

export function Sidebar({
  peerId,
  deviceName,
  deviceType,
  onRenameDevice,
  status,
  connectedPeer,
  pairingPeerId,
  activeRoomId,
  discoveredPeers,
  serverOnline,
  onOpenRoomModal,
  onOpenManualModal,
  onOpenSystemShareModal,
  isPwaInstalled,
  canPromptInstall,
  onConnectPeer,
  className = '',
}: SidebarProps) {
  const [copiedId, setCopiedId] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(deviceName);

  const handleCopyId = async () => {
    const ok = await copyText(peerId);
    if (ok) {
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1800);
    }
  };

  const commitName = () => {
    const trimmed = draftName.trim();
    if (trimmed) {
      onRenameDevice(trimmed.slice(0, 48));
    } else {
      setDraftName(deviceName);
    }
    setEditingName(false);
  };

  const statusBadge = (() => {
    if (status === 'connected') {
      return {
        label: '已连接',
        dotClass: 'bg-emerald-400',
        pillClass:
          'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
      };
    }
    if (status === 'pairing') {
      return {
        label: '配对中',
        dotClass: 'bg-amber-400 animate-pulse',
        pillClass: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
      };
    }
    return {
      label: '等待连接',
      dotClass: 'bg-slate-400',
      pillClass: 'border-white/10 bg-[#1a1b26] text-slate-300',
    };
  })();

  return (
    <aside
      className={`flex flex-col bg-[#0c0d14] border border-white/[0.07] rounded-2xl overflow-hidden ${className}`}
    >
      {/* Brand + Identity + Action Buttons */}
      <div className="p-5 pb-4 border-b border-white/[0.06] space-y-4">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-[22px] font-bold tracking-tight bg-gradient-to-r from-[#7c8cff] via-[#7c6dfa] to-[#9b5cff] bg-clip-text text-transparent">
              Local Dialog
            </h1>
            <span
              title={serverOnline ? '信令服务在线' : '离线 / 仅本地标签页互通'}
              className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border ${
                serverOnline
                  ? 'border-emerald-500/20 bg-emerald-500/5 text-emerald-400/90'
                  : 'border-amber-500/20 bg-amber-500/5 text-amber-400/90'
              }`}
            >
              <Radio className="w-2.5 h-2.5" />
              {serverOnline ? '在线' : '本地'}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            by{' '}
            <a
              href="https://git2lains.github.io/personal-site"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#7c8cff] hover:text-[#9b8cff] hover:underline underline-offset-2 transition-colors"
            >
              lains
            </a>
          </p>
        </div>

        {/* Local Device ID Card */}
        <div className="rounded-xl bg-[#12131d] border border-white/[0.07] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-300">
              本机标识 ID
            </span>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${statusBadge.pillClass}`}
            >
              <Signal className="w-3 h-3" />
              {statusBadge.label}
            </span>
          </div>

          <button
            type="button"
            onClick={() => void handleCopyId()}
            title="点击复制本机 ID"
            className="w-full group flex items-center justify-between gap-2 text-left rounded-lg px-2 py-1.5 -mx-2 hover:bg-white/[0.04] transition-colors cursor-pointer"
          >
            <code className="text-[11px] font-mono text-[#7c6dfa] break-all leading-relaxed">
              {peerId}
            </code>
            <span className="shrink-0 text-slate-500 group-hover:text-slate-200 transition-colors">
              {copiedId ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </span>
          </button>

          {/* Editable device nickname */}
          <div className="pt-1 border-t border-white/[0.05] flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0 text-xs text-slate-400">
              <DeviceIcon type={deviceType} className="w-3.5 h-3.5 shrink-0 text-slate-500" />
              {editingName ? (
                <input
                  autoFocus
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onBlur={commitName}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitName();
                    if (e.key === 'Escape') {
                      setDraftName(deviceName);
                      setEditingName(false);
                    }
                  }}
                  className="w-full bg-[#1a1c2a] text-slate-100 text-xs px-2 py-0.5 rounded border border-violet-500/50 outline-none"
                />
              ) : (
                <span className="truncate">{deviceName}</span>
              )}
            </div>
            {!editingName && (
              <button
                type="button"
                onClick={() => {
                  setDraftName(deviceName);
                  setEditingName(true);
                }}
                title="修改本机显示名称"
                className="p-1 text-slate-500 hover:text-slate-200 rounded transition-colors cursor-pointer"
              >
                <Edit3 className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={onOpenRoomModal}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#6741ff] to-[#6f47ff] hover:from-[#724eff] hover:to-[#7c56ff] text-white text-sm font-medium shadow-lg shadow-violet-600/20 transition-all active:scale-[0.99] cursor-pointer"
          >
            <QrCode className="w-4 h-4" />
            <span>
              {activeRoomId ? `专属房间 (${activeRoomId})` : '创建专属传输房间'}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenManualModal}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#10111a] hover:bg-[#171825] border border-white/[0.08] hover:border-white/[0.15] text-slate-200 text-sm font-medium transition-all cursor-pointer"
          >
            <Link2 className="w-4 h-4 text-slate-400" />
            <span>手动输入对端 ID 连接</span>
          </button>

          <button
            type="button"
            onClick={onOpenSystemShareModal}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-[#10111a]/70 hover:bg-[#171825] border border-white/[0.06] hover:border-violet-500/30 text-slate-300 text-xs font-medium transition-all cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5 text-violet-400" />
            <span>
              {isPwaInstalled
                ? '系统快传指南 (已就绪)'
                : '接入系统分享 / 快传面板'}
            </span>
            {!isPwaInstalled && canPromptInstall && (
              <span className="w-1.5 h-1.5 rounded-full bg-violet-400 animate-pulse" />
            )}
          </button>
        </div>
      </div>

      {/* Discovered LAN Devices */}
      <div className="flex-1 flex flex-col min-h-0 p-5 pt-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
            <Laptop className="w-3.5 h-3.5 text-slate-400" />
            <span>发现的设备 ({discoveredPeers.length})</span>
          </div>
          {activeRoomId && (
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/25">
              房间 {activeRoomId}
            </span>
          )}
        </div>

        {discoveredPeers.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center px-3 py-6">
            <p className="text-xs font-medium text-slate-400">
              局域网内暂未发现其他设备
            </p>
            <p className="text-[11px] text-slate-500 mt-2 leading-relaxed max-w-[230px]">
              若处于不同网络、热点或离线环境，请使用上方“创建房间”扫码或“手动输入 ID”发起直连。
            </p>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto space-y-2 pr-1">
            {discoveredPeers.map((peer) => {
              const isConnected = connectedPeer?.id === peer.id && status === 'connected';
              const isPairing = pairingPeerId === peer.id && status === 'pairing';
              return (
                <button
                  key={peer.id}
                  type="button"
                  disabled={status === 'pairing'}
                  onClick={() => onConnectPeer(peer)}
                  className={`w-full text-left p-3 rounded-xl border transition-all flex items-center justify-between gap-2.5 cursor-pointer disabled:opacity-60 ${
                    isConnected
                      ? 'bg-violet-600/15 border-violet-500/40'
                      : 'bg-[#12131d] hover:bg-[#181a28] border-white/[0.06] hover:border-violet-500/30'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        isConnected
                          ? 'bg-violet-500/25 text-violet-300'
                          : 'bg-white/[0.05] text-slate-300'
                      }`}
                    >
                      <DeviceIcon type={peer.deviceType} className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-100 truncate">
                        {peer.name}
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-500 font-mono">
                        <span>{peer.id.slice(0, 8)}</span>
                        {peer.sameLan && (
                          <span className="inline-flex items-center gap-0.5 text-emerald-400/80 font-sans">
                            <Wifi className="w-2.5 h-2.5" />
                            同局域网
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <span className="shrink-0 text-[11px] font-medium">
                    {isConnected ? (
                      <span className="text-emerald-400">对话中</span>
                    ) : isPairing ? (
                      <Loader2 className="w-3.5 h-3.5 text-violet-400 animate-spin" />
                    ) : (
                      <span className="text-violet-400">连接</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
