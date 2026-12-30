import React, { useState } from 'react';
import { getInvitedBy } from '../lib/referral';

interface RegisterExtrasProps {
  email: string;
  onEmail: (email: string) => void;
  disabled: boolean;
}

/** Beginn der Registrierung am PC und am Handy: Einladung und E-Mail. */
export const RegisterExtras: React.FC<RegisterExtrasProps> = ({ email, onEmail, disabled }) => {
  const [invitedBy] = useState(getInvitedBy);

  return (
    <>
      {invitedBy ? (
        <p className="rounded-2xl border border-brand/40 bg-brand/15 px-4 py-3 text-sm text-snow [overflow-wrap:anywhere]">
          Eingeladen von <strong>@{invitedBy}</strong>. Diese Person sieht dann, dass du dabei bist.
        </p>
      ) : null}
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
    </>
  );
};
