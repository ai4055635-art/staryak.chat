import React from 'react';

const URL_PATTERN = /(https?:\/\/[^\s<>"'\p{Extended_Pictographic}]+)/giu;

/** Macht http(s)-Adressen anklickbar. Der Text bleibt normaler Text, kein HTML. */
export function linkify(text: string): React.ReactNode[] {
  return text.split(URL_PATTERN).map((part, index) => {
    if (index % 2 === 0) return part;
    const url = part.replace(/[.,;:!?)\]]+$/, '');
    return (
      <React.Fragment key={index}>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="break-all font-semibold underline decoration-current/50 underline-offset-2 hover:decoration-current"
        >
          {url}
        </a>
        {part.slice(url.length)}
      </React.Fragment>
    );
  });
}
