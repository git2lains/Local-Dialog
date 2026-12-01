import {
  Check,
  Copy,
  Download,
  File as FileIcon,
  FileArchive,
  FileAudio,
  FileCode,
  FileText,
  Film,
  Image as ImageIcon,
  Share2,
  X,
} from 'lucide-react';
import { Fragment, useState } from 'react';
import type { ChatMessage } from '../types/chat.ts';
import {
  canSystemShareFile,
  canSystemShareText,
  shareFileViaSystem,
  shareTextViaSystem,
} from '../lib/shareTarget.ts';
import {
  copyText,
  formatBytes,
  formatSpeed,
  formatTime,
  triggerDownload,
} from '../lib/utils.ts';

interface MessageBubbleProps {
  message: ChatMessage;
  onCancelTransfer: (fileId: string) => void;
  onPreviewImage: (src: string, filename: string, rawFile?: File) => void;
}

function getFileIcon(name: string, category: string) {
  if (category === 'image') return ImageIcon;
  if (category === 'video') return Film;
  if (category === 'audio') return FileAudio;
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2'].includes(ext)) return FileArchive;
  if (['ts', 'tsx', 'js', 'jsx', 'py', 'go', 'rs', 'json', 'html', 'css', 'md'].includes(ext)) {
    return FileCode;
  }
  if (['txt', 'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'].includes(ext)) {
    return FileText;
  }
  return FileIcon;
}

