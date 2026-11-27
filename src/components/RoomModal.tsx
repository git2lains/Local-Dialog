import { Check, Copy, Loader2, LogOut, QrCode, RefreshCw, X } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { copyText } from '../lib/utils.ts';

interface RoomModalProps {
  open: boolean;
  roomId: string;
  roomPeerCount: number;
  onClose: () => void;
  onRegenerateRoom: () => void;
  onJoinRoomCode: (code: string) => void;
  onLeaveRoom: () => void;
}

export function RoomModal({
  open,
  roomId,
  roomPeerCount,
  onClose,
  onRegenerateRoom,
  onJoinRoomCode,
  onLeaveRoom,
}: RoomModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [joinInput, setJoinInput] = useState('');

  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?room=${encodeURIComponent(roomId)}`
      : `/?room=${roomId}`;

  useEffect(() => {
    if (!open || !roomId) return;
    let active = true;
    void QRCode.toDataURL(shareUrl, {
      width: 240,
      margin: 2,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    }).then((url) => {
      if (active) setQrDataUrl(url);
    });
    return () => {
      active = false;
    };
  }, [open, roomId, shareUrl]);

  if (!open) return null;

  const handleCopyUrl = async () => {
    if (await copyText(shareUrl)) {
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    }
  };

  const handleCopyCode = async () => {
    if (await copyText(roomId)) {
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    }
  };

  const handleJoin = () => {
    const cleaned = joinInput.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!cleaned) return;
    onJoinRoomCode(cleaned);
    setJoinInput('');
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-[#10121c] border border-white/10 shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <QrCode className="w-4 h-4 text-violet-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              专属传输房间
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          <div className="flex flex-col items-center text-center space-y-3">
            <div className="p-3 rounded-2xl bg-white shadow-lg">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`房间 ${roomId} 二维码`}
                  className="w-44 h-44 block"
                />
              ) : (
                <div className="w-44 h-44 flex items-center justify-center text-slate-400">
                  <Loader2 className="w-6 h-6 animate-spin" />
                </div>
              )}
            </div>

            <div className="space-y-1">
              <p className="text-xs text-slate-400">
                用另一台设备扫码或打开链接即可自动配对直连
              </p>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-violet-500/10 border border-violet-500/25 text-xs">
                <span className="text-slate-400">房间码</span>
                <span className="font-mono font-bold tracking-widest text-violet-300">
                  {roomId}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyCode()}
                  className="text-slate-400 hover:text-white cursor-pointer"
                  title="复制房间码"
                >
                  {copiedCode ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div className="text-[11px] text-emerald-400/90 flex items-center gap-1.5">
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>
                {roomPeerCount > 0
                  ? `房间内已发现 ${roomPeerCount} 台设备，正在建立连接…`
                  : '等待对方扫码或输入房间码加入…'}
              </span>
            </div>
          </div>

          {/* Share URL Copy */}
          <div className="flex items-center gap-2 bg-[#0a0b12] border border-white/[0.08] rounded-xl p-2">
            <input
              readOnly
              value={shareUrl}
              className="flex-1 bg-transparent text-xs font-mono text-slate-300 px-2 outline-none truncate"
            />
            <button
              type="button"
              onClick={() => void handleCopyUrl()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium shrink-0 cursor-pointer"
            >
              {copiedUrl ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>已复制</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>复制链接</span>
                </>
              )}
            </button>
          </div>

          {/* Join another room */}
          <div className="pt-3 border-t border-white/[0.06] space-y-2">
            <label className="text-xs text-slate-400 block">
              或输入对方的 6 位房间码加入：
            </label>
            <div className="flex gap-2">
              <input
                value={joinInput}
                onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleJoin();
                }}
                placeholder="例如 K7M9P2"
                className="flex-1 bg-[#0a0b12] border border-white/[0.08] focus:border-violet-500/50 rounded-xl px-3 py-2 text-xs font-mono text-slate-100 uppercase outline-none"
              />
              <button
                type="button"
                disabled={!joinInput.trim()}
                onClick={handleJoin}
                className="px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-40 text-xs font-medium text-slate-100 cursor-pointer"
              >
                加入
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={onRegenerateRoom}
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>更换新房间码</span>
            </button>
            <button
              type="button"
              onClick={onLeaveRoom}
              className="inline-flex items-center gap-1.5 text-xs text-rose-400 hover:text-rose-300 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>退出房间</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
