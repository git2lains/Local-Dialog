import { Loader2, MessageSquare, Menu } from 'lucide-react';
import type { ConnectionStatus } from '../types/chat.ts';

interface EmptyStateProps {
  status: ConnectionStatus;
  pairingTargetLabel?: string | null;
  onCancelPairing?: () => void;
  onOpenSidebarMobile?: () => void;
}

export function EmptyState({
  status,
  pairingTargetLabel,
  onCancelPairing,
  onOpenSidebarMobile,
}: EmptyStateProps) {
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
