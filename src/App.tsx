import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  Map as MapIcon,
  OctagonX,
  RotateCcw,
  Sun,
  Sunrise,
  Sunset,
  Volume2,
  VolumeX,
  ArrowUp,
  ArrowDown,
  Send,
  X,
} from 'lucide-react';
import { TownMap } from './components/TownMap';
import { BikeGameEngine } from './game/engine';
import {
  BIKE_COLORS,
  BikeColorId,
  CameraMode,
  ControlState,
  DistrictDef,
  HudSnapshot,
  NpcId,
  TimeOfDay,
} from './game/types';

const INITIAL_HUD: HudSnapshot = {
  speedKmh: 0,
  distanceKm: 0,
  headingDeg: 0,
  x: 2.6,
  z: 34,
  isBraking: false,
  isSprinting: false,
  currentDistrict: 'Plaza Mayor',
  visitedIds: ['plaza'],
  totalDistricts: 5,
  newlyDiscovered: null,
  started: false,
  speedRatio: 0,
  steerDeg: 0,
  gearLabel: 'N',
  score: 100,
  lastPenalty: null,
  inCity: true,
  gameOver: false,
  gameOverReason: null,
  npcs: [],
  nearbyNpcId: null,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<BikeGameEngine | null>(null);
  const chatFormRef = useRef<HTMLFormElement | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [districts, setDistricts] = useState<DistrictDef[]>([]);
  const [cameraMode, setCameraMode] = useState<CameraMode>('chase');
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('afternoon');
  const [bikeColor, setBikeColor] = useState<BikeColorId>('teal');
  const [muted, setMuted] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [mapOpen, setMapOpen] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [manualChatNpcId, setManualChatNpcId] = useState<NpcId | null>(null);
  const [dismissedNearbyId, setDismissedNearbyId] = useState<NpcId | null>(null);
  const [chatText, setChatText] = useState('');
  const [chatFocused, setChatFocused] = useState(false);

  const openChatForNpc = useCallback((npcId: NpcId) => {
    setDismissedNearbyId(null);
    setManualChatNpcId(npcId);
    engineRef.current?.engageNpcSocialStop(npcId);
    window.setTimeout(() => {
      chatInputRef.current?.focus();
    }, 0);
  }, []);

  const closeChat = useCallback((dismissProximity = false, currentNearbyId: NpcId | null = null, closingNpcId: NpcId | null = null) => {
    chatInputRef.current?.blur();
    setChatFocused(false);
    setManualChatNpcId(null);
    if (dismissProximity && currentNearbyId) {
      setDismissedNearbyId(currentNearbyId);
    }
    engineRef.current?.releaseNpcSocialStop(closingNpcId ?? currentNearbyId);
    engineRef.current?.setKeyboardEnabled(true);
    engineRef.current?.focusCanvas();
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new BikeGameEngine(
      container,
      (snapshot) => setHud(snapshot),
      () => setContextLost(true),
      (npcId) => openChatForNpc(npcId)
    );
    engineRef.current = engine;
    setDistricts(engine.getDistricts());

    const handleGlobalKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.code === 'KeyH') {
        setDockOpen((prev) => !prev);
      } else if (e.code === 'KeyM') {
        setMapOpen((prev) => !prev);
      } else if (e.code === 'KeyC') {
        setCameraMode((prev) => {
          const next: CameraMode = prev === 'chase' ? 'first' : prev === 'first' ? 'overview' : 'chase';
          engineRef.current?.setCameraMode(next);
          return next;
        });
      }
    };
    window.addEventListener('keydown', handleGlobalKey);

    return () => {
      window.removeEventListener('keydown', handleGlobalKey);
      engine.dispose();
      engineRef.current = null;
    };
  }, [openChatForNpc]);

  // Reset proximity dismissal once the player rides away from that NPC
  useEffect(() => {
    if (dismissedNearbyId && hud.nearbyNpcId !== dismissedNearbyId) {
      setDismissedNearbyId(null);
    }
  }, [hud.nearbyNpcId, dismissedNearbyId]);

  const activeChatNpcId: NpcId | null =
    hud.started && !hud.gameOver
      ? manualChatNpcId ??
        (hud.nearbyNpcId && hud.nearbyNpcId !== dismissedNearbyId ? hud.nearbyNpcId : null)
      : null;

  const activeChatNpc = activeChatNpcId
    ? hud.npcs.find((n) => n.id === activeChatNpcId) ?? null
    : null;

  useEffect(() => {
    engineRef.current?.setActiveChatNpc(activeChatNpcId);
  }, [activeChatNpcId]);

  // Close manual chat / re-enable keyboard when clicking outside the chat bar
  useEffect(() => {
    if (!chatFocused && !manualChatNpcId) return;
    const handleOutsidePointerDown = (e: PointerEvent) => {
      if (chatFormRef.current && chatFormRef.current.contains(e.target as Node)) {
        return;
      }
      if (chatFocused) {
        chatInputRef.current?.blur();
        setChatFocused(false);
        engineRef.current?.setKeyboardEnabled(true);
      }
      if (manualChatNpcId) {
        engineRef.current?.releaseNpcSocialStop(manualChatNpcId);
        setManualChatNpcId(null);
      }
    };
    document.addEventListener('pointerdown', handleOutsidePointerDown);
    return () => document.removeEventListener('pointerdown', handleOutsidePointerDown);
  }, [chatFocused, manualChatNpcId]);

  const handleChatSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!activeChatNpcId) return;
      const trimmed = chatText.trim();
      if (!trimmed) return;
      const sent = engineRef.current?.sendNpcMessage(activeChatNpcId, trimmed);
      if (!sent) return;
      setChatText('');
      chatInputRef.current?.blur();
      setChatFocused(false);
      engineRef.current?.setKeyboardEnabled(true);
      engineRef.current?.focusCanvas();
    },
    [activeChatNpcId, chatText]
  );

  const handleStart = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    engineRef.current?.start();
  }, []);

  const handleCameraChange = useCallback((mode: CameraMode) => {
    setCameraMode(mode);
    engineRef.current?.setCameraMode(mode);
  }, []);

  const handleTimeChange = useCallback((tod: TimeOfDay) => {
    setTimeOfDay(tod);
    engineRef.current?.setTimeOfDay(tod);
  }, []);

  const handleColorChange = useCallback((color: BikeColorId) => {
    setBikeColor(color);
    engineRef.current?.setBikeColor(color);
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      engineRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const handleRingBell = useCallback(() => {
    engineRef.current?.ringBell();
  }, []);

  const handleReset = useCallback(() => {
    setManualChatNpcId(null);
    setDismissedNearbyId(null);
    setChatText('');
    setChatFocused(false);
    engineRef.current?.setKeyboardEnabled(true);
    engineRef.current?.resetRide();
  }, []);

  const handleNewGame = useCallback(() => {
    setManualChatNpcId(null);
    setDismissedNearbyId(null);
    setChatText('');
    setChatFocused(false);
    setMapOpen(false);
    engineRef.current?.setKeyboardEnabled(true);
    engineRef.current?.startNewGame();
  }, []);

  const bindVirtualControl = useCallback((key: keyof ControlState) => {
    const release = () => engineRef.current?.setVirtualControl(key, false);
    return {
      onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
        e.preventDefault();
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore if capture is unsupported
        }
        engineRef.current?.setVirtualControl(key, true);
      },
      onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // ignore
        }
        release();
      },
      onPointerCancel: release,
      onLostPointerCapture: release,
    };
  }, []);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#a8cfe8] text-slate-900">
      {/* Dedicated WebGL Canvas Container */}
      <div ref={mountRef} className="absolute inset-0 z-0" />

      {/* Overhead Name Tags, Mood/Energy & Speech Bubbles for Autonomous NPCs */}
      <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden">
        {hud.npcs.map((npc) => {
          if (!npc.visible) return null;
          const hasBubble = npc.bubbleLoading || Boolean(npc.bubbleText) || Boolean(npc.bubbleError);
          return (
            <div
              key={npc.id}
              className="absolute left-0 top-0 flex flex-col items-center will-change-transform"
              style={{
                transform: `translate3d(${npc.screenX}px, ${npc.screenY}px, 0) translate(-50%, -100%)`,
              }}
            >
              {hasBubble && (
                <div
                  className={`relative mb-1.5 max-w-[240px] rounded-xl border px-3 py-2 text-center text-xs leading-snug shadow-md ${
                    npc.bubbleError && !npc.bubbleText
                      ? 'border-rose-200 bg-rose-50/95 text-rose-800'
                      : npc.bubbleError && npc.bubbleText
                        ? 'border-amber-200 bg-amber-50/96 text-slate-900'
                        : npc.bubbleKind === 'peer'
                          ? 'border-slate-900/10 bg-[#faf7f0]/95 text-slate-800'
                          : 'border-slate-900/12 bg-white/96 text-slate-900'
                  }`}
                  role={npc.bubbleError && !npc.bubbleText ? 'alert' : 'status'}
                >
                  {npc.bubbleLoading ? (
                    <span className="inline-flex items-center gap-1 text-slate-500">
                      Pensando...
                    </span>
                  ) : npc.bubbleError && npc.bubbleText ? (
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[10px] font-semibold text-amber-800">
                        {npc.bubbleError}
                      </span>
                      <span>{npc.bubbleText}</span>
                    </div>
                  ) : npc.bubbleError ? (
                    <span>{npc.bubbleError}</span>
                  ) : (
                    <span>{npc.bubbleText}</span>
                  )}
                  <span
                    aria-hidden="true"
                    className={`absolute -bottom-1.5 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rotate-45 border-b border-r ${
                      npc.bubbleError && !npc.bubbleText
                        ? 'border-rose-200 bg-rose-50/95'
                        : npc.bubbleError && npc.bubbleText
                          ? 'border-amber-200 bg-amber-50/96'
                          : npc.bubbleKind === 'peer'
                            ? 'border-slate-900/10 bg-[#faf7f0]/95'
                            : 'border-slate-900/12 bg-white/96'
                    }`}
                  />
                </div>
              )}

              <button
                type="button"
                onClick={() => openChatForNpc(npc.id)}
                title={`Hablar con ${npc.name}`}
                className={`pointer-events-auto flex flex-col items-center whitespace-nowrap rounded-lg px-2 py-0.5 text-center shadow-sm transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-teal-700 ${
                  activeChatNpcId === npc.id
                    ? 'bg-white ring-2 ring-[#0d7a73]'
                    : 'bg-white/88'
                }`}
              >
                <span className="text-[11px] font-bold leading-tight text-slate-900">
                  {npc.name}
                </span>
                <span className="text-[10px] font-medium leading-tight text-slate-600 tabular-nums">
                  {npc.mood} · {npc.energy}%
                </span>
              </button>
            </div>
          );
        })}
      </div>

      {/* WebGL Context Loss Fallback */}
      {contextLost && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#dce7ef] px-6 text-center">
          <h2 className="font-display text-2xl font-semibold text-slate-900">
            Se interrumpió el gráfico 3D
          </h2>
          <p className="mt-2 max-w-md text-sm text-slate-600">
            Recarga la página para volver a recorrer Barrio del Sol en bicicleta.
          </p>
        </div>
      )}

      {/* Minimal Top-Left Identity & District Readout (Unboxed, Zero Pills) */}
      <header className="pointer-events-none fixed left-5 top-4 z-20 flex flex-col">
        <h1 className="font-display text-xl font-bold leading-tight tracking-tight text-slate-900 drop-shadow-[0_1px_4px_rgba(255,255,255,0.85)]">
          Barrio del Sol
        </h1>
        {hud.started && (
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-slate-800 drop-shadow-[0_1px_3px_rgba(255,255,255,0.9)]">
            <span>{hud.currentDistrict}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {hud.visitedIds.length}/{hud.totalDistricts} barrios
            </span>
            <span aria-hidden="true">·</span>
            <span
              className={
                hud.inCity && hud.speedKmh > 15
                  ? 'font-semibold text-rose-700'
                  : 'text-slate-700'
              }
            >
              {hud.inCity ? 'Ciudad · Máx. 15 km/h' : 'Campo · Sin límite'}
            </span>
          </div>
        )}
      </header>

      {/* Top-Right Score Counter (Clean, always visible while riding) */}
      {hud.started && (
        <div
          className="pointer-events-none fixed right-5 top-4 z-20 flex flex-col items-end"
          aria-live="polite"
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleNewGame}
              title="Terminar partida e iniciar una nueva"
              aria-label="Terminar juego e iniciar uno nuevo"
              className="pointer-events-auto inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-900/10 bg-white/92 px-3 text-xs font-semibold text-slate-700 shadow-sm transition-colors hover:bg-rose-50 hover:text-rose-800 hover:border-rose-200 focus-visible:outline-2 focus-visible:outline-teal-700 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Nuevo juego</span>
            </button>
            <div className="flex items-baseline gap-1.5 rounded-xl border border-slate-900/10 bg-white/92 px-3.5 py-1.5 shadow-sm">
              <span className="text-xs font-medium text-slate-600">Puntos</span>
              <span
                className={`font-mono text-xl font-semibold leading-none tabular-nums ${
                  hud.score === 0
                    ? 'text-rose-700'
                    : hud.score <= 50
                      ? 'text-amber-800'
                      : 'text-slate-900'
                }`}
              >
                {hud.score}
              </span>
            </div>
          </div>
          {hud.lastPenalty && (
            <div
              key={hud.lastPenalty.id}
              className="mt-1.5 rounded-lg border border-rose-200 bg-rose-50/95 px-2.5 py-1 text-xs font-semibold text-rose-800 shadow-sm tabular-nums"
              role="status"
            >
              {hud.lastPenalty.source === 'car'
                ? 'Choque con auto · Puntos en 0'
                : hud.lastPenalty.source === 'person'
                  ? `−${hud.lastPenalty.amount} · Choque con persona`
                  : hud.lastPenalty.source === 'speed'
                    ? `−${hud.lastPenalty.amount} · Exceso de velocidad`
                    : `−${hud.lastPenalty.amount} · Choque con objeto`}
            </div>
          )}
        </div>
      )}

      {/* District Discovery Toast */}
      {hud.newlyDiscovered && hud.started && (
        <div
          className="pointer-events-none fixed left-1/2 top-5 z-30 -translate-x-1/2 rounded-xl border border-slate-900/10 bg-white/95 px-5 py-2.5 text-center shadow-md"
          role="status"
          aria-live="polite"
        >
          <div className="text-[11px] font-medium text-teal-800">Barrio descubierto</div>
          <div className="font-display text-base font-semibold text-slate-900">
            {hud.newlyDiscovered.name}
          </div>
          <div className="text-xs text-slate-600">{hud.newlyDiscovered.subtitle}</div>
        </div>
      )}

      {/* Landing Start Overlay (Open Viewport, Live Town Behind) */}
      {!hud.started && (
        <div className="pointer-events-none fixed inset-x-0 bottom-8 z-30 flex justify-center px-4 sm:bottom-12">
          <div className="pointer-events-auto flex w-full max-w-lg flex-col items-center rounded-2xl border border-slate-900/12 bg-white/94 px-6 py-6 text-center shadow-xl">
            <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 text-balance sm:text-4xl">
              Paseo por el vecindario
            </h2>
            <p className="mt-2 max-w-sm text-sm leading-relaxed text-slate-600">
              Recorre calles tranquilas, plazas, el parque del lago y el mercado a tu propio ritmo en bicicleta.
            </p>

            <button
              type="button"
              onClick={handleStart}
              className="mt-5 inline-flex h-11 items-center justify-center rounded-lg bg-[#0d7a73] px-7 text-sm font-semibold text-white transition-colors hover:bg-[#09615b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0d7a73] whitespace-nowrap"
            >
              Comenzar paseo
            </button>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-slate-500">
              <span>W / ↑ Pedalear</span>
              <span aria-hidden="true">·</span>
              <span>S / ↓ Frenar o retroceder</span>
              <span aria-hidden="true">·</span>
              <span>A / D o ← / → Girar</span>
              <span aria-hidden="true">·</span>
              <span>Espacio Freno de mano</span>
              <span aria-hidden="true">·</span>
              <span>B Timbre</span>
            </div>
          </div>
        </div>
      )}

      {/* Toggleable Compact Town Map */}
      {hud.started && mapOpen && (
        <TownMap
          x={hud.x}
          z={hud.z}
          headingDeg={hud.headingDeg}
          districts={districts}
          visitedIds={hud.visitedIds}
          onClose={() => setMapOpen(false)}
        />
      )}

      {/* Game Over Overlay */}
      {hud.started && hud.gameOver && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/35 px-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="game-over-title"
        >
          <div className="flex w-full max-w-sm flex-col items-center rounded-2xl border border-slate-900/12 bg-white/95 px-6 py-6 text-center shadow-2xl">
            <h2
              id="game-over-title"
              className="font-display text-2xl font-bold tracking-tight text-slate-900"
            >
              Juego terminado
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              {hud.gameOverReason === 'car'
                ? 'Chocaste con un auto y tus puntos llegaron a 0.'
                : 'Tus puntos llegaron a 0.'}
            </p>
            <div className="mt-4 flex items-center gap-3 text-xs font-medium text-slate-600">
              <span className="tabular-nums">0 puntos</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{hud.distanceKm.toFixed(2)} km recorridos</span>
            </div>
            <button
              type="button"
              onClick={handleReset}
              className="mt-5 inline-flex h-11 items-center justify-center rounded-lg bg-[#0d7a73] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#09615b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0d7a73] whitespace-nowrap"
            >
              Volver a intentar
            </button>
          </div>
        </div>
      )}

      {/* Touch / Click Riding Controls (Always Accessible When Riding & Dock Open) */}
      {hud.started && !hud.gameOver && dockOpen && (
        <>
          <div className="pointer-events-none fixed bottom-28 left-4 z-20 flex items-center gap-2 sm:bottom-24 sm:left-6">
            <button
              type="button"
              aria-label="Girar a la izquierda"
              className="pointer-events-auto flex h-12 w-12 touch-none select-none items-center justify-center rounded-xl border border-slate-900/12 bg-white/92 text-slate-800 shadow-sm active:scale-95 active:bg-teal-50 sm:h-11 sm:w-11"
              {...bindVirtualControl('left')}
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              aria-label="Girar a la derecha"
              className="pointer-events-auto flex h-12 w-12 touch-none select-none items-center justify-center rounded-xl border border-slate-900/12 bg-white/92 text-slate-800 shadow-sm active:scale-95 active:bg-teal-50 sm:h-11 sm:w-11"
              {...bindVirtualControl('right')}
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>

          <div className="pointer-events-none fixed bottom-28 right-4 z-20 flex items-center gap-2 sm:bottom-24 sm:right-6">
            <button
              type="button"
              aria-label="Frenar"
              className="pointer-events-auto flex h-12 touch-none select-none items-center gap-1.5 rounded-xl border border-slate-900/12 bg-white/92 px-3 text-xs font-semibold text-slate-800 shadow-sm active:scale-95 active:bg-rose-50 active:text-rose-700 sm:h-11"
              {...bindVirtualControl('handbrake')}
            >
              <ArrowDown className="h-4 w-4" />
              <span>Frenar</span>
            </button>
            <button
              type="button"
              aria-label="Aumentar velocidad"
              className="pointer-events-auto flex h-12 touch-none select-none items-center gap-1.5 rounded-xl border border-teal-800/20 bg-[#0d7a73] px-3.5 text-xs font-semibold text-white shadow-sm active:scale-95 active:bg-[#09615b] sm:h-11"
              {...bindVirtualControl('accelerate')}
            >
              <ArrowUp className="h-4 w-4" />
              <span>Pedal</span>
            </button>
          </div>
        </>
      )}

      {/* Discreet Interactive NPC Chat Bar */}
      {activeChatNpc && (
        <form
          ref={chatFormRef}
          onSubmit={handleChatSubmit}
          className={`fixed left-1/2 z-30 flex w-[min(430px,calc(100vw-2rem))] -translate-x-1/2 items-center gap-2 rounded-xl border border-slate-900/14 bg-white/95 px-3 py-2 shadow-lg transition-[bottom] duration-200 ${
            dockOpen ? 'bottom-[104px] sm:bottom-[92px]' : 'bottom-12'
          }`}
          role="region"
          aria-label={`Chat con ${activeChatNpc.name}`}
        >
          <span className="shrink-0 text-xs font-bold text-[#0d7a73]">
            {activeChatNpc.name}
          </span>
          <input
            ref={chatInputRef}
            type="text"
            value={chatText}
            maxLength={240}
            onChange={(e) => {
              setChatText(e.target.value);
              if (activeChatNpcId) {
                engineRef.current?.notifyNpcTyping(activeChatNpcId);
              }
            }}
            onFocus={() => {
              setChatFocused(true);
              engineRef.current?.setKeyboardEnabled(false);
              if (activeChatNpcId) {
                engineRef.current?.notifyNpcTyping(activeChatNpcId);
              }
            }}
            onBlur={() => {
              setChatFocused(false);
              engineRef.current?.setKeyboardEnabled(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                closeChat(true, hud.nearbyNpcId, activeChatNpcId);
              }
            }}
            placeholder={`Escríbele a ${activeChatNpc.name}...`}
            aria-label={`Mensaje para ${activeChatNpc.name}`}
            className="min-w-0 flex-1 bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none sm:text-sm"
          />
          <button
            type="submit"
            disabled={!chatText.trim()}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[#0d7a73] px-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#09615b] disabled:opacity-40 whitespace-nowrap"
          >
            <Send className="h-3.5 w-3.5" />
            <span>Enviar</span>
          </button>
          <button
            type="button"
            onClick={() => closeChat(true, hud.nearbyNpcId, activeChatNpcId)}
            aria-label="Cerrar chat"
            title="Cerrar (Escape)"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </form>
      )}

      {/* Unified Collapsible Bottom Control Dock */}
      {hud.started && (
        <div
          className={`fixed bottom-3 left-1/2 z-20 flex w-[min(940px,96vw)] -translate-x-1/2 flex-col items-center transition-transform duration-200 ${
            dockOpen ? 'translate-y-0' : 'translate-y-[calc(100%-30px)]'
          }`}
        >
          {/* Collapse / Expand Handle */}
          <button
            type="button"
            onClick={() => setDockOpen((prev) => !prev)}
            className="mb-1 inline-flex h-7 items-center gap-1 rounded-t-lg border border-b-0 border-slate-900/12 bg-white/92 px-3 text-[11px] font-medium text-slate-700 shadow-sm transition-colors hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-teal-700 whitespace-nowrap"
          >
            {dockOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
            <span>{dockOpen ? 'Ocultar panel' : 'Mostrar panel'}</span>
          </button>

          {/* Main Dock Bar (No backdrop-blur over WebGL!) */}
          <div className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-slate-900/12 bg-white/94 px-4 py-2.5 shadow-lg">
            {/* Speedometer & Distance */}
            <div className="flex items-center gap-3">
              <div className="flex items-baseline gap-1">
                <span
                  className={`font-mono text-2xl font-semibold leading-none tabular-nums ${
                    hud.inCity && hud.speedKmh > 15 ? 'text-rose-700' : 'text-slate-900'
                  }`}
                >
                  {hud.speedKmh}
                </span>
                <span className="text-[11px] font-medium text-slate-500">km/h</span>
              </div>

              <div className="hidden h-7 w-px bg-slate-200 sm:block" aria-hidden="true" />

              <div className="hidden flex-col gap-1 sm:flex">
                <div className="flex items-center justify-between gap-3 text-[11px] text-slate-600">
                  <span className="tabular-nums">{hud.distanceKm.toFixed(2)} km</span>
                  {hud.isBraking ? (
                    <span className="inline-flex items-center gap-0.5 font-semibold text-rose-700">
                      <OctagonX className="h-3 w-3" />
                      Freno
                    </span>
                  ) : (
                    <span>Marcha {hud.gearLabel}</span>
                  )}
                </div>
                <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className={`h-full transition-[width] duration-75 ${
                      hud.isBraking || (hud.inCity && hud.speedKmh > 15)
                        ? 'bg-rose-600'
                        : hud.isSprinting
                          ? 'bg-amber-600'
                          : 'bg-[#0d7a73]'
                    }`}
                    style={{ width: `${Math.round(hud.speedRatio * 100)}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Camera View Selector */}
            <div className="flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5" role="group" aria-label="Vista de cámara">
              <Eye className="mx-1.5 hidden h-3.5 w-3.5 text-slate-500 md:block" aria-hidden="true" />
              {(
                [
                  { id: 'chase', label: 'Detrás' },
                  { id: 'first', label: 'Manillar' },
                  { id: 'overview', label: 'Vista alta' },
                ] as { id: CameraMode; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleCameraChange(opt.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-teal-700 ${
                    cameraMode === opt.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Time of Day Selector */}
            <div className="hidden items-center gap-0.5 rounded-lg bg-slate-100 p-0.5 lg:flex" role="group" aria-label="Hora del día">
              {(
                [
                  { id: 'morning', label: 'Mañana', Icon: Sunrise },
                  { id: 'afternoon', label: 'Tarde', Icon: Sun },
                  { id: 'sunset', label: 'Atardecer', Icon: Sunset },
                ] as { id: TimeOfDay; label: string; Icon: typeof Sun }[]
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleTimeChange(id)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-teal-700 ${
                    timeOfDay === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {/* Bike Color Swatches */}
            <div className="hidden items-center gap-1.5 md:flex" role="group" aria-label="Color de la bicicleta">
              {BIKE_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  title={c.label}
                  aria-label={`Color ${c.label}`}
                  onClick={() => handleColorChange(c.id)}
                  className={`h-4 w-4 rounded-full transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                    bikeColor === c.id ? 'ring-2 ring-slate-900 ring-offset-1' : 'ring-1 ring-slate-900/15'
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
            </div>

            {/* Utility Action Buttons */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleRingBell}
                title="Tocar timbre (B)"
                aria-label="Tocar timbre"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-teal-700"
              >
                <Bell className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setMapOpen((prev) => !prev)}
                title="Mapa del pueblo (M)"
                aria-label="Mostrar u ocultar mapa"
                aria-pressed={mapOpen}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-teal-700 ${
                  mapOpen
                    ? 'border-[#0d7a73] bg-[#0d7a73] text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-950'
                }`}
              >
                <MapIcon className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleToggleMute}
                title={muted ? 'Activar sonido' : 'Silenciar'}
                aria-label={muted ? 'Activar sonido' : 'Silenciar sonido'}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-teal-700"
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={handleReset}
                title="Volver a la plaza (R)"
                aria-label="Volver a la plaza"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-950 focus-visible:outline-2 focus-visible:outline-teal-700"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
