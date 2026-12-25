import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { AskMatchPanel } from './AskMatchPanel.jsx';

const ORB_SIZE = 56;
const PANEL_WIDTH = 340;
const POSITION_KEY = 'krikbuzz_ai_orb_position';
const LABEL_WIDTH = 184;
const LABEL_HEIGHT = 32;
const LABEL_GAP = 8;

function CricketBallOrb() {
  return (
    <span className="ai-cricket-ball" aria-hidden="true">
      <span className="ai-cricket-ball-leather">
        <svg className="ai-cricket-ball-seam" viewBox="0 0 56 56" focusable="false">
          <path
            className="ai-cricket-ball-seam-shadow"
            d="M 14 -2 C 18 10, 21 20, 28 28 C 35 36, 39 46, 42 58"
          />
          <path
            className="ai-cricket-ball-seam-highlight"
            d="M 14 -2 C 18 10, 21 20, 28 28 C 35 36, 39 46, 42 58"
          />
          <path
            className="ai-cricket-ball-stitches"
            d="M 11 -2 C 15 10, 18 20, 25 28 C 32 36, 36 46, 39 58"
          />
          <path
            className="ai-cricket-ball-stitches"
            d="M 17 -2 C 21 10, 24 20, 31 28 C 38 36, 42 46, 45 58"
          />
        </svg>
      </span>
    </span>
  );
}

