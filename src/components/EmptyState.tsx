import {
  FileUp,
  Loader2,
  Menu,
  MessageSquare,
  QrCode,
  Wifi,
  X,
} from 'lucide-react';
import type { PeerInfo } from '../../shared/types.ts';
import type { ConnectionStatus, PendingShareBatch } from '../types/chat.ts';
import { formatBytes } from '../lib/utils.ts';
import { DeviceIcon } from './DeviceIcon.tsx';

interface EmptyStateProps {
  status: ConnectionStatus;
  pairingTargetLabel?: string | null;
  onCancelPairing?: () => void;
  onOpenSidebarMobile?: () => void;
  pendingShare?: PendingShareBatch | null;
  onClearPendingShare?: () => void;
  discoveredPeers?: PeerInfo[];
  onConnectPeer?: (peer: PeerInfo) => void;
  onOpenRoomModal?: () => void;
}

export function EmptyState({
  status,
  pairingTargetLabel,
  onCancelPairing,
  onOpenSidebarMobile,
  pendingShare,
  onClearPendingShare,
  discoveredPeers = [],
  onConnectPeer,
  onOpenRoomModal,
}: EmptyStateProps) {
  const hasPendingShare =
    Boolean(pendingShare) &&
    ((pendingShare?.files.length ?? 0) > 0 ||
      (pendingShare?.texts.length ?? 0) > 0);

  const totalBytes =
    pendingShare?.files.reduce((acc, f) => acc + f.size, 0) ?? 0;

  return (
    <div className="relative flex-1 flex flex-col items-center justify-center ambient-glow border border-white/[0.07] rounded-2xl p-6 text-center overflow-hidden">
      {onOpenSidebarMobile && (
        <button
          type="button"
          onClick={onOpenSidebarMobile}
          className="md:hidden absolute top-4 left-4 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] text-xs text-slate-200 border border-white/[0.08]"
        >
          <Menu className="w-3.5 h-3.5" />
          设备列表
        </button>
      )}

      {status === 'pairing' ? (
        <div className="max-w-sm space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-violet-500/10 border border-violet-500/25 flex items-center justify-center mx-auto">
            <Loader2 className="w-7 h-7 text-violet-400 animate-spin" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold text-slate-100">
              正在建立点对点加密通道…
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              {pairingTargetLabel
                ? `正在与 ${pairingTargetLabel} 进行 WebRTC 握手与 ICE 候选交换`
                : '正在等待对端响应并交换 WebRTC 连接参数'}
            </p>
            {hasPendingShare && (
              <p className="text-[11px] text-emerald-300/90">
                通道就绪后将自动发送已导入的系统分享内容
              </p>
            )}
          </div>
          {onCancelPairing && (
            <button
              type="button"
              onClick={onCancelPairing}
              className="px-4 py-2 rounded-xl text-xs font-medium bg-white/[0.06] hover:bg-white/[0.1] text-slate-300 border border-white/[0.08] transition-colors cursor-pointer"
            >
              取消连接
            </button>
          )}
        </div>
      ) : hasPendingShare && pendingShare ? (
        <div className="w-full max-w-md rounded-2xl bg-[#10121d]/90 border border-violet-500/35 p-5 text-left space-y-4 shadow-2xl">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-violet-500/20 border border-violet-500/30 flex items-center justify-center text-violet-300 shrink-0">
                <FileUp className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  待投送的系统分享内容
                </h2>
                <p className="text-[11px] text-slate-400">
                  选择下方设备或扫码加入房间，连接后将自动发送
                </p>
              </div>
            </div>
            {onClearPendingShare && (
              <button
                type="button"
                onClick={onClearPendingShare}
                title="取消待发送内容"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="rounded-xl bg-[#0a0b12] border border-white/[0.06] p-3 space-y-1.5 text-xs">
            {pendingShare.files.length > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-slate-200 font-medium">
                  <span>{pendingShare.files.length} 个文件</span>
                  <span className="text-[11px] font-mono text-violet-300">
                    {formatBytes(totalBytes)}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 truncate">
                  {pendingShare.files
                    .slice(0, 3)
                    .map((f) => f.name)
                    .join('、')}
                  {pendingShare.files.length > 3
                    ? ` 等 ${pendingShare.files.length} 项`
                    : ''}
                </p>
              </div>
            )}
            {pendingShare.texts.length > 0 && (
              <p className="text-[11px] text-slate-300 line-clamp-2 break-all">
                文本：{pendingShare.texts.join(' / ')}
              </p>
            )}
          </div>

          {discoveredPeers.length > 0 && onConnectPeer ? (
            <div className="space-y-2">
              <p className="text-[11px] font-medium text-slate-400">
                点击附近设备立即发送：
              </p>
              <div className="max-h-44 overflow-y-auto space-y-1.5">
                {discoveredPeers.map((peer) => (
                  <button
                    key={peer.id}
                    type="button"
                    onClick={() => onConnectPeer(peer)}
                    className="w-full p-2.5 rounded-xl bg-[#151726] hover:bg-violet-600/20 border border-white/[0.07] hover:border-violet-500/40 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <DeviceIcon
                        type={peer.deviceType}
                        className="w-4 h-4 text-violet-300 shrink-0"
                      />
                      <div className="min-w-0 text-left">
                        <div className="text-xs font-medium text-slate-100 truncate">
                          {peer.name}
                        </div>
                        <div className="flex items-center gap-1.5 text-[10px] text-slate-500 font-mono">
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
                    <span className="text-[11px] font-medium text-violet-300 shrink-0">
                      连接并发送
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-[11px] text-slate-400">
              暂未发现同局域网在线设备，可通过房间码或扫码建立连接：
            </p>
          )}

          {onOpenRoomModal && (
            <button
              type="button"
              onClick={onOpenRoomModal}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#6741ff] to-[#6f47ff] hover:from-[#7451ff] hover:to-[#7e58ff] text-white text-xs font-medium transition-all cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>扫码 / 房间配对并发送</span>
            </button>
          )}
        </div>
      ) : (
        <div className="max-w-md space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-white/[0.03] border border-white/[0.05] flex items-center justify-center mx-auto">
            <MessageSquare className="w-7 h-7 text-slate-500/70 fill-slate-500/20" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-semibold text-slate-100 tracking-tight">
              准备好发送文件了吗？
            </h2>
            <p className="text-[13px] text-slate-400 leading-relaxed">
              请在左侧列表中选择一个设备进行连接，或者点击“创建专属传输房间”让对方扫码加入。
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
