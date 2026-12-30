import React from 'react';
import type { AccountMode } from '../lib/modes';
import { ModeSelector } from './ModeSelector';

interface RegisterExtrasProps {
  mode: AccountMode;
  onMode: (mode: AccountMode) => void;
  email: string;
  onEmail: (email: string) => void;
  disabled: boolean;
}

/** Gemeinsame Felder der Registrierung am PC und am Handy. */
export const RegisterExtras: React.FC<RegisterExtrasProps> = ({ mode, onMode, email, onEmail, disabled }) => (
  <>
    <div>
      <p className="sse-input-label">Wofür nutzt du StarYak?</p>
      <ModeSelector value={mode} onSelect={onMode} disabled={disabled} />
      <p className="mt-1 text-xs text-mist">Das kannst du später im Profil ändern.</p>
    </div>
    <div>
      <label className="sse-input-label" htmlFor="register-email">
        E-Mail (freiwillig)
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
      />
      <p className="mt-1 text-xs text-mist">
        Damit kannst du dich auch per E-Mail anmelden und dein Passwort zurücksetzen. Prüfe, ob sie richtig geschrieben
        ist.
      </p>
    </div>
  </>
);
