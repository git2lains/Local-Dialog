import {
  CheckCircle2,
  Download,
  Share2,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import type { PwaPlatformHint } from '../lib/pwaInstall.ts';

interface SystemShareModalProps {
  open: boolean;
  isStandalone: boolean;
  canPromptInstall: boolean;
  platformHint: PwaPlatformHint;
  onInstall: () => Promise<boolean>;
  onClose: () => void;
}

export function SystemShareModal({
  open,
  isStandalone,
  canPromptInstall,
  platformHint,
  onInstall,
  onClose,
}: SystemShareModalProps) {
  if (!open) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl bg-[#10121c] border border-white/10 shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 text-violet-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              接入系统原生分享 / 快传面板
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

        <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          {/* Status / One-Click Install */}
          {isStandalone ? (
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="text-xs font-medium text-emerald-300">
                  已作为独立应用安装，系统分享面板已就绪
                </p>
                <p className="text-[11px] text-emerald-200/75 leading-relaxed">
                  现在可在手机相册、文件管理器点击系统「分享」直接选择 Local Dialog，也可在收到文件后点击气泡「分享」调起隔空投送或存入相册。
                </p>
              </div>
            </div>
          ) : canPromptInstall ? (
            <div className="p-4 rounded-xl bg-violet-500/10 border border-violet-500/30 space-y-3">
              <div className="flex items-start gap-2.5">
                <Sparkles className="w-4 h-4 text-violet-300 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-xs font-medium text-slate-100">
                    一键安装到系统即可启用原生分享菜单
                  </p>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    零侵入纯 Web 应用，无需下载安装包或改动服务器。安装后即可与微信、小米/OPPO 互传并列出现在系统分享面板中。
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void onInstall()}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#6741ff] to-[#6f47ff] hover:from-[#724eff] hover:to-[#7c56ff] text-white text-xs font-medium shadow-lg shadow-violet-600/20 transition-all cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>一键安装到系统（激活系统分享菜单）</span>
              </button>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.07] text-[11px] text-slate-300 leading-relaxed">
              将本站安装为系统应用（添加到主屏幕）后，即可解锁离线应用外壳与系统原生分享菜单联动。
            </div>
          )}

          {/* Platform Guides */}
          <div className="space-y-3">
            <div
              className={`p-3.5 rounded-xl border space-y-1.5 ${
                platformHint === 'android' || platformHint === 'desktop'
                  ? 'bg-[#141624] border-violet-500/30'
                  : 'bg-[#12131d] border-white/[0.07]'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-medium text-slate-100">
                <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
                <span>Android（小米 / OPPO / vivo）与桌面 Chrome / Edge</span>
              </div>
              <ol className="text-[11px] text-slate-400 space-y-1 list-decimal list-inside leading-relaxed">
                <li>
                  点击上方「一键安装」，或在浏览器菜单中选择「安装应用 / 添加到主屏幕」（Android 需 Chrome / Edge 生成系统应用）。
                </li>
                <li>
                  之后在系统相册、文件管理器选中照片、视频或文件点「分享」，即可像系统互传一样直接点击 <strong className="text-slate-200">Local Dialog</strong> 自动投送。
                </li>
              </ol>
            </div>

            <div
              className={`p-3.5 rounded-xl border space-y-1.5 ${
                platformHint === 'ios'
                  ? 'bg-[#141624] border-violet-500/30'
                  : 'bg-[#12131d] border-white/[0.07]'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-medium text-slate-100">
                <Share2 className="w-3.5 h-3.5 text-sky-400" />
                <span>iPhone / iPad（AirDrop 隔空投送与存入相册）</span>
              </div>
              <ol className="text-[11px] text-slate-400 space-y-1 list-decimal list-inside leading-relaxed">
                <li>
                  在 Safari 点击底部「分享」图标 →「添加到主屏幕」，获得独立全屏体验与离线缓存。
                </li>
                <li>
                  收到电脑传来的照片、视频或文件后，点击气泡或大图中的「分享」按钮，即可直接调起系统面板选择「存储图像」或「隔空投送 (AirDrop)」。
                </li>
              </ol>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
