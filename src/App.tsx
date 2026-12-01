import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PeerInfo, SignalEnvelope } from '../shared/types.ts';
import type {
  ChatMessage,
  ConnectedPeer,
  ConnectionStats,
  ConnectionStatus,
  PendingShareBatch,
} from './types/chat.ts';
import { usePwaInstall } from './lib/pwaInstall.ts';
import {
  consumeIncomingShares,
  consumeUrlShareFallback,
} from './lib/shareTarget.ts';
import { SignalingClient } from './lib/signalingClient.ts';
import {
  detectDeviceProfile,
  generateRoomCode,
  generateUUID,
} from './lib/utils.ts';
import { P2PSession } from './lib/webrtc.ts';
import { ChatPanel } from './components/ChatPanel.tsx';
import { EmptyState } from './components/EmptyState.tsx';
import { ImageLightbox } from './components/ImageLightbox.tsx';
import { ManualConnectModal } from './components/ManualConnectModal.tsx';
import { RoomModal } from './components/RoomModal.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { SystemShareModal } from './components/SystemShareModal.tsx';

const PEER_ID_STORAGE_KEY = 'local_dialog_peer_id_v1';
const DEVICE_NAME_STORAGE_KEY = 'local_dialog_device_name_v1';

function getOrCreatePeerId(): string {
  try {
    const existing = window.sessionStorage.getItem(PEER_ID_STORAGE_KEY);
    if (existing) return existing;
    const created = generateUUID();
    window.sessionStorage.setItem(PEER_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return generateUUID();
  }
}

function getInitialDeviceProfile() {
  const detected = detectDeviceProfile();
  try {
    const savedName = window.localStorage.getItem(DEVICE_NAME_STORAGE_KEY);
    return {
      name: savedName?.trim() || detected.name,
      deviceType: detected.deviceType,
    };
  } catch {
    return detected;
  }
}

export default function App() {
  const [peerId] = useState<string>(() => getOrCreatePeerId());
  const [profile, setProfile] = useState(() => getInitialDeviceProfile());

  const [status, setStatus] = useState<ConnectionStatus>('idle');
  const [serverOnline, setServerOnline] = useState(true);
  const [lanPeers, setLanPeers] = useState<PeerInfo[]>([]);
  const [roomPeers, setRoomPeers] = useState<PeerInfo[]>([]);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const room = params.get('room')?.trim().toUpperCase();
    return room || null;
  });

  const [connectedPeer, setConnectedPeer] = useState<ConnectedPeer | null>(null);
  const [pairingPeer, setPairingPeer] = useState<ConnectedPeer | null>(null);
  const [stats, setStats] = useState<ConnectionStats>({
    routeType: 'unknown',
    rttMs: null,
  });

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pendingShare, setPendingShare] = useState<PendingShareBatch | null>(
    null,
  );
  const [autoDownload, setAutoDownload] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [systemShareModalOpen, setSystemShareModalOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{
    src: string;
    filename: string;
    rawFile?: File;
  } | null>(null);

  const { isStandalone, canPromptInstall, platformHint, promptInstall } =
    usePwaInstall();

  const signalingRef = useRef<SignalingClient | null>(null);
  const sessionRef = useRef<P2PSession | null>(null);
  const targetPeerIdRef = useRef<string | null>(null);
  const statusRef = useRef<ConnectionStatus>('idle');
  const autoDownloadRef = useRef(autoDownload);
  const autoPairedRoomRef = useRef<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  statusRef.current = status;
  autoDownloadRef.current = autoDownload;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const sendSharedBatch = useCallback((batch: PendingShareBatch) => {
    const session = sessionRef.current;
    if (!session) return false;
    for (const text of batch.texts) {
      session.sendText(text);
    }
    if (batch.files.length > 0) {
      session.sendFiles(batch.files);
    }
    return true;
  }, []);

  const ingestSharedBatch = useCallback(
    (batch: PendingShareBatch) => {
      if (batch.texts.length === 0 && batch.files.length === 0) return;

      if (statusRef.current === 'connected' && sessionRef.current) {
        sendSharedBatch(batch);
        const parts: string[] = [];
        if (batch.files.length > 0) parts.push(`${batch.files.length} 个文件`);
        if (batch.texts.length > 0) parts.push(`${batch.texts.length} 条文本`);
        showToast(`已通过系统分享发送 ${parts.join('和')}`);
        return;
      }

      setPendingShare((prev) => ({
        texts: [...(prev?.texts ?? []), ...batch.texts],
        files: [...(prev?.files ?? []), ...batch.files],
      }));
      showToast('已导入系统分享内容，连接设备后将自动发送');
    },
    [sendSharedBatch, showToast],
  );

  // Consume incoming Web Share Target payloads on launch, SW message, or launchQueue
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.get('share-target') === 'error') {
      showToast('读取系统分享内容失败，请重试');
    }

    const urlFallback = consumeUrlShareFallback();
    if (urlFallback) {
      ingestSharedBatch(urlFallback);
    }

    const pullIndexedDbShares = () => {
      void consumeIncomingShares().then((batch) => {
        if (batch.texts.length > 0 || batch.files.length > 0) {
          ingestSharedBatch(batch);
        }
      });
    };

    pullIndexedDbShares();

    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string } | null;
      if (data?.type === 'LOCAL_DIALOG_SHARE_READY') {
        pullIndexedDbShares();
      }
    };

    const sw = 'serviceWorker' in navigator ? navigator.serviceWorker : null;
    sw?.addEventListener('message', onSwMessage);

    const winWithLaunch = window as Window & {
      launchQueue?: {
        setConsumer: (
          cb: (params: {
            files?: Array<{ getFile?: () => Promise<File> }>;
          }) => void,
        ) => void;
      };
    };

    winWithLaunch.launchQueue?.setConsumer((params) => {
      if (params?.files && params.files.length > 0) {
        void Promise.all(
          params.files
            .filter((h) => typeof h?.getFile === 'function')
            .map((h) => h.getFile!()),
        )
          .then((files) => {
            if (files.length > 0) {
              ingestSharedBatch({ texts: [], files });
            }
          })
          .catch(() => {
            // Ignore file handle errors
          });
      }
      pullIndexedDbShares();
    });

    return () => {
      sw?.removeEventListener('message', onSwMessage);
    };
  }, [ingestSharedBatch, showToast]);

  // Auto-dispatch pending shared content once P2P connection becomes active
  useEffect(() => {
    if (status !== 'connected' || !pendingShare || !sessionRef.current) {
      return;
    }
    const batch = pendingShare;
    setPendingShare(null);
    sendSharedBatch(batch);
    showToast('连接成功，正在自动发送系统分享内容');
  }, [pendingShare, sendSharedBatch, showToast, status]);

  const revokeMessageUrls = useCallback((list: ChatMessage[]) => {
    for (const m of list) {
      if (m.file?.objectUrl) {
        URL.revokeObjectURL(m.file.objectUrl);
      }
    }
  }, []);

  const teardownSession = useCallback((nextStatus: ConnectionStatus = 'idle') => {
    if (sessionRef.current) {
      sessionRef.current.close();
      sessionRef.current = null;
    }
    targetPeerIdRef.current = null;
    setPairingPeer(null);
    setConnectedPeer(null);
    setStats({ routeType: 'unknown', rttMs: null });
    setStatus(nextStatus);
    signalingRef.current?.setFastMode(false);
  }, []);

  const createSession = useCallback(
    (remoteId: string | null, remoteHint: ConnectedPeer | null) => {
      if (sessionRef.current) {
        sessionRef.current.close();
      }
      targetPeerIdRef.current = remoteId;
      if (remoteHint) {
        setPairingPeer(remoteHint);
      }

      const session = new P2PSession(
        {
          peerId,
          name: profile.name,
          deviceType: profile.deviceType,
        },
        {
          onIceCandidate: (candidate) => {
            const target = targetPeerIdRef.current;
            if (!target) return;
            void signalingRef.current?.sendSignal(target, 'candidate', candidate).catch(() => {
              // Ignore late trickle failure
            });
          },
          onConnected: () => {
            setStatus('connected');
            setRoomModalOpen(false);
            setManualModalOpen(false);
            setMobileSidebarOpen(false);
            signalingRef.current?.setFastMode(false);
            setConnectedPeer((prev) => prev ?? remoteHint ?? {
              id: targetPeerIdRef.current ?? 'peer',
              name: '对端设备',
              deviceType: 'desktop',
            });
            setPairingPeer(null);
          },
          onDisconnected: (reason) => {
            setMessages((prev) => [
              ...prev,
              {
                id: generateUUID(),
                sender: 'system',
                kind: 'system',
                text: reason || '连接已断开',
                timestamp: Date.now(),
              },
            ]);
            teardownSession('idle');
          },
          onPeerProfile: (peer) => {
            targetPeerIdRef.current = peer.id;
            setConnectedPeer(peer);
          },
          onMessageAdd: (msg) => {
            setMessages((prev) => [...prev, msg]);
          },
          onMessageUpdate: (messageId, updater) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === messageId ? updater(m) : m)),
            );
          },
          onStatsUpdate: (nextStats) => {
            setStats(nextStats);
          },
          shouldAutoDownload: () => autoDownloadRef.current,
        },
      );

      sessionRef.current = session;
      return session;
    },
    [peerId, profile.deviceType, profile.name, teardownSession],
  );

  const connectToPeer = useCallback(
    async (targetIdOrRoom: string, hint?: ConnectedPeer) => {
      if (statusRef.current === 'connected') {
        teardownSession('idle');
      }
      setStatus('pairing');
      signalingRef.current?.setFastMode(true);

      const peerHint: ConnectedPeer = hint ?? {
        id: targetIdOrRoom,
        name: `设备 ${targetIdOrRoom.slice(0, 8)}`,
        deviceType: 'desktop',
      };
      const session = createSession(targetIdOrRoom, peerHint);

      try {
        const offer = await session.createInitiatorOffer();
        await signalingRef.current?.sendSignal(targetIdOrRoom, 'offer', offer);
      } catch (err) {
        teardownSession('idle');
        const message = err instanceof Error ? err.message : '发起连接失败';
        showToast(message);
        throw err instanceof Error ? err : new Error(message);
      }
    },
    [createSession, showToast, teardownSession],
  );

  const handleIncomingSignal = useCallback(
    async (signal: SignalEnvelope) => {
      if (signal.from === peerId) return;

      const senderHint: ConnectedPeer = {
        id: signal.from,
        name: signal.fromName,
        deviceType: signal.fromDeviceType,
      };

      if (signal.type === 'offer') {
        // Glare resolution: if we are already pairing with the same peer,
        // the peer with lexicographically smaller ID wins as initiator.
        if (
          statusRef.current === 'pairing' &&
          targetPeerIdRef.current === signal.from &&
          peerId < signal.from
        ) {
          return;
        }
        if (statusRef.current === 'connected') {
          return;
        }

        setStatus('pairing');
        signalingRef.current?.setFastMode(true);
        const session = createSession(signal.from, senderHint);
        try {
          const answer = await session.acceptOfferAndCreateAnswer(
            signal.payload as RTCSessionDescriptionInit,
          );
          await signalingRef.current?.sendSignal(signal.from, 'answer', answer);
        } catch {
          teardownSession('idle');
          showToast('响应对端连接请求失败');
        }
        return;
      }

      if (signal.type === 'answer') {
        if (!sessionRef.current) return;
        targetPeerIdRef.current = signal.from;
        setConnectedPeer((prev) => prev ?? senderHint);
        try {
          await sessionRef.current.acceptAnswer(
            signal.payload as RTCSessionDescriptionInit,
          );
        } catch {
          teardownSession('idle');
          showToast('完成 WebRTC 握手失败');
        }
        return;
      }

      if (signal.type === 'candidate') {
        if (sessionRef.current && targetPeerIdRef.current === signal.from) {
          await sessionRef.current.addIceCandidate(
            signal.payload as RTCIceCandidateInit,
          );
        }
      }
    },
    [createSession, peerId, showToast, teardownSession],
  );

  const handleIncomingSignalRef = useRef(handleIncomingSignal);
  handleIncomingSignalRef.current = handleIncomingSignal;

  useEffect(() => {
    const client = new SignalingClient({
      peerId,
      name: profile.name,
      deviceType: profile.deviceType,
      roomId: activeRoomId,
      onPeersUpdated: (lan, room) => {
        setLanPeers(lan);
        setRoomPeers(room);
      },
      onSignal: (sig) => {
        void handleIncomingSignalRef.current(sig);
      },
      onServerStatus: (online) => {
        setServerOnline(online);
      },
    });

    signalingRef.current = client;
    client.start();

    const onUnload = () => client.stop();
    window.addEventListener('beforeunload', onUnload);

    return () => {
      window.removeEventListener('beforeunload', onUnload);
      client.stop();
      signalingRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peerId]);

  useEffect(() => {
    signalingRef.current?.updateIdentity(profile.name, activeRoomId);
  }, [profile.name, activeRoomId]);

  // Auto-pair when two peers are in the same专属房间:
  // Deterministic tie-breaker: the peer with the larger peerId initiates the offer.
  useEffect(() => {
    if (
      !activeRoomId ||
      status !== 'idle' ||
      roomPeers.length === 0 ||
      autoPairedRoomRef.current === `${activeRoomId}:${roomPeers[0].id}`
    ) {
      return;
    }

    const target = roomPeers[0];
    if (peerId > target.id) {
      autoPairedRoomRef.current = `${activeRoomId}:${target.id}`;
      void connectToPeer(target.id, {
        id: target.id,
        name: target.name,
        deviceType: target.deviceType,
      });
    }
  }, [activeRoomId, connectToPeer, peerId, roomPeers, status]);

  const discoveredPeers = useMemo(() => {
    const map = new Map<string, PeerInfo>();
    for (const p of lanPeers) map.set(p.id, p);
    for (const p of roomPeers) {
      if (!map.has(p.id)) map.set(p.id, p);
    }
    return Array.from(map.values());
  }, [lanPeers, roomPeers]);

  const handleRenameDevice = (nextName: string) => {
    setProfile((prev) => ({ ...prev, name: nextName }));
    try {
      window.localStorage.setItem(DEVICE_NAME_STORAGE_KEY, nextName);
    } catch {
      // Ignore storage error
    }
  };

  const handleOpenRoomModal = () => {
    if (!activeRoomId) {
      const code = generateRoomCode(6);
      autoPairedRoomRef.current = null;
      setActiveRoomId(code);
    }
    setRoomModalOpen(true);
  };

  const handleJoinRoomCode = (code: string) => {
    autoPairedRoomRef.current = null;
    setActiveRoomId(code);
    showToast(`已加入房间 ${code}，正在等待对端…`);
  };

  const handleLeaveRoom = () => {
    autoPairedRoomRef.current = null;
    setActiveRoomId(null);
    setRoomModalOpen(false);
    if (window.location.search.includes('room=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  const handleDisconnect = () => {
    teardownSession('idle');
    showToast('已断开 P2P 连接');
  };

  const handleClearHistory = () => {
    revokeMessageUrls(messages);
    setMessages([]);
  };

  // Offline manual SDP wizard handlers
  const handleCreateOfflineOffer = async () => {
    setStatus('pairing');
    const session = createSession(null, {
      id: 'offline-peer',
      name: '离线直连设备',
      deviceType: 'desktop',
    });
    return session.createManualOfferCode();
  };

  const handleAcceptOfflineOffer = async (offerCode: string) => {
    setStatus('pairing');
    const session = createSession(null, null);
    const { answerCode, peer } =
      await session.acceptManualOfferAndCreateAnswerCode(offerCode);
    setPairingPeer(peer);
    setConnectedPeer(peer);
    return answerCode;
  };

  const handleAcceptOfflineAnswer = async (answerCode: string) => {
    if (!sessionRef.current) {
      throw new Error('请先在方案 A 中生成发起连接码');
    }
    const peer = await sessionRef.current.acceptManualAnswerCode(answerCode);
    setConnectedPeer(peer);
  };

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#07070b] text-slate-100 p-3 sm:p-4 flex gap-3 sm:gap-4 relative">
      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-4 right-4 z-[60] px-4 py-2.5 rounded-xl bg-[#191b2b] border border-violet-500/35 text-xs text-slate-100 shadow-2xl">
          {toast}
        </div>
      )}

      {/* Desktop Left Sidebar */}
      <Sidebar
        peerId={peerId}
        deviceName={profile.name}
        deviceType={profile.deviceType}
        onRenameDevice={handleRenameDevice}
        status={status}
        connectedPeer={connectedPeer}
        pairingPeerId={pairingPeer?.id ?? null}
        activeRoomId={activeRoomId}
        discoveredPeers={discoveredPeers}
        serverOnline={serverOnline}
        onOpenRoomModal={handleOpenRoomModal}
        onOpenManualModal={() => setManualModalOpen(true)}
        onOpenSystemShareModal={() => setSystemShareModalOpen(true)}
        isPwaInstalled={isStandalone}
        canPromptInstall={canPromptInstall}
        onConnectPeer={(peer) =>
          void connectToPeer(peer.id, {
            id: peer.id,
            name: peer.name,
            deviceType: peer.deviceType,
          })
        }
        className="hidden md:flex w-[320px] lg:w-[340px] shrink-0"
      />

      {/* Mobile Drawer Sidebar */}
      {mobileSidebarOpen && (
        <div
          onClick={() => setMobileSidebarOpen(false)}
          className="md:hidden fixed inset-0 z-40 bg-black/70 backdrop-blur-xs flex p-3"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-[310px] max-w-[88vw] h-full flex"
          >
            <Sidebar
              peerId={peerId}
              deviceName={profile.name}
              deviceType={profile.deviceType}
              onRenameDevice={handleRenameDevice}
              status={status}
              connectedPeer={connectedPeer}
              pairingPeerId={pairingPeer?.id ?? null}
              activeRoomId={activeRoomId}
              discoveredPeers={discoveredPeers}
              serverOnline={serverOnline}
              onOpenRoomModal={() => {
                setMobileSidebarOpen(false);
                handleOpenRoomModal();
              }}
              onOpenManualModal={() => {
                setMobileSidebarOpen(false);
                setManualModalOpen(true);
              }}
              onOpenSystemShareModal={() => {
                setMobileSidebarOpen(false);
                setSystemShareModalOpen(true);
              }}
              isPwaInstalled={isStandalone}
              canPromptInstall={canPromptInstall}
              onConnectPeer={(peer) => {
                setMobileSidebarOpen(false);
                void connectToPeer(peer.id, {
                  id: peer.id,
                  name: peer.name,
                  deviceType: peer.deviceType,
                });
              }}
              className="w-full h-full"
            />
          </div>
        </div>
      )}

      {/* Right Main Area */}
      <main className="flex-1 flex min-w-0 min-h-0">
        {status === 'connected' && connectedPeer ? (
          <ChatPanel
            peer={connectedPeer}
            stats={stats}
            messages={messages}
            autoDownload={autoDownload}
            onToggleAutoDownload={() => setAutoDownload((v) => !v)}
            onSendText={(text) => sessionRef.current?.sendText(text)}
            onSendFiles={(files) => sessionRef.current?.sendFiles(files)}
            onCancelTransfer={(fileId) =>
              sessionRef.current?.cancelTransfer(fileId)
            }
            onClearHistory={handleClearHistory}
            onDisconnect={handleDisconnect}
            onPreviewImage={(src, filename, rawFile) =>
              setLightboxImage({ src, filename, rawFile })
            }
            onOpenSidebarMobile={() => setMobileSidebarOpen(true)}
          />
        ) : (
          <EmptyState
            status={status}
            pairingTargetLabel={pairingPeer?.name}
            onCancelPairing={() => teardownSession('idle')}
            onOpenSidebarMobile={() => setMobileSidebarOpen(true)}
            pendingShare={pendingShare}
            onClearPendingShare={() => setPendingShare(null)}
            discoveredPeers={discoveredPeers}
            onConnectPeer={(peer) =>
              void connectToPeer(peer.id, {
                id: peer.id,
                name: peer.name,
                deviceType: peer.deviceType,
              })
            }
            onOpenRoomModal={handleOpenRoomModal}
          />
        )}
      </main>

      {/* Modals */}
      <RoomModal
        open={roomModalOpen}
        roomId={activeRoomId ?? ''}
        roomPeerCount={roomPeers.length}
        onClose={() => setRoomModalOpen(false)}
        onRegenerateRoom={() => {
          autoPairedRoomRef.current = null;
          setActiveRoomId(generateRoomCode(6));
        }}
        onJoinRoomCode={handleJoinRoomCode}
        onLeaveRoom={handleLeaveRoom}
      />

      <ManualConnectModal
        open={manualModalOpen}
        onClose={() => setManualModalOpen(false)}
        onConnectById={(target) => connectToPeer(target)}
        onCreateOfflineOffer={handleCreateOfflineOffer}
        onAcceptOfflineOffer={handleAcceptOfflineOffer}
        onAcceptOfflineAnswer={handleAcceptOfflineAnswer}
      />

      <SystemShareModal
        open={systemShareModalOpen}
        isStandalone={isStandalone}
        canPromptInstall={canPromptInstall}
        platformHint={platformHint}
        onInstall={promptInstall}
        onClose={() => setSystemShareModalOpen(false)}
      />

      {lightboxImage && (
        <ImageLightbox
          src={lightboxImage.src}
          filename={lightboxImage.filename}
          rawFile={lightboxImage.rawFile}
          onClose={() => setLightboxImage(null)}
        />
      )}
    </div>
  );
}