export function MatchAskAssistant({ matchId = 'demo', onAsk }) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [labelWidth, setLabelWidth] = useState(0);
  const [panelBounds, setPanelBounds] = useState(null);
  const dragRef = useRef(null);
  const didDragRef = useRef(false);
  const labelRef = useRef(null);
  const panelRef = useRef(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(POSITION_KEY) || 'null');
      if (
        saved &&
        Number.isFinite(saved.x) &&
        Number.isFinite(saved.y)
      ) {
        setPosition(clampPosition({ x: saved.x, y: saved.y }));
      }
    } catch {
      // Ignore an unavailable or malformed saved position.
    }
  }, []);

  useEffect(() => {
    if (labelRef.current) {
      setLabelWidth(labelRef.current.getBoundingClientRect().width);
    }
  }, []);

  useEffect(() => {
    if (!open || !panelRef.current) {
      setPanelBounds(null);
      return undefined;
    }

    const updateBounds = () => {
      const rect = panelRef.current?.getBoundingClientRect();
      if (rect) {
        setPanelBounds({ right: rect.right, top: rect.top });
      }
    };
    updateBounds();
    const boundsTimeout = window.setTimeout(updateBounds, 250);
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateBounds);
    observer?.observe(panelRef.current);
    window.addEventListener('resize', updateBounds);

    return () => {
      window.clearTimeout(boundsTimeout);
      observer?.disconnect();
      window.removeEventListener('resize', updateBounds);
    };
  }, [open, position?.x, position?.y]);

  function getDefaultPosition() {
    const right = window.innerWidth >= 1024 ? 24 : 16;
    const bottom = window.innerWidth >= 1024 ? 24 : 80;
    return {
      x: Math.max(8, window.innerWidth - ORB_SIZE - right),
      y: Math.max(8, window.innerHeight - ORB_SIZE - bottom),
    };
  }

  function clampPosition(next) {
    return {
      x: Math.max(0, Math.min(next.x, window.innerWidth - ORB_SIZE)),
      y: Math.max(0, Math.min(next.y, window.innerHeight - ORB_SIZE)),
    };
  }

  function savePosition(next) {
    setPosition(next);
    try {
      localStorage.setItem(POSITION_KEY, JSON.stringify(next));
    } catch {
      // The orb remains movable when browser storage is unavailable.
    }
  }

  function openAssistant() {
    setOpen(true);
  }

  function handlePointerDown(event) {
    if (event.button !== 0) return;
    const current = position ? clampPosition(position) : getDefaultPosition();
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      x: current.x,
      y: current.y,
    };
    didDragRef.current = false;
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event) {
    if (!dragRef.current) return;
    const deltaX = event.clientX - dragRef.current.startX;
    const deltaY = event.clientY - dragRef.current.startY;
    if (Math.abs(deltaX) > 4 || Math.abs(deltaY) > 4) didDragRef.current = true;
    if (didDragRef.current) {
      setPosition(
        clampPosition({
          x: dragRef.current.x + deltaX,
          y: dragRef.current.y + deltaY,
        })
      );
    }
  }

  function handlePointerUp(event) {
    if (!dragRef.current) return;
    if (didDragRef.current) {
      savePosition(
        clampPosition({
          x: dragRef.current.x + event.clientX - dragRef.current.startX,
          y: dragRef.current.y + event.clientY - dragRef.current.startY,
        })
      );
    }
    dragRef.current = null;
    setDragging(false);
  }

  function handleOrbClick() {
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    setOpen((value) => !value);
  }

  function handleOrbKeyDown(event) {
    const offsets = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const offset = offsets[event.key];
    if (!offset) return;
    event.preventDefault();
    const current = position ? clampPosition(position) : getDefaultPosition();
    const step = event.shiftKey ? 40 : 16;
    savePosition(
      clampPosition({
        x: current.x + offset[0] * step,
        y: current.y + offset[1] * step,
      })
    );
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape' && open) setOpen(false);
  }

  const visiblePosition = position ? clampPosition(position) : null;
  const orbStyle = visiblePosition
    ? {
        left: `min(${visiblePosition.x}px, calc(100vw - ${ORB_SIZE}px))`,
        top: `min(${visiblePosition.y}px, calc(100dvh - ${ORB_SIZE}px))`,
        right: 'auto',
        bottom: 'auto',
      }
    : undefined;
  let labelStyle;
  if (position) {
    const pillWidth = labelWidth || LABEL_WIDTH;
    const placeAbove = position.y >= LABEL_HEIGHT + LABEL_GAP + 8;
    labelStyle = {
      left: `max(8px, min(${position.x + ORB_SIZE - pillWidth}px, calc(100vw - ${pillWidth}px)))`,
      top: placeAbove
        ? `max(8px, min(${position.y - LABEL_HEIGHT - LABEL_GAP}px, calc(100dvh - ${ORB_SIZE + LABEL_GAP + LABEL_HEIGHT}px)))`
        : `max(8px, min(${position.y + ORB_SIZE + LABEL_GAP}px, calc(100dvh - ${LABEL_HEIGHT + 8}px)))`,
      right: 'auto',
      bottom: 'auto',
    };
  }
  if (open && panelBounds) {
    const pillWidth = labelWidth || LABEL_WIDTH;
    labelStyle = {
      left: `max(8px, min(${panelBounds.right - pillWidth}px, calc(100vw - ${pillWidth}px)))`,
      top: `${Math.max(8, panelBounds.top - LABEL_HEIGHT - LABEL_GAP)}px`,
      right: 'auto',
      bottom: 'auto',
    };
  }
  let panelStyle;
  if (visiblePosition) {
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const panelLeft = Math.max(
      8,
      Math.min(
        visiblePosition.x + ORB_SIZE / 2 - PANEL_WIDTH / 2,
        viewportWidth - PANEL_WIDTH - 8
      )
    );
    const roomAbove = Math.max(0, visiblePosition.y - 8);
    const roomBelow = Math.max(0, viewportHeight - visiblePosition.y - ORB_SIZE - 8);
    const placeAbove = roomAbove > roomBelow;
    const availableHeight = Math.max(120, Math.max(roomAbove, roomBelow));
    panelStyle = {
      left: `max(8px, min(${panelLeft}px, calc(100vw - ${PANEL_WIDTH + 16}px)))`,
      right: 'auto',
      top: placeAbove
        ? 'auto'
        : `max(8px, min(${visiblePosition.y + ORB_SIZE + 8}px, calc(100dvh - 11rem)))`,
      bottom: placeAbove
        ? `max(8px, min(${viewportHeight - visiblePosition.y + 8}px, calc(100dvh - 11rem)))`
        : 'auto',
      maxHeight: `min(${availableHeight}px, calc(100dvh - 11rem))`,
      '--ai-match-panel-content-height': `${Math.max(
        80,
        Math.min(viewportHeight - 240, availableHeight - 64)
      )}px`,
    };
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-50" onKeyDown={handleKeyDown}>
      <button
        ref={labelRef}
        type="button"
        onClick={openAssistant}
        style={labelStyle}
        className={`ai-match-label pointer-events-auto ${
          visiblePosition
            ? 'fixed'
            : 'fixed right-4 bottom-36 lg:right-6 lg:bottom-[5.5rem]'
        }`}
        aria-label="Got a cricket question? Open AI Match Ask"
      >
        Got a cricket question?
      </button>
      <button
        type="button"
        onClick={handleOrbClick}
        onKeyDown={handleOrbKeyDown}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{ ...orbStyle, touchAction: 'none' }}
        aria-label={`${open ? 'Close' : 'Open'} AI Match Ask assistant. Drag to move, or use arrow keys.`}
        aria-expanded={open}
        aria-controls="ai-match-ask-panel"
        aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
        title="Drag to move · Click to ask"
        className={`ai-match-orb pointer-events-auto ${
          visiblePosition ? 'fixed' : 'fixed bottom-20 right-4 lg:bottom-6 lg:right-6'
        } ${dragging ? 'ai-match-orb-dragging' : ''}`}
      >
        <CricketBallOrb />
      </button>

      <section
        ref={panelRef}
        id="ai-match-ask-panel"
        className={`ai-match-panel fixed bottom-36 right-4 w-[calc(100vw-2rem)] max-w-[340px] lg:bottom-20 lg:right-6 ${
          open ? 'ai-match-panel-open' : ''
        }`}
        style={panelStyle}
        role="dialog"
        aria-label="AI Match Ask"
        aria-hidden={!open}
      >
        <header className="flex items-center gap-2.5 border-b border-white/10 px-4 py-3">
          <span className="ai-match-orb ai-match-orb-small">
            <CricketBallOrb />
          </span>
          <h2 className="ai-match-wordmark text-sm font-extrabold tracking-[0.12em]">
            AI MATCH ASK
          </h2>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close AI Match Ask assistant"
            className="ml-auto rounded-lg p-1.5 text-white/65 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>
        <div className="ai-match-panel-content px-4 py-3">
          <AskMatchPanel matchId={matchId} onAsk={onAsk} />
        </div>
      </section>
    </div>
  );
}
