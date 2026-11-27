import { Check, Copy, Link2, Loader2, WifiOff, X } from 'lucide-react';
import { useState } from 'react';
import { copyText } from '../lib/utils.ts';

interface ManualConnectModalProps {
  open: boolean;
  onClose: () => void;
  onConnectById: (targetIdOrRoom: string) => Promise<void>;
  onCreateOfflineOffer: () => Promise<string>;
  onAcceptOfflineOffer: (offerCode: string) => Promise<string>;
  onAcceptOfflineAnswer: (answerCode: string) => Promise<void>;
}

export function ManualConnectModal({
  open,
  onClose,
  onConnectById,
  onCreateOfflineOffer,
  onAcceptOfflineOffer,
  onAcceptOfflineAnswer,
}: ManualConnectModalProps) {
  const [tab, setTab] = useState<'id' | 'offline'>('id');
  const [targetInput, setTargetInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Offline SDP manual exchange states
  const [generatedOffer, setGeneratedOffer] = useState('');
  const [remoteOfferInput, setRemoteOfferInput] = useState('');
  const [generatedAnswer, setGeneratedAnswer] = useState('');
  const [remoteAnswerInput, setRemoteAnswerInput] = useState('');
  const [copiedOffer, setCopiedOffer] = useState(false);
  const [copiedAnswer, setCopiedAnswer] = useState(false);

  if (!open) return null;

  const handleSubmitId = async () => {
    const trimmed = targetInput.trim();
    if (!trimmed) return;
    setBusy(true);
    setError(null);
    try {
      await onConnectById(trimmed);
      setTargetInput('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '连接失败，请检查对端 ID');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateOffer = async () => {
    setBusy(true);
    setError(null);
    try {
      const code = await onCreateOfflineOffer();
      setGeneratedOffer(code);
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成连接码失败');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateAnswer = async () => {
    if (!remoteOfferInput.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const answerCode = await onAcceptOfflineOffer(remoteOfferInput);
      setGeneratedAnswer(answerCode);
    } catch (err) {
      setError(err instanceof Error ? err.message : '解析发起方连接码失败');
    } finally {
      setBusy(false);
    }
  };

  const handleFinishOffline = async () => {
    if (!remoteAnswerInput.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onAcceptOfflineAnswer(remoteAnswerInput);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '解析应答连接码失败');
    } finally {
      setBusy(false);
    }
  };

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
            <Link2 className="w-4 h-4 text-violet-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              手动连接对端设备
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

        {/* Tabs */}
        <div className="px-5 pt-4 flex gap-2">
          <button
            type="button"
            onClick={() => {
              setTab('id');
              setError(null);
            }}
            className={`flex-1 py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
              tab === 'id'
                ? 'bg-violet-600/20 border-violet-500/40 text-violet-200'
                : 'bg-white/[0.03] border-white/[0.06] text-slate-400 hover:text-slate-200'
            }`}
          >
            通过 ID / 房间码直连
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('offline');
              setError(null);
            }}
            className={`flex-1 py-2 rounded-xl text-xs font-medium border transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              tab === 'offline'
                ? 'bg-violet-600/20 border-violet-500/40 text-violet-200'
                : 'bg-white/[0.03] border-white/[0.06] text-slate-400 hover:text-slate-200'
            }`}
          >
            <WifiOff className="w-3.5 h-3.5" />
            <span>离线免服务器直连</span>
          </button>
        </div>

        <div className="p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {error}
            </div>
          )}

          {tab === 'id' ? (
            <div className="space-y-4">
              <div className="space-y-2">
                <label className="text-xs text-slate-300 block">
                  输入对方的本机标识 ID（完整 UUID 或前 8 位）或 6 位房间码：
                </label>
                <input
                  autoFocus
                  value={targetInput}
                  onChange={(e) => setTargetInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSubmitId();
                  }}
                  placeholder="例如 ccaeebde-b3b9-... 或 K7M9P2"
                  className="w-full bg-[#0a0b12] border border-white/[0.1] focus:border-violet-500/60 rounded-xl px-3.5 py-2.5 text-xs font-mono text-slate-100 outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs text-slate-300 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={busy || !targetInput.trim()}
                  onClick={() => void handleSubmitId()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-xs font-medium text-white cursor-pointer"
                >
                  {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>发起直连</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4 max-h-[65vh] overflow-y-auto pr-1">
              <p className="text-[11px] text-slate-400 leading-relaxed">
                适用于完全无外网的纯局域网/热点环境：双方通过微信/记事本/局域网文本互换两段连接码即可建立 WebRTC 直连。
              </p>

              {/* Initiator Flow */}
              <div className="p-3.5 rounded-xl bg-[#0a0b12] border border-white/[0.07] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-200">
                    方案 A：作为发起方
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleGenerateOffer()}
                    className="px-3 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-[11px] font-medium text-white cursor-pointer"
                  >
                    1. 生成连接码
                  </button>
                </div>

                {generatedOffer && (
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <textarea
                        readOnly
                        rows={2}
                        value={generatedOffer}
                        className="flex-1 bg-[#131522] border border-white/[0.08] rounded-lg p-2 text-[10px] font-mono text-slate-300 resize-none"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (await copyText(generatedOffer)) {
                            setCopiedOffer(true);
                            window.setTimeout(() => setCopiedOffer(false), 1500);
                          }
                        }}
                        className="px-2.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-slate-200 text-xs cursor-pointer"
                      >
                        {copiedOffer ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                    <div className="flex gap-2">
                      <input
                        value={remoteAnswerInput}
                        onChange={(e) => setRemoteAnswerInput(e.target.value)}
                        placeholder="2. 粘贴对方发回的应答码 (LD1:...)"
                        className="flex-1 bg-[#131522] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-slate-200 outline-none"
                      />
                      <button
                        type="button"
                        disabled={busy || !remoteAnswerInput.trim()}
                        onClick={() => void handleFinishOffline()}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-[11px] font-medium text-white cursor-pointer"
                      >
                        完成连接
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Responder Flow */}
              <div className="p-3.5 rounded-xl bg-[#0a0b12] border border-white/[0.07] space-y-2.5">
                <span className="text-xs font-medium text-slate-200 block">
                  方案 B：作为接收方
                </span>
                <div className="flex gap-2">
                  <input
                    value={remoteOfferInput}
                    onChange={(e) => setRemoteOfferInput(e.target.value)}
                    placeholder="1. 粘贴对方发来的发起连接码 (LD1:...)"
                    className="flex-1 bg-[#131522] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-slate-200 outline-none"
                  />
                  <button
                    type="button"
                    disabled={busy || !remoteOfferInput.trim()}
                    onClick={() => void handleGenerateAnswer()}
                    className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-[11px] font-medium text-white cursor-pointer"
                  >
                    生成应答码
                  </button>
                </div>

                {generatedAnswer && (
                  <div className="flex gap-2">
                    <textarea
                      readOnly
                      rows={2}
                      value={generatedAnswer}
                      className="flex-1 bg-[#131522] border border-white/[0.08] rounded-lg p-2 text-[10px] font-mono text-emerald-300 resize-none"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (await copyText(generatedAnswer)) {
                          setCopiedAnswer(true);
                          window.setTimeout(() => setCopiedAnswer(false), 1500);
                        }
                      }}
                      className="px-2.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-slate-200 text-xs cursor-pointer"
                    >
                      {copiedAnswer ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
