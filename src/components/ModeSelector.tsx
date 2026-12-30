import React from 'react';
import { Check, Gamepad2, Layers, MessagesSquare, type LucideIcon } from 'lucide-react';
import { ACCOUNT_MODE_OPTIONS, type AccountMode } from '../lib/modes';

interface ModeSelectorProps {
  value: AccountMode | null;
  onSelect: (mode: AccountMode) => void;
  disabled?: boolean;
}

const ICONS: Record<AccountMode, LucideIcon> = {
  personal: MessagesSquare,
  gaming_hub: Gamepad2,
  combo: Layers,
};

export const ModeSelector: React.FC<ModeSelectorProps> = ({ value, onSelect, disabled }) => (
  <div className="flex flex-col gap-2" role="radiogroup" aria-label="Wofür nutzt du StarYak?">
    {ACCOUNT_MODE_OPTIONS.map((option) => {
      const Icon = ICONS[option.id];
      const selected = value === option.id;
      return (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={selected}
          disabled={disabled}
          onClick={() => onSelect(option.id)}
          className={`sy-tap flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition-colors disabled:opacity-60 ${
            selected ? 'border-brand bg-brand/15' : 'border-line bg-night-2/70 hover:border-line-strong'
          }`}
        >
          <span
            className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${
              selected ? 'bg-brand text-white' : 'bg-panel-2 text-brand-soft'
            }`}
          >
            <Icon className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-extrabold text-snow">{option.title}</span>
            <span className="block text-xs leading-relaxed text-mist">{option.description}</span>
          </span>
          <Check className={`h-5 w-5 shrink-0 text-brand-soft ${selected ? '' : 'invisible'}`} aria-hidden="true" />
        </button>
      );
    })}
  </div>
);