function renderTextWithLinks(text: string) {
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  const parts = text.split(urlRegex);
  return parts.map((part, idx) => {
    if (/^https?:\/\/[^\s]+$/.test(part)) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className="underline decoration-white/40 hover:decoration-white break-all"
        >
          {part}
        </a>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

export function MessageBubble({
  message,
  onCancelTransfer,
  onPreviewImage,
}: MessageBubbleProps) {
  const [copied, setCopied] = useState(false);

  if (message.kind === 'system') {
    return (
      <div className="flex justify-center my-2">
        <span className="px-3 py-1 rounded-full bg-white/[0.04] border border-white/[0.06] text-[11px] text-slate-400">
          {message.text}
        </span>
      </div>
    );
  }

  const isSelf = message.sender === 'self';

  const handleCopyText = async () => {
    if (!message.text) return;
    const ok = await copyText(message.text);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    }
  };

  if (message.kind === 'text') {
    return (
      <div className={`flex ${isSelf ? 'justify-end' : 'justify-start'} group`}>
        <div
          className={`max-w-[78%] sm:max-w-[68%] rounded-2xl px-4 py-2.5 shadow-sm relative ${
            isSelf
              ? 'bg-gradient-to-br from-[#6842ff] to-[#5633e6] text-white rounded-br-sm'
              : 'bg-[#151724] border border-white/[0.08] text-slate-100 rounded-bl-sm'
          }`}
        >
          <p className="text-[13.5px] leading-relaxed whitespace-pre-wrap break-words">
            {renderTextWithLinks(message.text ?? '')}
          </p>
          <div
            className={`flex items-center justify-end gap-2 mt-1 text-[10px] ${
              isSelf ? 'text-white/70' : 'text-slate-500'
            }`}
          >
            {canSystemShareText() && message.text && (
              <button
                type="button"
                onClick={() => void shareTextViaSystem(message.text ?? '')}
                className="opacity-70 hover:opacity-100 inline-flex items-center gap-1 cursor-pointer"
                title="系统分享 / 隔空投送"
              >
                <Share2 className="w-3 h-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleCopyText()}
              className="opacity-70 hover:opacity-100 inline-flex items-center gap-1 cursor-pointer"
              title="复制消息"
            >
              {copied ? (
                <Check className="w-3 h-3 text-emerald-300" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
            </button>
            <span>{formatTime(message.timestamp)}</span>
          </div>
        </div>
      </div>
    );
  }

  const file = message.file;
  if (!file) return null;

  const Icon = getFileIcon(file.name, file.category);
  const isTransferring = file.status === 'transferring';
  const isCompleted = file.status === 'completed';
  const isCancelled = file.status === 'cancelled';
  const isError = file.status === 'error';

  return (
    <div className={`flex ${isSelf ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`w-full max-w-[340px] sm:max-w-[390px] rounded-2xl overflow-hidden border ${
          isSelf
            ? 'bg-[#1a1833] border-violet-500/35 rounded-br-sm'
            : 'bg-[#131522] border-white/[0.08] rounded-bl-sm'
        }`}
      >
        {/* Rich Media Preview */}
        {file.category === 'image' && file.objectUrl && (
          <div className="relative bg-black/40">
            <img
              src={file.objectUrl}
              alt={file.name}
              onClick={() =>
                onPreviewImage(file.objectUrl!, file.name, file.rawFile)
              }
              className="w-full max-h-64 object-cover cursor-zoom-in hover:opacity-95 transition-opacity"
            />
          </div>
        )}

        {file.category === 'video' && file.objectUrl && (isCompleted || isSelf) && (
          <div className="bg-black">
            <video
              src={file.objectUrl}
              controls
              playsInline
              preload="metadata"
              className="w-full max-h-64"
            />
          </div>
        )}

        {file.category === 'audio' && file.objectUrl && (isCompleted || isSelf) && (
          <div className="px-3.5 pt-3">
            <audio src={file.objectUrl} controls className="w-full h-9" />
          </div>
        )}

        {/* File Metadata + Progress + Actions */}
        <div className="p-3.5 space-y-2.5">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                isSelf
                  ? 'bg-violet-500/20 text-violet-300'
                  : 'bg-white/[0.06] text-slate-300'
              }`}
            >
              <Icon className="w-5 h-5" />
            </div>

            <div className="min-w-0 flex-1">
              <div
                title={file.name}
                className="text-xs font-medium text-slate-100 truncate"
              >
                {file.name}
              </div>
              <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-slate-400 mt-0.5">
                <span>{formatBytes(file.size)}</span>
                {isTransferring && (
                  <>
                    <span>·</span>
                    <span className="text-violet-300 font-mono">
                      {file.progress}%
                    </span>
                    {file.speedBps > 0 && (
                      <span className="text-emerald-300 font-mono">
                        {formatSpeed(file.speedBps)}
                      </span>
                    )}
                  </>
                )}
                {isCompleted && (
                  <span className="text-emerald-400">
                    · {isSelf ? '已发送' : '已接收'}
                  </span>
                )}
                {isCancelled && <span className="text-amber-400">· 已取消</span>}
                {isError && (
                  <span className="text-rose-400">
                    · {file.error ?? '传输失败'}
                  </span>
                )}
              </div>
            </div>

            {isTransferring && (
              <button
                type="button"
                onClick={() => onCancelTransfer(file.fileId)}
                title="取消传输"
                className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}

            {isCompleted && file.objectUrl && (
              <div className="flex items-center gap-1.5 shrink-0">
                {file.rawFile && canSystemShareFile(file.rawFile) && (
                  <button
                    type="button"
                    onClick={() => void shareFileViaSystem(file.rawFile!)}
                    title="调起系统分享（隔空投送 / 快传 / 存入相册）"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-slate-100 text-[11px] font-medium transition-colors cursor-pointer"
                  >
                    <Share2 className="w-3 h-3" />
                    <span>分享</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => triggerDownload(file.objectUrl!, file.name)}
                  title="下载文件"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-600/90 hover:bg-violet-500 text-white text-[11px] font-medium transition-colors cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>下载</span>
                </button>
              </div>
            )}
          </div>

          {isTransferring && (
            <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#6842ff] to-emerald-400 transition-all duration-150"
                style={{ width: `${Math.max(3, file.progress)}%` }}
              />
            </div>
          )}

          <div className="flex items-center justify-end text-[10px] text-slate-500">
            <span>{formatTime(message.timestamp)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
