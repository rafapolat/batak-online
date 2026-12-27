import React, { useRef, useState } from 'react';
import { PlayingCard } from './PlayingCard.jsx';

/**
 * 2 Satırlı Akıllı Mobil Kart Yelpazesi — Sıfır Gecikmeli Dokunma ve Sürükleyerek Atma
 * Üç doğal oynama yönteminin tamamını aynı anda destekler:
 * 1) Sürükle-Bırak: Kartı parmağınla masaya (yukarı doğru >28px, istediğin açıyla) sürükleyip bırak -> anında atar!
 * 2) Çift Dokun: Karta 1. dokunuşta yukarı kalkar (seçilir), 2. dokunuşta anında masaya atılır!
 * 3) Seç + Buton: 1. dokunuşta kart seçilince üstte çıkan "Masaya At" butonuna bas -> anında atar!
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
  const [dragState, setDragState] = useState({ cardId: null, dx: 0, dy: 0 });

  if (!hand.length) {
    return <div className="h-24" />;
  }

  const twoRows = hand.length >= 9;
  const splitIdx = Math.ceil(hand.length / 2);
  const rows = twoRows ? [hand.slice(0, splitIdx), hand.slice(splitIdx)] : [hand];

  const getOverlapPx = (len) => {
    if (len <= 5) return -4;
    if (len <= 7) return -10;
    if (len === 8) return -14;
    return -16;
  };

  const handlePointerDown = (e, card, interactive) => {
    if (!interactive) return;
    if (e.button !== undefined && e.button !== 0) return;

    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // ignore
    }

    gestureRef.current = {
      cardId: card.id,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    };
    setDragState({ cardId: card.id, dx: 0, dy: 0 });
  };

  const handlePointerMove = (e, card) => {
    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId || g.cardId !== card.id) {
      return;
    }

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY; // yukarı hareket negatif dy

    if (Math.hypot(dx, dy) > 8) {
      g.moved = true;
    }

    // Oynama sırasındayken kart parmağı 2 boyutlu olarak akıcı şekilde takip eder
    if (!isBurying && isMyPlayTurn && dy < -4) {
      const clampedDx = Math.max(-130, Math.min(130, dx * 0.85));
      const clampedDy = Math.max(-150, Math.min(0, dy));
      setDragState({ cardId: card.id, dx: clampedDx, dy: clampedDy });
    }
  };

  const handlePointerUp = (e, card) => {
    const g = gestureRef.current;
    setDragState({ cardId: null, dx: 0, dy: 0 });
    gestureRef.current = null;

    if (!g || g.pointerId !== e.pointerId || g.cardId !== card.id) {
      return;
    }

    const dx = e.clientX - g.startX;
    const upY = g.startY - e.clientY; // yukarı kaydırma pozitif değer
    const totalDist = Math.hypot(dx, upY);

    // Gömme aşaması: dokunulan kartı seç / seçimi kaldır
    if (isBurying) {
      if (totalDist < 34) {
        onToggleSelect?.(card.id);
      }
      return;
    }

    if (!isMyPlayTurn || !legalIds.includes(card.id)) return;

    // 1) Yukarı (masaya doğru) >28px sürüklendiyse (köşeden çapraz sürükleme dahil!) doğrudan oyna!
    if (upY > 28) {
      onPlayCard?.(card.id);
      return;
    }

    // 2) Normal dokunuş: zaten seçiliyse hemen masaya at, değilse seçip yukarı kaldır
    if (totalDist < 30) {
      if (selectedIds.includes(card.id)) {
        onPlayCard?.(card.id);
      } else {
        onToggleSelect?.(card.id);
      }
    }
  };

  const handlePointerCancel = () => {
    gestureRef.current = null;
    setDragState({ cardId: null, dx: 0, dy: 0 });
  };

  return (
    <div className="w-full px-1.5 pt-2.5 pb-1.5 select-none">
      {rows.map((row, rowIdx) => {
        const overlap = getOverlapPx(row.length);
        // Üst satırda seçili veya sürüklenen kart varsa alt satırın üstünde görünsün
        const rowHasActive = row.some(
          (c) => selectedIds.includes(c.id) || dragState.cardId === c.id
        );

        return (
          <div
            key={rowIdx}
            className="flex justify-center items-end relative"
            style={{
              marginTop: rowIdx === 1 ? -22 : 0,
              zIndex: rowHasActive ? 30 : rowIdx + 1,
            }}
          >
            {row.map((card, idx) => {
              const offsetFromCenter = idx - (row.length - 1) / 2;
              const isSelected = selectedIds.includes(card.id);
              const isPlayable = isMyPlayTurn && legalIds.includes(card.id);
              const isInteractive = isBurying || isPlayable;
              const isDimmed = isMyPlayTurn && !isPlayable;
              const isDragging = dragState.cardId === card.id && dragState.dy < 0;

              const archY = offsetFromCenter * offsetFromCenter * 0.48;
              const liftY = isSelected ? 24 : isPlayable ? 7 : 0;
              const deg = isDragging ? 0 : offsetFromCenter * 1.35;
              const tx = isDragging ? dragState.dx : 0;
              const ty = archY - liftY + (isDragging ? dragState.dy : 0);
              const scale = isDragging ? 1.07 : isSelected ? 1.03 : 1;
              const readyToThrow = isDragging && dragState.dy < -28;

              return (
                <PlayingCard
                  key={card.id}
                  card={card}
                  role="button"
                  tabIndex={isInteractive ? 0 : -1}
                  className="hand-card cursor-pointer"
                  style={{
                    marginLeft: idx === 0 ? 0 : `${overlap}px`,
                    zIndex: isDragging ? 80 : isSelected ? 50 + idx : idx + 1,
                    transition: isDragging ? 'none' : undefined,
                    transform: `translate3d(${tx}px, ${ty}px, 0) rotate(${deg}deg) scale(${scale})`,
                    filter: isDimmed ? 'brightness(0.48) saturate(0.7)' : 'none',
                    outline: readyToThrow
                      ? '3px solid #6ee7b7'
                      : isSelected
                        ? '2.5px solid #9fe0c4'
                        : isPlayable
                          ? '1px solid rgba(255,255,255,0.45)'
                          : 'none',
                    outlineOffset: isSelected || readyToThrow ? '1px' : '0px',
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
