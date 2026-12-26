import React, { useRef, useState } from 'react';
import { PlayingCard } from './PlayingCard.jsx';

/**
 * 2 Satırlı Akıllı Kart Yelpazesi + Hatasız Dokunma (Pointer Tracking)
 * - 9+ kartta 2 dengeli satır, 8 ve altında tek satır.
 * - Sadece basılan kartın cardId ve pointerId'sini takip eder; parmak başka karta kayarsa iptal eder.
 * - İlk dokunuşta kart yukarı kalkar (önizleme), ikinci dokunuşta veya aynı kartta >35px yukarı kaydırınca oynanır.
 */
export function HandFan({
  hand = [],
  legalIds = [],
  isMyPlayTurn = false,
  isBurying = false,
  selectedIds = [],
  onToggleSelect,
  onPlayCard,
}) {
  const gestureRef = useRef(null);
  const [dragLift, setDragLift] = useState({ cardId: null, dy: 0 });

  if (!hand.length) {
    return <div className="h-24" />;
  }

  const twoRows = hand.length >= 9;
  const splitIdx = Math.ceil(hand.length / 2);
  const rows = twoRows ? [hand.slice(0, splitIdx), hand.slice(splitIdx)] : [hand];

  const getOverlapPx = (len) => {
    if (len <= 5) return -6;
    if (len <= 7) return -12;
    if (len === 8) return -16;
    return -18;
  };

  const handlePointerDown = (e, card, interactive) => {
    if (!interactive) return;
    if (e.button !== undefined && e.button !== 0) return;

    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // ignore pointer capture issues on older browsers
    }

    gestureRef.current = {
      cardId: card.id,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      cancelled: false,
    };
    setDragLift({ cardId: card.id, dy: 0 });
  };

  const handlePointerMove = (e, card) => {
    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId || g.cardId !== card.id || g.cancelled) {
      return;
    }

    const dx = e.clientX - g.startX;
    const upY = g.startY - e.clientY; // yukarı kaydırma pozitif

    // Parmak yan tarafa başka bir kartın üzerine kaydıysa iptal et
    const hitEl =
      typeof document !== 'undefined'
        ? document.elementFromPoint(e.clientX, e.clientY)
        : null;
    const hitCardEl = hitEl?.closest?.('[data-card-id]');
    const hitId = hitCardEl ? Number(hitCardEl.getAttribute('data-card-id')) : null;

    if ((hitId !== null && hitId !== card.id && upY < 28) || (Math.abs(dx) > 40 && upY < 20)) {
      g.cancelled = true;
      setDragLift({ cardId: null, dy: 0 });
      return;
    }

    if (!isBurying && isMyPlayTurn && upY > 4) {
      setDragLift({ cardId: card.id, dy: Math.min(upY, 56) });
    }
  };

  const handlePointerUp = (e, card) => {
    const g = gestureRef.current;
    setDragLift({ cardId: null, dy: 0 });
    gestureRef.current = null;

    if (!g || g.pointerId !== e.pointerId || g.cardId !== card.id || g.cancelled) {
      return;
    }

    const dx = e.clientX - g.startX;
    const upY = g.startY - e.clientY;

    // Bırakma anında başka bir kartın üzerindeyse (ve yukarı fırlatma değilse) iptal et
    const hitEl =
      typeof document !== 'undefined'
        ? document.elementFromPoint(e.clientX, e.clientY)
        : null;
    const hitCardEl = hitEl?.closest?.('[data-card-id]');
    const hitId = hitCardEl ? Number(hitCardEl.getAttribute('data-card-id')) : null;

    if (hitId !== null && hitId !== card.id && upY <= 35) {
      return;
    }

    if (isBurying) {
      if (Math.hypot(dx, upY) < 26) {
        onToggleSelect?.(card.id);
      }
      return;
    }

    if (!isMyPlayTurn || !legalIds.includes(card.id)) return;

    // Aynı kartta >35px yukarı kaydırıldıysa doğrudan oyna
    if (upY > 35 && Math.abs(dx) < 55) {
      onPlayCard?.(card.id);
      return;
    }

    // Normal dokunuş: ilk dokunuşta önizleme (yukarı kalkar), ikinci dokunuşta oynar
    if (Math.hypot(dx, upY) < 24) {
      if (selectedIds.includes(card.id)) {
        onPlayCard?.(card.id);
      } else {
        onToggleSelect?.(card.id);
      }
    }
  };

  const handlePointerCancel = () => {
    gestureRef.current = null;
    setDragLift({ cardId: null, dy: 0 });
  };

  return (
    <div className="w-full px-1.5 pt-3 pb-1.5 select-none">
      {rows.map((row, rowIdx) => {
        const overlap = getOverlapPx(row.length);
        return (
          <div
            key={rowIdx}
            className="flex justify-center items-end relative"
            style={{
              marginTop: rowIdx === 1 ? -26 : 0,
              zIndex: rowIdx + 1,
            }}
          >
            {row.map((card, idx) => {
              const offsetFromCenter = idx - (row.length - 1) / 2;
              const isSelected = selectedIds.includes(card.id);
              const isPlayable = isMyPlayTurn && legalIds.includes(card.id);
              const isInteractive = isBurying || isPlayable;
              const isDimmed = isMyPlayTurn && !isPlayable;
              const extraDrag = dragLift.cardId === card.id ? dragLift.dy : 0;

              const archY = offsetFromCenter * offsetFromCenter * 0.52;
              const liftY = isSelected ? 22 : isPlayable ? 7 : 0;
              const deg = offsetFromCenter * 1.45;

              return (
                <PlayingCard
                  key={card.id}
                  card={card}
                  role="button"
                  tabIndex={isInteractive ? 0 : -1}
                  className="hand-card cursor-pointer"
                  style={{
                    marginLeft: idx === 0 ? 0 : `${overlap}px`,
                    zIndex: isSelected ? 30 + idx : idx + 1,
                    transform: `translateY(${archY - liftY - extraDrag}px) rotate(${deg}deg)`,
                    filter: isDimmed ? 'brightness(0.5) saturate(0.75)' : 'none',
                    outline: isSelected
                      ? '2.5px solid #9fe0c4'
                      : isPlayable
                        ? '1px solid rgba(255,255,255,0.45)'
                        : 'none',
                    outlineOffset: isSelected ? '1px' : '0px',
                  }}
                  onPointerDown={(e) => handlePointerDown(e, card, isInteractive)}
                  onPointerMove={(e) => handlePointerMove(e, card)}
                  onPointerUp={(e) => handlePointerUp(e, card)}
                  onPointerCancel={handlePointerCancel}
                  onKeyDown={(e) => {
                    if (!isInteractive) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (isBurying) onToggleSelect?.(card.id);
                      else if (isSelected) onPlayCard?.(card.id);
                      else onToggleSelect?.(card.id);
                    }
                  }}
                />
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
