import {
  ArrowLeft,
  Download,
  ImagePlus,
  Menu,
  Paperclip,
  PhoneOff,
  Send,
  ShieldCheck,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import type {
  ChatMessage,
  ConnectedPeer,
  ConnectionStats,
} from '../types/chat.ts';
import { DeviceIcon } from './DeviceIcon.tsx';
import { MessageBubble } from './MessageBubble.tsx';

interface ChatPanelProps {
  peer: ConnectedPeer;
  stats: ConnectionStats;
  messages: ChatMessage[];
  autoDownload: boolean;
  onToggleAutoDownload: () => void;
  onSendText: (text: string) => void;
  onSendFiles: (files: FileList | File[]) => void;
  onCancelTransfer: (fileId: string) => void;
  onClearHistory: () => void;
  onDisconnect: () => void;
  onPreviewImage: (src: string, filename: string, rawFile?: File) => void;
  onOpenSidebarMobile: () => void;
}

export function ChatPanel({
  peer,
  stats,
  messages,
  autoDownload,
  onToggleAutoDownload,
  onSendText,
  onSendFiles,
  onCancelTransfer,
  onClearHistory,
  onDisconnect,
  onPreviewImage,
  onOpenSidebarMobile,
}: ChatPanelProps) {
  const [draft, setDraft] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = useRef(0);
  const endRef = useRef<HTMLDivElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSendText(trimmed);
    setDraft('');
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.files;
    if (items && items.length > 0) {
      e.preventDefault();
      onSendFiles(items);
    }
  };

  const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current += 1;
    if (e.dataTransfer?.types.includes('Files')) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragging(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      onSendFiles(e.dataTransfer.files);
    }
  };

  const routeLabel =
    stats.routeType === 'lan'
      ? 'P2P 局域网直连'
      : stats.routeType === 'relay'
        ? '中继加密连接'
        : 'WebRTC 加密直连';

  return (
    <section
      onDragEnter={handleDragEnter}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative flex-1 flex flex-col bg-[#0a0b12] border border-white/[0.07] rounded-2xl overflow-hidden min-h-0"
    >
      {/* Drag & Drop Overlay */}
      {isDragging && (
        <div className="absolute inset-0 z-30 bg-[#0d0e1a]/90 backdrop-blur-sm border-2 border-dashed border-violet-500 rounded-2xl flex flex-col items-center justify-center gap-3 pointer-events-none">
          <div className="w-16 h-16 rounded-2xl bg-violet-500/20 flex items-center justify-center text-violet-300">
            <UploadCloud className="w-8 h-8" />
          </div>
          <p className="text-base font-semibold text-white">
            释放文件，立即点对点发送
          </p>
          <p className="text-xs text-slate-400">
            支持任意大文件、图片、视频，不经过服务器中转
          </p>
        </div>
      )}

      {/* Header */}
      <header className="px-4 sm:px-5 py-3.5 border-b border-white/[0.06] bg-[#0e1019]/80 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenSidebarMobile}
            className="md:hidden p-1.5 rounded-lg bg-white/[0.05] text-slate-300"
            title="设备列表"
          >
            <Menu className="w-4 h-4" />
          </button>

          <div className="w-9 h-9 rounded-xl bg-violet-500/15 border border-violet-500/30 flex items-center justify-center text-violet-300 shrink-0">
            <DeviceIcon type={peer.deviceType} className="w-4 h-4" />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-100 truncate">
                {peer.name}
              </h2>
              <span className="hidden sm:inline-block text-[10px] font-mono text-slate-500">
                #{peer.id.slice(0, 8)}
              </span>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-emerald-400">
              <span className="inline-flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                {routeLabel}
              </span>
              {stats.rttMs !== null && (
                <span className="text-slate-500 font-mono">
                  {stats.rttMs} ms
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleAutoDownload}
            title="收到文件后自动触发浏览器下载"
            className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer ${
              autoDownload
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-white/[0.04] border-white/[0.08] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>自动保存</span>
          </button>

          <button
            type="button"
            onClick={onClearHistory}
            title="清空当前对话记录"
            className="p-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-slate-400 hover:text-slate-200 border border-white/[0.07] transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onDisconnect}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 text-xs font-medium transition-colors cursor-pointer"
          >
            <PhoneOff className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">断开</span>
          </button>
        </div>
      </header>

      {/* Messages Timeline */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-3">
        <div className="flex justify-center mb-3">
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/[0.07] border border-emerald-500/20 text-[11px] text-emerald-300/90">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>
              WebRTC DTLS 端到端加密通道已建立，支持文字、图片、视频及任意大文件直传
            </span>
          </div>
        </div>

        {messages.length === 0 ? (
          <div className="h-[55%] flex flex-col items-center justify-center text-center text-slate-500 space-y-2">
            <ArrowLeft className="w-5 h-5 opacity-40 hidden" />
            <p className="text-xs">现在可以发送文字消息，或直接拖拽文件到此窗口</p>
            <p className="text-[11px] text-slate-600">
              提示：支持 Ctrl+V 直接粘贴截图发送
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <MessageBubble
              key={msg.id}
              message={msg}
              onCancelTransfer={onCancelTransfer}
              onPreviewImage={onPreviewImage}
            />
          ))
        )}
        <div ref={endRef} />
      </div>

      {/* Composer */}
      <div className="p-3 sm:p-4 border-t border-white/[0.06] bg-[#0d0f18]">
        <input
          ref={mediaInputRef}
          type="file"
          accept="image/*,video/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onSendFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onSendFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />

        <div className="flex items-end gap-2 bg-[#131522] border border-white/[0.08] focus-within:border-violet-500/50 rounded-2xl p-2 transition-colors">
          <div className="flex items-center gap-1 pb-0.5">
            <button
              type="button"
              onClick={() => mediaInputRef.current?.click()}
              title="发送图片或视频"
              className="p-2 rounded-xl text-slate-400 hover:text-violet-300 hover:bg-white/[0.05] transition-colors cursor-pointer"
            >
              <ImagePlus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="发送任意文件"
              className="p-2 rounded-xl text-slate-400 hover:text-violet-300 hover:bg-white/[0.05] transition-colors cursor-pointer"
            >
              <Paperclip className="w-4 h-4" />
            </button>
          </div>

          <textarea
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder="输入文字消息、粘贴截图 (Ctrl+V) 或拖拽文件到这里…"
            className="flex-1 bg-transparent text-sm text-slate-100 placeholder:text-slate-500 resize-none outline-none py-2 px-1 max-h-32 leading-relaxed"
          />

          <button
            type="button"
            disabled={!draft.trim()}
            onClick={handleSend}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#6741ff] to-[#6f47ff] hover:from-[#7451ff] hover:to-[#7e58ff] disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-medium transition-all cursor-pointer shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">发送</span>
          </button>
        </div>
      </div>
    </section>
  );
}
