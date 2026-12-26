import React from 'react';
import { SUITS, SUIT_NAMES, formatRank, isRedSuit } from '../game/rules.js';

export function PlayingCard({ card, className = '', style, ...rest }) {
  const rankText = formatRank(card.r);
  const red = isRedSuit(card.s);

  return (
    <div
      data-card-id={card.id}
      aria-label={`${SUIT_NAMES[card.s]} ${rankText}`}
      className={`playing-card ${red ? 'red' : ''} ${className}`}
      style={style}
      {...rest}
    >
      <span className={`corner ${card.r === 10 ? 'ten' : ''}`}>
        {rankText}
        <small>{SUITS[card.s]}</small>
      </span>
      <span className="pip">{SUITS[card.s]}</span>
    </div>
  );
}

export function CardBack({ className = '', style }) {
  return <div className={`playing-card card-back ${className}`} style={style} />;
}
