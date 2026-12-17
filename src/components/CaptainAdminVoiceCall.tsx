import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  BellRing,
  ChevronDown,
  ChevronUp,
  HeadphoneOff,
  Headphones,
  Mic,
  MicOff,
  PhoneCall,
  PhoneIncoming,
  PhoneOff,
  Radio,
  RefreshCw,
  Shield,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import {
  clearAllRemotePcm,
  clearRemotePcmPeer,
  encodeFloat32ToPcm16Base64,
  getSharedCallAudioContext,
  playCallConnectedChime,
  playCallEndedChime,
  playRemotePcmFrame,
  playSpeakerTestTone,
  startIncomingRingtone,
  startOutgoingRingback,
  stopIncomingRingtone,
  stopOutgoingRingback,
  unlockCallAudioContext,
} from '../lib/callAudio';
import {
  clearMyVoiceSignals,
  deleteVoiceSignal,
  joinVoiceCallRoom,
  leaveVoiceCallRoom,
  sendVoiceSignal,
  updateVoiceCallPeerState,
} from '../services/auctionService';
import type {
  Team,
  Tournament,
  VoiceCallPeer,
  VoiceCallRole,
  VoiceCallSignal,
  VoiceSignalType,
} from '../types/auction';

export interface VoiceCallIdentity {
  peerId: string;
  uid: string;
  displayName: string;
  role: VoiceCallRole;
  teamId: string;
  teamName: string;
  teamTag: string;
  accentColor: string;
}

interface CaptainAdminVoiceCallProps {
  tournament: Tournament | null;
  teams: Team[];
  identity: VoiceCallIdentity | null;
  peers: VoiceCallPeer[];
  signals: VoiceCallSignal[];
  isAdmin: boolean;
  listenerError?: string;
  onChangeViewerName?: (name: string) => void;
}

interface RemotePeerSession {
  pc: RTCPeerConnection;
  remotePeerId: string;
  remoteUid: string;
  remoteSessionId: string;
  stream: MediaStream | null;
  pendingIce: RTCIceCandidateInit[];
  makingOffer: boolean;
  ignoreOffer: boolean;
  polite: boolean;
  createdAt: number;
  lastIceRestartAt: number;
}

const DEFAULT_RTC_CONFIGURATION: RTCConfiguration = {
  iceCandidatePoolSize: 6,
  iceServers: [
    {
      urls: [
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
        'stun:stun.cloudflare.com:3478',
        'stun:stun.relay.metered.ca:80',
      ],
    },
    {
      urls: [
        'turn:a.relay.metered.ca:80',
        'turn:a.relay.metered.ca:443',
        'turns:a.relay.metered.ca:443?transport=tcp',
        'turn:standard.relay.metered.ca:80',
        'turn:standard.relay.metered.ca:443',
      ],
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
  ],
};

function getPeerId(peer: VoiceCallPeer): string {
  return peer.peerId || peer.id || peer.uid;
}

function makeCallSessionId(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const rand = Array.from(bytes)
    .map((b) => b.toString(36))
    .join('')
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, 6);
  return `vcs_${Date.now().toString(36)}_${rand || 'call'}`;
}

