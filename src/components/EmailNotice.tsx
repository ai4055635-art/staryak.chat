import React from 'react';
import { Alert } from './StateViews';

const DEADLINE = new Date('2027-01-06T22:59:59Z');

/** Hinweis auf der Anmeldeseite, solange die Frist für alte Konten läuft. */
export const EmailNotice: React.FC = () =>
  Date.now() < DEADLINE.getTime() ? (
    <Alert tone="warn">
      <strong>Altes Konto ohne E-Mail?</strong> Melde dich bis zum 6. Januar 2027 an und trag deine E-Mail ein. Danach
      werden Konten ohne E-Mail gelöscht.
    </Alert>
  ) : null;
