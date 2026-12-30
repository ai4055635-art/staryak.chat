import React, { useState } from 'react';
import { getInvitedBy } from '../lib/referral';

interface RegisterExtrasProps {
  email: string;
  onEmail: (email: string) => void;
  disabled: boolean;
}

/** Beginn der Registrierung am PC und am Handy: Einladung und Wahl mit oder ohne E-Mail. */
export const RegisterExtras: React.FC<RegisterExtrasProps> = ({ email, onEmail, disabled }) => {
  const [invitedBy] = useState(getInvitedBy);
  const [withEmail, setWithEmail] = useState(true);

  const choose = (next: boolean) => {
    setWithEmail(next);
    if (!next) onEmail('');
  };

  return (
    <>
      {invitedBy ? (
        <p className="rounded-2xl border border-brand/40 bg-brand/15 px-4 py-3 text-sm text-snow [overflow-wrap:anywhere]">
          Eingeladen von <strong>@{invitedBy}</strong>. Diese Person sieht dann, dass du dabei bist.
        </p>
      ) : null}
      <fieldset disabled={disabled}>
        <legend className="sse-input-label">Wie möchtest du dich registrieren?</legend>
        <div className="grid grid-cols-2 gap-2">
          {[true, false].map((option) => (
            <label
              key={String(option)}
              className={`sy-tap flex min-h-[48px] cursor-pointer items-center justify-center rounded-2xl border px-3 text-sm font-bold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand-soft ${
                withEmail === option ? 'border-brand bg-brand/20 text-snow' : 'border-line bg-night/70 text-mist'
              }`}
            >
              <input
                type="radio"
                name="register-with-email"
                className="sr-only"
                checked={withEmail === option}
                onChange={() => choose(option)}
              />
              {option ? 'Mit E-Mail' : 'Ohne E-Mail'}
            </label>
          ))}
        </div>
      </fieldset>
      {withEmail ? (
        <div>
          <label className="sse-input-label" htmlFor="register-email">
            E-Mail
          </label>
          <input
            id="register-email"
            type="email"
            autoComplete="email"
            inputMode="email"
            dir="ltr"
            value={email}
            onChange={(event) => onEmail(event.target.value)}
            className="sse-input"
            placeholder="name@domain.de"
            disabled={disabled}
            required
          />
          <p className="mt-1 text-xs text-mist">
            Andere Nutzer sehen sie nicht. Du kannst dich damit anmelden. Prüfe, ob sie richtig geschrieben ist.
          </p>
        </div>
      ) : null}
    </>
  );
};