function formatDuration(totalSec: number): string {
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getRoleBadgeLabel(peer: VoiceCallPeer): string {
  if (peer.role === 'super_admin') return 'SUPER ADMIN';
  if (peer.role === 'admin') return 'ADMIN';
  if (peer.role === 'captain') return peer.teamTag ? `CAPTAIN · ${peer.teamTag}` : 'CAPTAIN';
  if (peer.role === 'player') return 'PLAYER';
  if (peer.role === 'viewer') return 'VISITOR';
  return 'MEMBER';
}

interface RemoteAudioSinkProps {
  peerId: string;
  stream: MediaStream;
  muted: boolean;
  retryTick: number;
  onAutoplayBlocked: () => void;
  onAutoplayAllowed: () => void;
}

const RemoteAudioSink: React.FC<RemoteAudioSinkProps> = ({
  peerId,
  stream,
  muted,
  retryTick,
  onAutoplayBlocked,
  onAutoplayAllowed,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blockedCbRef = useRef(onAutoplayBlocked);
  const allowedCbRef = useRef(onAutoplayAllowed);

  useEffect(() => {
    blockedCbRef.current = onAutoplayBlocked;
    allowedCbRef.current = onAutoplayAllowed;
  }, [onAutoplayBlocked, onAutoplayAllowed]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;

    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    el.muted = muted;
    el.volume = 1.0;

    const attemptPlay = () => {
      if (!el.srcObject) return;
      const p = el.play();
      if (p) {
        p.then(() => {
          allowedCbRef.current();
        }).catch(() => {
          blockedCbRef.current();
        });
      }
    };

    attemptPlay();

    const handleAddTrack = () => attemptPlay();
    stream.addEventListener('addtrack', handleAddTrack);
    const audioTracks = stream.getAudioTracks();
    audioTracks.forEach((trk) => {
      trk.addEventListener('unmute', attemptPlay);
    });

    return () => {
      stream.removeEventListener('addtrack', handleAddTrack);
      audioTracks.forEach((trk) => {
        trk.removeEventListener('unmute', attemptPlay);
      });
    };
  }, [peerId, stream, muted, retryTick]);

  return <audio ref={audioRef} autoPlay playsInline className="hidden" data-peer-id={peerId} />;
};

export const CaptainAdminVoiceCall: React.FC<CaptainAdminVoiceCallProps> = ({
  tournament,
  teams,
  identity,
  peers,
  signals,
  isAdmin,
  onChangeViewerName,
}) => {
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [hasMic, setHasMic] = useState(true);
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [callSeconds, setCallSeconds] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [speakingPeers, setSpeakingPeers] = useState<Record<string, boolean>>({});
  const [peerConnStates, setPeerConnStates] = useState<Record<string, RTCPeerConnectionState>>({});
  const [peerAudioActive, setPeerAudioActive] = useState<Record<string, boolean>>({});
  const [wsAudioLastAt, setWsAudioLastAt] = useState<Record<string, number>>({});
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [speakerBlocked, setSpeakerBlocked] = useState(false);
  const [audioRetryTick, setAudioRetryTick] = useState(0);
  const [statusNotice, setStatusNotice] = useState('');
  const [dismissedRingTs, setDismissedRingTs] = useState(0);
  const [selectedTargetUid, setSelectedTargetUid] = useState('');
  const [wsConnected, setWsConnected] = useState(false);
  const [visitorNameDraft, setVisitorNameDraft] = useState(identity?.displayName || '');

  useEffect(() => {
    setVisitorNameDraft(identity?.displayName || '');
  }, [identity?.displayName]);

  const rtcConfigRef = useRef<RTCConfiguration>(DEFAULT_RTC_CONFIGURATION);
  const connectedRef = useRef(false);
  const mutedRef = useRef(false);
  const deafenedRef = useRef(false);
  const mySessionIdRef = useRef('');
  const localStreamRef = useRef<MediaStream | null>(null);
  const peerSessionsRef = useRef<Map<string, RemotePeerSession>>(new Map());
  const peerConnStatesRef = useRef<Record<string, RTCPeerConnectionState>>({});
  const peerAudioActiveRef = useRef<Record<string, boolean>>({});
  const processedSignalIdsRef = useRef<Set<string>>(new Set());
  const signalQueueRef = useRef<Promise<void>>(Promise.resolve());
  const localMeterRef = useRef<{
    analyser: AnalyserNode;
    source: MediaStreamAudioSourceNode;
    processor?: ScriptProcessorNode;
    silentGain?: GainNode;
  } | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const wsRoomPeersRef = useRef<Set<string>>(new Set());
  const activeTournamentIdRef = useRef<string>('');
  const activeIdentityRef = useRef<VoiceCallIdentity | null>(null);
  const remoteActivePeersRef = useRef<VoiceCallPeer[]>([]);
  const prevRemoteCountRef = useRef<number>(0);

  useEffect(() => {
    activeIdentityRef.current = identity;
  }, [identity]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    deafenedRef.current = deafened;
  }, [deafened]);

  useEffect(() => {
    peerConnStatesRef.current = peerConnStates;
  }, [peerConnStates]);

  useEffect(() => {
    peerAudioActiveRef.current = peerAudioActive;
  }, [peerAudioActive]);

  // Load live STUN/TURN ICE server configuration from server
  useEffect(() => {
    fetch('/api/voice/ice-servers')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: {iceServers?: RTCIceServer[]} | null) => {
        if (data?.iceServers && data.iceServers.length > 0) {
          rtcConfigRef.current = {
            iceCandidatePoolSize: 6,
            iceServers: data.iceServers,
          };
        }
      })
      .catch(() => {
        // Keep default verified ICE servers
      });
  }, []);

  // Passive user-gesture unlock so incoming ringtones & remote voices play cleanly
  useEffect(() => {
    if (!identity) return;
    const unlock = () => {
      void unlockCallAudioContext();
      setAudioRetryTick((t) => t + 1);
    };
    window.addEventListener('pointerdown', unlock, {passive: true});
    window.addEventListener('keydown', unlock, {passive: true});
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [identity]);

  const stopLocalAudioPipeline = useCallback(() => {
    if (localMeterRef.current) {
      try {
        if (localMeterRef.current.processor) {
          localMeterRef.current.processor.onaudioprocess = null;
          localMeterRef.current.processor.disconnect();
        }
        if (localMeterRef.current.silentGain) {
          localMeterRef.current.silentGain.disconnect();
        }
        localMeterRef.current.source.disconnect();
      } catch {
        // ignore
      }
      localMeterRef.current = null;
    }
    setMicLevel(0);
  }, []);

  const startLocalAudioPipeline = useCallback(
    async (stream: MediaStream) => {
      stopLocalAudioPipeline();
      if (stream.getAudioTracks().length === 0) return;
      try {
        await unlockCallAudioContext();
        const ctx = getSharedCallAudioContext();
        if (!ctx) return;

        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);

        // Silent PCM fallback pump: streams ONLY to remote peers whose direct WebRTC is not flowing
        let processor: ScriptProcessorNode | undefined;
        let silentGain: GainNode | undefined;
        try {
          processor = ctx.createScriptProcessor(4096, 1, 1);
          silentGain = ctx.createGain();
          silentGain.gain.value = 0;

          processor.onaudioprocess = (ev) => {
            if (!connectedRef.current || mutedRef.current) return;
            const ws = wsRef.current;
            if (!ws || ws.readyState !== WebSocket.OPEN) return;

            const wsPeers = Array.from(wsRoomPeersRef.current);
            if (wsPeers.length === 0) return;

            const now = Date.now();
            const needRelayTargets = wsPeers.filter((remotePid) => {
              const hasRtcAudio = Boolean(peerAudioActiveRef.current[remotePid]);
              const state = peerConnStatesRef.current[remotePid];
              const sess = peerSessionsRef.current.get(remotePid);
              const elapsed = sess ? now - sess.createdAt : 5000;
              return !hasRtcAudio && (state !== 'connected' || elapsed > 3000);
            });

            if (needRelayTargets.length === 0) return;

            const input = ev.inputBuffer.getChannelData(0);
            const pcmB64 = encodeFloat32ToPcm16Base64(input, ctx.sampleRate, 16000);
            ws.send(
              JSON.stringify({
                action: 'audio',
                toPeerIds: needRelayTargets,
                sampleRate: 16000,
                pcmB64,
              }),
            );
          };

          source.connect(processor);
          processor.connect(silentGain);
          silentGain.connect(ctx.destination);
        } catch {
          // ScriptProcessor optional
        }

        localMeterRef.current = {analyser, source, processor, silentGain};
      } catch {
        // ignore metering failure
      }
    },
    [stopLocalAudioPipeline],
  );

  const cleanupRemotePeer = useCallback((remotePeerId: string) => {
    clearRemotePcmPeer(remotePeerId);
    const session = peerSessionsRef.current.get(remotePeerId);
    if (session) {
      try {
        session.pc.onicecandidate = null;
        session.pc.ontrack = null;
        session.pc.onnegotiationneeded = null;
        session.pc.onconnectionstatechange = null;
        session.pc.oniceconnectionstatechange = null;
        session.pc.close();
      } catch {
        // ignore
      }
      peerSessionsRef.current.delete(remotePeerId);
    }
    setRemoteStreams((prev) => {
      if (!(remotePeerId in prev)) return prev;
      const next = {...prev};
      delete next[remotePeerId];
      return next;
    });
    setPeerConnStates((prev) => {
      if (!(remotePeerId in prev)) return prev;
      const next = {...prev};
      delete next[remotePeerId];
      return next;
    });
    setPeerAudioActive((prev) => {
      if (!(remotePeerId in prev)) return prev;
      const next = {...prev};
      delete next[remotePeerId];
      return next;
    });
  }, []);

  const closeWsConnection = useCallback(() => {
    if (wsRef.current) {
      try {
        wsRef.current.onopen = null;
        wsRef.current.onmessage = null;
        wsRef.current.onclose = null;
        wsRef.current.onerror = null;
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    wsRoomPeersRef.current.clear();
    setWsConnected(false);
  }, []);

  const hangUpCall = useCallback(
    async (skipRemoteDelete = false) => {
      const prevTid = activeTournamentIdRef.current || tournament?.id || '';
      const prevIdentity = activeIdentityRef.current || identity;
      const wasConnected = connectedRef.current;

      connectedRef.current = false;
      mySessionIdRef.current = '';
      prevRemoteCountRef.current = 0;

      stopOutgoingRingback();
      stopIncomingRingtone();
      closeWsConnection();
      clearAllRemotePcm();

      setConnected(false);
      setConnecting(false);
      setCallSeconds(0);
      setHasMic(true);
      setMuted(false);
      setDeafened(false);
      setSpeakerBlocked(false);
      setSpeakingPeers({});
      setWsAudioLastAt({});

      Array.from(peerSessionsRef.current.keys()).forEach((remotePeerId) => {
        cleanupRemotePeer(remotePeerId);
      });

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => track.stop());
        localStreamRef.current = null;
      }

      stopLocalAudioPipeline();
      processedSignalIdsRef.current.clear();

      if (wasConnected) {
        playCallEndedChime();
      }

      if (!skipRemoteDelete && prevTid && prevIdentity) {
        await leaveVoiceCallRoom(prevTid, prevIdentity.peerId, prevIdentity.uid);
        await clearMyVoiceSignals(prevTid, prevIdentity.peerId, prevIdentity.uid);
      }
    },
    [cleanupRemotePeer, closeWsConnection, identity, stopLocalAudioPipeline, tournament?.id],
  );

  // Cleanly disconnect if tournament changes or identity disappears
  useEffect(() => {
    const nextTid = tournament?.id || '';
    if (
      connectedRef.current &&
      ((activeTournamentIdRef.current && activeTournamentIdRef.current !== nextTid) || !identity)
    ) {
      void hangUpCall(false);
    }
    activeTournamentIdRef.current = nextTid;
  }, [tournament?.id, identity, hangUpCall]);

  // Cleanup on page unload / unmount
  useEffect(() => {
    const onBeforeUnload = () => {
      if (connectedRef.current && activeTournamentIdRef.current && activeIdentityRef.current) {
        void leaveVoiceCallRoom(
          activeTournamentIdRef.current,
          activeIdentityRef.current.peerId,
          activeIdentityRef.current.uid,
        );
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      stopIncomingRingtone();
      stopOutgoingRingback();
      if (connectedRef.current) {
        void hangUpCall(false);
      }
    };
  }, [hangUpCall]);

  // Live Call Duration Timer
  useEffect(() => {
    if (!connected) return;
    const timer = window.setInterval(() => {
      setCallSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [connected]);

  // Heartbeat every 15s while connected
  useEffect(() => {
    if (!connected || !tournament?.id || !identity) return;
    const interval = window.setInterval(() => {
      void updateVoiceCallPeerState(tournament.id, identity.peerId, {}, identity.uid);
    }, 15_000);
    return () => window.clearInterval(interval);
  }, [connected, tournament?.id, identity]);

  // Active peers (filter out stale dead tabs > 55s without heartbeat)
  const activePeers = useMemo(() => {
    const now = Date.now();
    return peers.filter((p) => {
      if (!p.lastSeenAt) return true;
      return now - p.lastSeenAt.toMillis() < 55_000;
    });
  }, [peers]);

  const remoteActivePeers = useMemo(
    () => (identity ? activePeers.filter((p) => getPeerId(p) !== identity.peerId) : activePeers),
    [activePeers, identity],
  );

  useEffect(() => {
    remoteActivePeersRef.current = remoteActivePeers;
  }, [remoteActivePeers]);

  // Outgoing Ringback + Join Chimes
  useEffect(() => {
    if (!connected) {
      stopOutgoingRingback();
      prevRemoteCountRef.current = 0;
      return;
    }

    const remoteCount = remoteActivePeers.length;
    if (remoteCount === 0) {
      startOutgoingRingback();
    } else {
      stopOutgoingRingback();
      if (prevRemoteCountRef.current < remoteCount) {
        playCallConnectedChime();
      }
    }
    prevRemoteCountRef.current = remoteCount;
  }, [connected, remoteActivePeers.length]);

  // Detect if Admin kicked self from the room
  useEffect(() => {
    if (!connected || !identity || callSeconds < 4) return;
    const selfDoc = peers.find((p) => getPeerId(p) === identity.peerId);
    if (!selfDoc) {
      void hangUpCall(true);
    }
  }, [connected, identity, peers, callSeconds, hangUpCall]);

  // Unified dual-path signaling dispatcher (fast WebSocket if peer is in WS room, plus Firestore fallback)
  const dispatchSignal = useCallback(
    async (
      tid: string,
      myIdentity: VoiceCallIdentity,
      toPeerId: string,
      toUid: string,
      type: VoiceSignalType,
      payload: string,
    ) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN && wsRoomPeersRef.current.has(toPeerId)) {
        ws.send(
          JSON.stringify({
            action: 'signal',
            toPeerId,
            fromPeerId: myIdentity.peerId,
            fromUid: myIdentity.uid,
            senderTeamId: myIdentity.teamId,
            signalType: type,
            payload,
          }),
        );
        return;
      }

      await sendVoiceSignal({
        tournamentId: tid,
        fromUid: myIdentity.uid,
        toUid,
        fromPeerId: myIdentity.peerId,
        toPeerId,
        senderTeamId: myIdentity.teamId,
        type,
        payload,
      });
    },
    [],
  );

  // Create or reuse RTCPeerConnection keyed by unique per-device remotePeerId
  const ensurePeerConnection = useCallback(
    (
      remotePeerId: string,
      remoteUid: string,
      remoteSessionId: string,
      tid: string,
      myIdentity: VoiceCallIdentity,
    ): RemotePeerSession => {
      const existing = peerSessionsRef.current.get(remotePeerId);
      if (
        existing &&
        (!remoteSessionId || !existing.remoteSessionId || existing.remoteSessionId === remoteSessionId)
      ) {
        if (remoteSessionId && !existing.remoteSessionId) {
          existing.remoteSessionId = remoteSessionId;
        }
        return existing;
      }

      if (existing) {
        cleanupRemotePeer(remotePeerId);
      }

      const pc = new RTCPeerConnection(rtcConfigRef.current);
      const polite = myIdentity.peerId > remotePeerId;
      const session: RemotePeerSession = {
        pc,
        remotePeerId,
        remoteUid,
        remoteSessionId,
        stream: null,
        pendingIce: [],
        makingOffer: false,
        ignoreOffer: false,
        polite,
        createdAt: Date.now(),
        lastIceRestartAt: 0,
      };

      const tracks = localStreamRef.current?.getAudioTracks() || [];
      if (tracks.length > 0 && localStreamRef.current) {
        for (const track of tracks) {
          pc.addTrack(track, localStreamRef.current);
        }
      } else {
        // Ensure audio m-line ALWAYS exists even if joining in Listen-Only mode
        pc.addTransceiver('audio', {direction: 'recvonly'});
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate && connectedRef.current) {
          void dispatchSignal(
            tid,
            myIdentity,
            remotePeerId,
            remoteUid,
            'ice',
            JSON.stringify(ev.candidate.toJSON()),
          ).catch(() => {
            // ignore transient ICE send failure
          });
        }
      };

      pc.ontrack = (ev) => {
        const remoteStream = ev.streams[0] || new MediaStream([ev.track]);
        session.stream = remoteStream;
        setRemoteStreams((prev) => ({...prev, [remotePeerId]: remoteStream}));
        setAudioRetryTick((t) => t + 1);
      };

      pc.onconnectionstatechange = () => {
        setPeerConnStates((prev) => ({...prev, [remotePeerId]: pc.connectionState}));
      };

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          setPeerConnStates((prev) => ({...prev, [remotePeerId]: 'connected'}));
        } else if (pc.iceConnectionState === 'failed') {
          setPeerConnStates((prev) => ({...prev, [remotePeerId]: 'failed'}));
        } else if (pc.iceConnectionState === 'disconnected') {
          setPeerConnStates((prev) => ({...prev, [remotePeerId]: 'disconnected'}));
        }
      };

      peerSessionsRef.current.set(remotePeerId, session);
      setPeerConnStates((prev) => ({...prev, [remotePeerId]: pc.connectionState}));
      return session;
    },
    [cleanupRemotePeer, dispatchSignal],
  );

  // Send SDP Offer helper
  const sendOfferToPeer = useCallback(
    async (
      remotePeerId: string,
      session: RemotePeerSession,
      tid: string,
      myIdentity: VoiceCallIdentity,
      iceRestart = false,
    ) => {
      if (session.makingOffer) return;
      try {
        session.makingOffer = true;
        if (iceRestart) {
          session.lastIceRestartAt = Date.now();
        }
        const offer = await session.pc.createOffer({
          offerToReceiveAudio: true,
          iceRestart,
        });
        if (session.pc.signalingState !== 'stable') return;
        await session.pc.setLocalDescription(offer);
        if (session.pc.localDescription) {
          await dispatchSignal(
            tid,
            myIdentity,
            remotePeerId,
            session.remoteUid,
            'offer',
            JSON.stringify(session.pc.localDescription.toJSON()),
          );
        }
      } catch {
        // ignore transient negotiation failure
      } finally {
        session.makingOffer = false;
      }
    },
    [dispatchSignal],
  );

  // Unified sequential Perfect-Negotiation processor (used by BOTH WebSocket & Firestore)
  const enqueueIncomingSignal = useCallback(
    (packet: {
      signalDocId?: string;
      fromPeerId: string;
      fromUid: string;
      type: VoiceSignalType;
      payload: string;
      tid: string;
      myIdentity: VoiceCallIdentity;
      remoteDoc?: VoiceCallPeer;
    }) => {
      signalQueueRef.current = signalQueueRef.current.then(async () => {
        if (!connectedRef.current) return;
        try {
          const session = ensurePeerConnection(
            packet.fromPeerId,
            packet.fromUid,
            packet.remoteDoc?.sessionId || '',
            packet.tid,
            packet.myIdentity,
          );

          if (packet.type === 'offer') {
            const description = JSON.parse(packet.payload) as RTCSessionDescriptionInit;
            const offerCollision =
              session.makingOffer || session.pc.signalingState !== 'stable';
            session.ignoreOffer = !session.polite && offerCollision;
            if (session.ignoreOffer) {
              return;
            }

            await session.pc.setRemoteDescription(new RTCSessionDescription(description));
            for (const ice of session.pendingIce) {
              await session.pc.addIceCandidate(new RTCIceCandidate(ice));
            }
            session.pendingIce = [];

            const answer = await session.pc.createAnswer();
            await session.pc.setLocalDescription(answer);
            if (session.pc.localDescription) {
              await dispatchSignal(
                packet.tid,
                packet.myIdentity,
                packet.fromPeerId,
                packet.fromUid,
                'answer',
                JSON.stringify(session.pc.localDescription.toJSON()),
              );
            }
          } else if (packet.type === 'answer') {
            const description = JSON.parse(packet.payload) as RTCSessionDescriptionInit;
            if (session.pc.signalingState === 'have-local-offer') {
              await session.pc.setRemoteDescription(new RTCSessionDescription(description));
              for (const ice of session.pendingIce) {
                await session.pc.addIceCandidate(new RTCIceCandidate(ice));
              }
              session.pendingIce = [];
            }
          } else if (packet.type === 'ice') {
            const candidate = JSON.parse(packet.payload) as RTCIceCandidateInit;
            if (session.pc.remoteDescription && session.pc.remoteDescription.type) {
              await session.pc.addIceCandidate(new RTCIceCandidate(candidate));
            } else {
              session.pendingIce.push(candidate);
            }
          }
        } catch {
          // ignore malformed or stale packet
        } finally {
          if (packet.signalDocId) {
            void deleteVoiceSignal(packet.tid, packet.signalDocId);
          }
        }
      });
    },
    [dispatchSignal, ensurePeerConnection],
  );

  // Maintain live WebSocket room connection while connected (sub-15ms signaling + NAT audio relay)
  const identityPeerId = identity?.peerId || '';
  const identityUid = identity?.uid || '';
  const identityDisplayName = identity?.displayName || '';

  useEffect(() => {
    if (!connected || !tournament?.id || !identityPeerId || !identityUid) {
      closeWsConnection();
      return;
    }

    let cancelled = false;
    let reconnectTimer: number | null = null;
    const tid = tournament.id;

    const connectWs = () => {
      if (cancelled || !connectedRef.current) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/api/voice-ws`;

      try {
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          if (cancelled) {
            ws.close();
            return;
          }
          setWsConnected(true);
          ws.send(
            JSON.stringify({
              action: 'join',
              tournamentId: tid,
              peerId: identityPeerId,
              uid: identityUid,
              displayName: identityDisplayName,
            }),
          );
        };

        ws.onmessage = (ev) => {
          const currentIdentity = activeIdentityRef.current;
          if (!currentIdentity) return;
          try {
            const msg = JSON.parse(String(ev.data)) as {
              type?: string;
              peerIds?: string[];
              peerId?: string;
              fromPeerId?: string;
              fromUid?: string;
              signalType?: VoiceSignalType;
              payload?: string;
              sampleRate?: number;
              pcmB64?: string;
            };

            if (msg.type === 'room-joined' && Array.isArray(msg.peerIds)) {
              const nextSet = new Set<string>();
              msg.peerIds.forEach((pid) => {
                if (pid !== currentIdentity.peerId) nextSet.add(pid);
              });
              wsRoomPeersRef.current = nextSet;
              // Trigger immediate WebRTC offers to WS room peers where we are impolite
              nextSet.forEach((remotePid) => {
                const docMatch = remoteActivePeersRef.current.find((p) => getPeerId(p) === remotePid);
                if (docMatch) {
                  const sess = ensurePeerConnection(
                    remotePid,
                    docMatch.uid,
                    docMatch.sessionId || '',
                    tid,
                    currentIdentity,
                  );
                  if (!sess.polite && sess.pc.signalingState === 'stable' && !sess.pc.remoteDescription) {
                    void sendOfferToPeer(remotePid, sess, tid, currentIdentity, false);
                  }
                }
              });
              return;
            }

            if (msg.type === 'peer-joined' && msg.peerId && msg.peerId !== currentIdentity.peerId) {
              wsRoomPeersRef.current.add(msg.peerId);
              return;
            }

            if (msg.type === 'peer-left' && msg.peerId) {
              wsRoomPeersRef.current.delete(msg.peerId);
              return;
            }

            if (
              msg.type === 'signal' &&
              msg.fromPeerId &&
              msg.fromUid &&
              msg.signalType &&
              msg.payload
            ) {
              const docMatch = remoteActivePeersRef.current.find((p) => getPeerId(p) === msg.fromPeerId);
              enqueueIncomingSignal({
                fromPeerId: msg.fromPeerId,
                fromUid: msg.fromUid,
                type: msg.signalType,
                payload: msg.payload,
                tid,
                myIdentity: currentIdentity,
                remoteDoc: docMatch,
              });
              return;
            }

            if (msg.type === 'audio' && msg.fromPeerId && msg.pcmB64) {
              // Play relayed PCM audio whenever direct WebRTC RTP audio isn't already flowing
              if (!peerAudioActiveRef.current[msg.fromPeerId]) {
                const played = playRemotePcmFrame(
                  msg.fromPeerId,
                  msg.pcmB64,
                  Number(msg.sampleRate) || 16000,
                  deafenedRef.current,
                );
                if (played) {
                  setWsAudioLastAt((prev) => ({...prev, [msg.fromPeerId!]: Date.now()}));
                  setSpeakingPeers((prev) => ({...prev, [msg.fromPeerId!]: true}));
                }
              }
            }
          } catch {
            // ignore malformed socket message
          }
        };

        ws.onclose = () => {
          setWsConnected(false);
          wsRoomPeersRef.current.clear();
          if (!cancelled && connectedRef.current) {
            reconnectTimer = window.setTimeout(connectWs, 3000);
          }
        };

        ws.onerror = () => {
          // onclose handles reconnect cleanly
        };
      } catch {
        setWsConnected(false);
      }
    };

    connectWs();

    return () => {
      cancelled = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      closeWsConnection();
    };
  }, [
    connected,
    tournament?.id,
    identityPeerId,
    identityUid,
    identityDisplayName,
    closeWsConnection,
    enqueueIncomingSignal,
    ensurePeerConnection,
    sendOfferToPeer,
  ]);

  // Reconcile full-mesh WebRTC whenever remote peers join/leave/rejoin
  useEffect(() => {
    if (!connected || !tournament?.id || !identity) return;
    const tid = tournament.id;

    const remoteMap = new Map<string, VoiceCallPeer>();
    for (const p of remoteActivePeers) {
      remoteMap.set(getPeerId(p), p);
    }

    Array.from(peerSessionsRef.current.keys()).forEach((remotePeerId) => {
      if (!remoteMap.has(remotePeerId)) {
        cleanupRemotePeer(remotePeerId);
      }
    });

    remoteMap.forEach((peer, remotePeerId) => {
      const nextSessionId = peer.sessionId || '';
      const existing = peerSessionsRef.current.get(remotePeerId);
      const needsNew =
        !existing ||
        (nextSessionId && existing.remoteSessionId && existing.remoteSessionId !== nextSessionId);

      const session = ensurePeerConnection(
        remotePeerId,
        peer.uid,
        nextSessionId,
        tid,
        identity,
      );
      if (needsNew && !session.polite) {
        void sendOfferToPeer(remotePeerId, session, tid, identity, false);
      }
    });
  }, [
    connected,
    tournament?.id,
    identity,
    remoteActivePeers,
    cleanupRemotePeer,
    ensurePeerConnection,
    sendOfferToPeer,
  ]);

  // Process Firestore signaling packets (guarantees cross-origin ais-dev <-> ais-pre calls!)
  useEffect(() => {
    if (!connected || !tournament?.id || !identity) return;
    const tid = tournament.id;

    const freshSignals = signals.filter((sig) => {
      if (processedSignalIdsRef.current.has(sig.id)) return false;
      const isTargetedToMe = sig.toPeerId
        ? sig.toPeerId === identity.peerId
        : sig.toUid === identity.uid;
      const fromPid = sig.fromPeerId || sig.fromUid;
      return isTargetedToMe && fromPid !== identity.peerId;
    });
    if (freshSignals.length === 0) return;

    for (const sig of freshSignals) {
      processedSignalIdsRef.current.add(sig.id);
      const fromPid = sig.fromPeerId || sig.fromUid;
      const remoteDoc = remoteActivePeers.find((p) => getPeerId(p) === fromPid);
      enqueueIncomingSignal({
        signalDocId: sig.id,
        fromPeerId: fromPid,
        fromUid: sig.fromUid,
        type: sig.type,
        payload: sig.payload,
        tid,
        myIdentity: identity,
        remoteDoc,
      });
    }
  }, [connected, tournament?.id, identity, signals, remoteActivePeers, enqueueIncomingSignal]);

  // Poll local mic level, WebRTC RTP audio stats, and 5s ICE-restart watchdog
  useEffect(() => {
    if (!connected || !identity || !tournament?.id) return;
    const dataBuf = new Uint8Array(64);
    const tid = tournament.id;

    const interval = window.setInterval(() => {
      const now = Date.now();
      const nextSpeaking: Record<string, boolean> = {};
      const nextAudioFlow: Record<string, boolean> = {};

      if (localMeterRef.current && !muted) {
        localMeterRef.current.analyser.getByteFrequencyData(dataBuf);
        let sum = 0;
        for (let i = 0; i < dataBuf.length; i++) sum += dataBuf[i];
        const avg = sum / dataBuf.length;
        const pct = Math.min(100, Math.round((avg / 90) * 100));
        setMicLevel(pct);
        nextSpeaking[identity.peerId] = avg > 10;
      } else {
        setMicLevel(0);
        nextSpeaking[identity.peerId] = false;
      }

      peerSessionsRef.current.forEach((session, remotePeerId) => {
        void session.pc
          .getStats()
          .then((reports) => {
            let hasBytes = false;
            reports.forEach((report) => {
              if (report.type === 'inbound-rtp' && report.kind === 'audio') {
                const bytes = Number(report.bytesReceived || 0);
                const audioLvl = Number((report as {audioLevel?: number}).audioLevel || 0);
                if (bytes > 0) {
                  hasBytes = true;
                  nextAudioFlow[remotePeerId] = true;
                }
                if (audioLvl > 0.03) {
                  nextSpeaking[remotePeerId] = true;
                }
              }
            });
            setSpeakingPeers((prev) => ({...prev, ...nextSpeaking}));
            setPeerAudioActive((prev) => ({...prev, ...nextAudioFlow}));

            // Watchdog: if P2P/TURN hasn't connected after 6s, auto-retry ICE restart once every 8s
            if (
              !hasBytes &&
              !session.polite &&
              session.pc.connectionState !== 'connected' &&
              now - session.createdAt > 6000 &&
              now - session.lastIceRestartAt > 8000
            ) {
              void sendOfferToPeer(remotePeerId, session, tid, identity, true);
            }
          })
          .catch(() => {
            // ignore stats read error
          });
      });

      setSpeakingPeers((prev) => ({...prev, [identity.peerId]: nextSpeaking[identity.peerId]}));
    }, 450);

    return () => window.clearInterval(interval);
  }, [connected, identity, muted, tournament?.id, sendOfferToPeer]);

  // Detect WhatsApp-style incoming call ring when NOT connected
  const latestRingPeer = useMemo(() => {
    if (!identity || connected) return null;
    const now = Date.now();
    const candidates = activePeers.filter((p) => {
      if (getPeerId(p) === identity.peerId) return false;
      const targetedToSomeoneElse = Boolean(p.targetUid && p.targetUid !== identity.uid);
      if (targetedToSomeoneElse) return false;
      const isRecentRing =
        p.ringRequestedAt > dismissedRingTs && now - p.ringRequestedAt < 45_000;
      const isLiveCall = activePeers.length > 0 && p.ringRequestedAt === 0 && dismissedRingTs === 0;
      return isRecentRing || isLiveCall;
    });
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.ringRequestedAt - a.ringRequestedAt);
    return candidates[0];
  }, [identity, connected, activePeers, dismissedRingTs]);

  // Continuous incoming ringtone
  useEffect(() => {
    if (!latestRingPeer || connected) {
      stopIncomingRingtone();
      return;
    }
    const isActivelyRinging =
      latestRingPeer.ringRequestedAt > dismissedRingTs &&
      Date.now() - latestRingPeer.ringRequestedAt < 45_000;

    if (isActivelyRinging) {
      startIncomingRingtone();
    } else {
      stopIncomingRingtone();
    }
    return () => {
      stopIncomingRingtone();
    };
  }, [latestRingPeer, connected, dismissedRingTs]);

  const handleEnableMicMidCall = async () => {
    if (!connected || !tournament || !identity) return;
    try {
      await unlockCallAudioContext();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      localStreamRef.current = stream;
      await startLocalAudioPipeline(stream);
      const audioTrack = stream.getAudioTracks()[0];
      if (audioTrack) {
        peerSessionsRef.current.forEach((session, remotePeerId) => {
          const sender = session.pc.getSenders().find((s) => s.track?.kind === 'audio' || !s.track);
          if (sender) {
            void sender.replaceTrack(audioTrack);
          } else {
            session.pc.addTrack(audioTrack, stream);
          }
          if (!session.polite) {
            void sendOfferToPeer(remotePeerId, session, tournament.id, identity, false);
          }
        });
      }
      setHasMic(true);
      setMuted(false);
      await updateVoiceCallPeerState(tournament.id, identity.peerId, {muted: false}, identity.uid);
      setStatusNotice('Microphone enabled and live!');
      window.setTimeout(() => setStatusNotice(''), 3000);
    } catch {
      setStatusNotice('Allow microphone permission in browser settings to speak.');
      window.setTimeout(() => setStatusNotice(''), 3500);
    }
  };

  const handleJoinOrStartCall = async (isAnswering = false) => {
    if (!tournament || !identity || connecting || connected) return;
    setConnecting(true);
    stopIncomingRingtone();

    try {
      await unlockCallAudioContext();

      let micStream: MediaStream | null = null;
      let micGranted = false;
      if (navigator.mediaDevices?.getUserMedia) {
        try {
          micStream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
            video: false,
          });
          micGranted = true;
        } catch {
          micStream = null;
          micGranted = false;
        }
      }

      localStreamRef.current = micStream;
      setHasMic(micGranted);
      if (micStream) {
        await startLocalAudioPipeline(micStream);
      }

      await clearMyVoiceSignals(tournament.id, identity.peerId, identity.uid);

      const newSessionId = makeCallSessionId();
      mySessionIdRef.current = newSessionId;

      await joinVoiceCallRoom({
        tournamentId: tournament.id,
        peerId: identity.peerId,
        uid: identity.uid,
        sessionId: newSessionId,
        targetUid: isAnswering ? '' : selectedTargetUid,
        displayName: identity.displayName,
        role: identity.role,
        teamId: identity.teamId,
        teamName: identity.teamName,
        teamTag: identity.teamTag,
        accentColor: identity.accentColor,
        muted: !micGranted,
        deafened: false,
        ringRequestedAt: isAnswering ? 0 : Date.now(),
      });

      connectedRef.current = true;
      setConnected(true);
      setMuted(!micGranted);
      setDeafened(false);
      setSpeakerBlocked(false);
      setCallSeconds(0);
      setExpanded(true);
      playCallConnectedChime();
      if (!micGranted) {
        setStatusNotice('Joined in Listen-Only mode (no mic). Click "Enable Mic" anytime.');
      }
    } catch (err) {
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      stopLocalAudioPipeline();
      setStatusNotice(
        err instanceof Error ? err.message : 'Unable to connect to voice call room.',
      );
      window.setTimeout(() => setStatusNotice(''), 4000);
    } finally {
      setConnecting(false);
    }
  };

  const handleToggleMute = async () => {
    if (!connected || !tournament || !identity) return;
    if (!hasMic || !localStreamRef.current) {
      await handleEnableMicMidCall();
      return;
    }
    const nextMuted = !muted;
    setMuted(nextMuted);
    localStreamRef.current.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    await updateVoiceCallPeerState(
      tournament.id,
      identity.peerId,
      {muted: nextMuted},
      identity.uid,
    ).catch(() => {});
  };

  const handleToggleDeafen = async () => {
    if (!connected || !tournament || !identity) return;
    await unlockCallAudioContext();
    const nextDeafened = !deafened;
    setDeafened(nextDeafened);
    setAudioRetryTick((t) => t + 1);
    await updateVoiceCallPeerState(
      tournament.id,
      identity.peerId,
      {deafened: nextDeafened},
      identity.uid,
    ).catch(() => {});
  };

  const handleRingOthers = async () => {
    if (!connected || !tournament || !identity) return;
    await unlockCallAudioContext();
    await updateVoiceCallPeerState(
      tournament.id,
      identity.peerId,
      {
        ringRequestedAt: Date.now(),
        targetUid: selectedTargetUid,
      },
      identity.uid,
    );
    setStatusNotice(
      selectedTargetUid ? 'Ringing selected Captain...' : 'Ringing everyone live...',
    );
    window.setTimeout(() => setStatusNotice(''), 3500);
  };

  const handleReconnectPeer = async (remotePeerId: string) => {
    if (!connected || !tournament || !identity) return;
    const remotePeer = remoteActivePeers.find((p) => getPeerId(p) === remotePeerId);
    if (!remotePeer) return;
    cleanupRemotePeer(remotePeerId);
    const session = ensurePeerConnection(
      remotePeerId,
      remotePeer.uid,
      remotePeer.sessionId || '',
      tournament.id,
      identity,
    );
    await sendOfferToPeer(remotePeerId, session, tournament.id, identity, true);
    setStatusNotice(`Reconnecting audio with ${remotePeer.displayName}...`);
    window.setTimeout(() => setStatusNotice(''), 3000);
  };

  const handleEnableBlockedSpeakers = () => {
    void unlockCallAudioContext();
    setSpeakerBlocked(false);
    setAudioRetryTick((t) => t + 1);
  };

  const handleTestCallSound = async () => {
    const ok = await playSpeakerTestTone();
    setAudioRetryTick((t) => t + 1);
    setSpeakerBlocked(!ok);
    setStatusNotice(
      ok ? 'Speaker test chime played cleanly.' : 'Browser blocked audio — tap again to allow sound.',
    );
    window.setTimeout(() => setStatusNotice(''), 3200);
  };

  const handleKickPeer = async (targetPeerId: string) => {
    if (!isAdmin || !tournament || !identity) return;
    await leaveVoiceCallRoom(tournament.id, targetPeerId, identity.uid);
  };

  const directCallTargets = useMemo(() => {
    if (!identity) return [];
    return teams.filter((t) => t.captainUid && t.captainUid !== identity.uid);
  }, [teams, identity]);

  if (!tournament || !identity) return null;

  return (
    <div className="bg-[#0e0e13] border-b border-zinc-800/90 px-4 lg:px-8 py-2.5">
      {/* Real Mounted Remote Audio Sinks (1 per connected remote device) */}
      {Object.entries(remoteStreams).map(([remotePeerId, stream]) => (
        <RemoteAudioSink
          key={remotePeerId}
          peerId={remotePeerId}
          stream={stream}
          muted={deafened}
          retryTick={audioRetryTick}
          onAutoplayBlocked={() => setSpeakerBlocked(true)}
          onAutoplayAllowed={() => setSpeakerBlocked(false)}
        />
      ))}

      {/* Incoming WhatsApp-style Call Alert Banner when not connected */}
      {latestRingPeer && !connected && (
        <div className="mb-2.5 rounded-xl bg-emerald-950/70 border border-emerald-500/60 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-emerald-500/20 border border-emerald-400/60 flex items-center justify-center shrink-0 animate-pulse">
              <PhoneIncoming className="w-5 h-5 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white truncate">
                Incoming Voice Call from {latestRingPeer.displayName}
              </div>
              <div className="text-xs text-emerald-300">
                {getRoleBadgeLabel(latestRingPeer)} · {activePeers.length} live on call ·{' '}
                {tournament.name}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={connecting}
              onClick={() => void handleJoinOrStartCall(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              Answer &amp; Join All
            </button>
            <button
              type="button"
              onClick={() => {
                stopIncomingRingtone();
                setDismissedRingTs(latestRingPeer.ringRequestedAt || Date.now());
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-200 hover:text-white bg-red-950/60 border border-red-800/70 rounded-lg cursor-pointer"
            >
              <PhoneOff className="w-3.5 h-3.5" />
              Decline
            </button>
          </div>
        </div>
      )}

      {/* Compact Persistent Voice Call Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${
              connected
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                : 'bg-zinc-900 border-zinc-800 text-[#E11D2E]'
            }`}
          >
            {connected ? <Radio className="w-4 h-4 animate-pulse" /> : <PhoneCall className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-xs font-semibold text-white">
                Live Auction Voice Room
              </span>
              {connected ? (
                <span className="font-mono text-[11px] font-semibold text-emerald-400 tabular-nums">
                  {remoteActivePeers.length === 0
                    ? `RINGING ALL... ${formatDuration(callSeconds)}`
                    : `CONNECTED (${activePeers.length} LIVE) · ${formatDuration(callSeconds)}`}
                </span>
              ) : (
                <span className="text-[11px] text-zinc-400">
                  {activePeers.length > 0
                    ? `${activePeers.length} device${activePeers.length === 1 ? '' : 's'} live on call`
                    : 'Multi-Device Voice Call · Everyone Live'}
                </span>
              )}
              {connected && hasMic && !muted && (
                <div
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800"
                  title="Your live microphone input level"
                >
                  <span className="text-[10px] font-mono text-zinc-400">MIC</span>
                  <div className="w-12 h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-400 transition-all duration-100"
                      style={{width: `${Math.max(6, micLevel)}%`}}
                    />
                  </div>
                </div>
              )}
              {connected && wsConnected && (
                <span className="text-[10px] font-mono text-sky-400">Live Relay Ready</span>
              )}
            </div>
            <div className="text-[11px] text-zinc-500 truncate">
              {statusNotice
                ? statusNotice
                : `${identity.displayName} (${
                    identity.role === 'super_admin'
                      ? 'Super Admin'
                      : identity.role === 'admin'
                        ? 'Admin'
                        : identity.role === 'captain'
                          ? `Captain · ${identity.teamTag || identity.teamName}`
                          : identity.role === 'player'
                            ? 'Player'
                            : identity.role === 'viewer'
                              ? 'Visitor'
                              : 'Member'
                  })`}
            </div>
          </div>
        </div>

        {/* Call Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {speakerBlocked && connected && (
            <button
              type="button"
              onClick={handleEnableBlockedSpeakers}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-zinc-950 rounded-lg transition-colors animate-pulse cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              Tap to Enable Call Sound
            </button>
          )}

          {!connected ? (
            <>
              {identity.role === 'viewer' && onChangeViewerName && (
                <input
                  type="text"
                  maxLength={40}
                  aria-label="Your visitor call name"
                  value={visitorNameDraft}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setVisitorNameDraft(nextVal);
                    if (nextVal.trim()) {
                      onChangeViewerName(nextVal);
                    }
                  }}
                  onBlur={() => {
                    const finalName = visitorNameDraft.trim() || 'Live Visitor';
                    setVisitorNameDraft(finalName);
                    onChangeViewerName(finalName);
                  }}
                  placeholder="Your call name..."
                  className="px-2.5 py-1.5 text-xs bg-zinc-900 border border-zinc-700 text-zinc-200 rounded-lg outline-none focus:border-cyan-500 max-w-[140px]"
                />
              )}
              {directCallTargets.length > 0 && (
                <select
                  aria-label="Call target"
                  value={selectedTargetUid}
                  onChange={(e) => setSelectedTargetUid(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-zinc-900 border border-zinc-700 text-zinc-200 rounded-lg outline-none max-w-[180px]"
                >
                  <option value="">All Devices Live</option>
                  {directCallTargets.map((t) => (
                    <option key={t.id} value={t.captainUid}>
                      {t.captainName} ({t.shortCode})
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() => void handleTestCallSound()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 rounded-lg transition-colors cursor-pointer"
                title="Test speaker ringtone sound"
              >
                <Volume2 className="w-3.5 h-3.5 text-sky-400" />
                Test Sound
              </button>

              {activePeers.length > 0 && (
                <button
                  type="button"
                  onClick={() => setExpanded((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 rounded-lg transition-colors cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5 text-emerald-400" />
                  {activePeers.length} Live
                  {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              )}

              <button
                type="button"
                disabled={connecting}
                onClick={() => void handleJoinOrStartCall(activePeers.length > 0)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg transition-colors cursor-pointer"
              >
                <PhoneCall className="w-3.5 h-3.5" />
                {connecting
                  ? 'Connecting...'
                  : activePeers.length > 0
                    ? 'Join Live Call'
                    : 'Call & Ring All'}
              </button>
            </>
          ) : (
            <>
              {!hasMic ? (
                <button
                  type="button"
                  onClick={() => void handleEnableMicMidCall()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white rounded-lg transition-colors cursor-pointer"
                >
                  <Mic className="w-3.5 h-3.5" />
                  Enable Mic
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleToggleMute()}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                    muted
                      ? 'bg-red-950/60 border-red-700/60 text-red-200'
                      : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700 text-white'
                  }`}
                >
                  {muted ? (
                    <MicOff className="w-3.5 h-3.5 text-[#E11D2E]" />
                  ) : (
                    <Mic className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                  {muted ? 'Muted' : 'Mic On'}
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleToggleDeafen()}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                  deafened
                    ? 'bg-amber-950/60 border-amber-700/60 text-amber-200'
                    : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700 text-white'
                }`}
              >
                {deafened ? (
                  <HeadphoneOff className="w-3.5 h-3.5 text-amber-400" />
                ) : (
                  <Headphones className="w-3.5 h-3.5 text-sky-400" />
                )}
                {deafened ? 'Deafened' : 'Speaker On'}
              </button>

              <button
                type="button"
                onClick={() => void handleRingOthers()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 rounded-lg transition-colors cursor-pointer"
              >
                <BellRing className="w-3.5 h-3.5 text-amber-400" />
                Ring All
              </button>

              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 rounded-lg transition-colors cursor-pointer"
              >
                <Users className="w-3.5 h-3.5" />
                {activePeers.length}
                {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>

              <button
                type="button"
                onClick={() => void hangUpCall(false)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#E11D2E] hover:bg-[#c81827] text-white rounded-lg transition-colors cursor-pointer"
              >
                <PhoneOff className="w-3.5 h-3.5" />
                End Call
              </button>
            </>
          )}
        </div>
      </div>

      {/* Expandable Multi-Device Discord / WhatsApp Participant Stage */}
      {expanded && activePeers.length > 0 && (
        <div className="mt-3 pt-3 border-t border-zinc-800/80 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {activePeers.map((peer) => {
            const pid = getPeerId(peer);
            const isSpeaking = Boolean(speakingPeers[pid]) && !peer.muted;
            const isSelf = pid === identity.peerId;
            const rtcState = peerConnStates[pid];
            const rtcAudioFlowing = Boolean(peerAudioActive[pid]);
            const wsRelayFlowing = Date.now() - (wsAudioLastAt[pid] || 0) < 3500;

            return (
              <div
                key={pid}
                className={`rounded-lg px-3 py-2.5 bg-[#121216] border transition-colors flex items-center justify-between gap-2.5 ${
                  isSpeaking ? 'border-emerald-400' : 'border-zinc-800'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-full flex items-center justify-center font-display text-xs font-bold text-white shrink-0 border-2 ${
                      isSpeaking ? 'border-emerald-400' : 'border-zinc-700'
                    }`}
                    style={{backgroundColor: `${peer.accentColor}26`}}
                  >
                    {peer.teamTag || peer.displayName.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate flex items-center gap-1">
                      {peer.displayName}
                      {isSelf && <span className="text-[10px] text-zinc-400">(This Device)</span>}
                    </div>
                    <div className="text-[10px] font-mono text-zinc-400 flex items-center gap-1 truncate">
                      {(peer.role === 'super_admin' || peer.role === 'admin') && (
                        <Shield className="w-3 h-3 text-[#E11D2E] shrink-0" />
                      )}
                      <span className="truncate">{getRoleBadgeLabel(peer)}</span>
                    </div>
                    {!isSelf && connected && (
                      <div className="text-[10px] font-mono mt-0.5">
                        {rtcAudioFlowing || rtcState === 'connected' ? (
                          <span className="text-emerald-400">Live HD (WebRTC)</span>
                        ) : wsRelayFlowing ? (
                          <span className="text-sky-400">Live Audio (Relay)</span>
                        ) : rtcState === 'failed' ? (
                          <span className="text-amber-400">Using Relay / Retrying...</span>
                        ) : (
                          <span className="text-amber-400">Connecting Audio...</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {peer.muted ? (
                    <span title="Muted">
                      <MicOff className="w-3.5 h-3.5 text-[#E11D2E]" />
                    </span>
                  ) : (
                    <span title={isSpeaking ? 'Speaking' : 'Mic active'}>
                      <Mic
                        className={`w-3.5 h-3.5 ${isSpeaking ? 'text-emerald-400' : 'text-zinc-400'}`}
                      />
                    </span>
                  )}
                  {peer.deafened && (
                    <span title="Deafened">
                      <HeadphoneOff className="w-3.5 h-3.5 text-amber-400" />
                    </span>
                  )}
                  {!isSelf && connected && (
                    <button
                      type="button"
                      onClick={() => void handleReconnectPeer(pid)}
                      className="p-1 text-zinc-400 hover:text-sky-400 rounded cursor-pointer"
                      title={`Reconnect audio with ${peer.displayName}`}
                      aria-label={`Reconnect audio with ${peer.displayName}`}
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {isAdmin && !isSelf && (
                    <button
                      type="button"
                      onClick={() => void handleKickPeer(pid)}
                      className="p-1 text-zinc-500 hover:text-[#E11D2E] rounded cursor-pointer"
                      title={`Disconnect ${peer.displayName} from call`}
                      aria-label={`Disconnect ${peer.displayName}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
