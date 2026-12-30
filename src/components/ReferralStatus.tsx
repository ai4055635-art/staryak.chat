import React from 'react';
import { Award } from 'lucide-react';
import { RANKS, rankFor } from '../lib/ranks';
import type { Referrals } from '../lib/referral';

/** Rang, Fortschritt und eingeladene Freunde. */
export const ReferralStatus: React.FC<{ referrals: Referrals }> = ({ referrals }) => {
  const { joined, active, friends } = referrals;
  const { current, next, missing } = rankFor(active);
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-line bg-night/70 p-4">
      <div className="flex items-center gap-3">
        <span
          className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${
            current ? 'bg-brand text-white' : 'bg-panel-2 text-mist'
          }`}
        >
          <Award className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-extrabold text-snow">{current ? `Rang ${current.name}` : 'Noch kein Rang'}</p>
          <p className="text-xs text-mist">
            {next
              ? `Noch ${missing} ${missing === 1 ? 'aktiver Freund' : 'aktive Freunde'} bis ${next.name}`
              : 'Höchster Rang erreicht. Danke!'}
          </p>
        </div>
      </div>
      {next ? (
        <div
          className="h-2 overflow-hidden rounded-full bg-panel-2"
          role="progressbar"
          aria-label={`Fortschritt bis ${next.name}`}
          aria-valuemin={0}
          aria-valuemax={next.from}
          aria-valuenow={active}
        >
          <div className="h-full rounded-full bg-brand" style={{ width: `${(active / next.from) * 100}%` }} />
        </div>
      ) : null}
      <p className="text-xs leading-relaxed text-mist">
        {joined === 0
          ? 'Noch hat sich niemand über deinen Link registriert.'
          : `${joined} registriert, ${active} davon aktiv.`}{' '}
        Ein Freund zählt, sobald er seine erste Nachricht schreibt.{' '}
        {RANKS.map((rank) => `${rank.name} ab ${rank.from}`).join(', ')}.
      </p>
      {friends.length ? (
        <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto text-sm">
          {friends.map((friend, index) => (
            <li key={index} className="flex items-center justify-between gap-3">
              <span className="truncate text-snow" dir="auto">
                {friend.name}
              </span>
              <span className={`shrink-0 text-xs ${friend.active ? 'text-success' : 'text-mist'}`}>
                {friend.active ? 'Aktiv' : 'Noch keine Nachricht'}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
};
