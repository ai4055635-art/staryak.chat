import React from 'react';
import { Check, Gamepad2, Lock, MessagesSquare } from 'lucide-react';
import { ACCOUNT_MODE_OPTIONS, type AccountMode } from '../lib/modes';

interface ModeSelectorProps {
  value: AccountMode | null;
  onSelect: (mode: AccountMode) => void;
  disabled?: boolean;
}

const ICONS: Record<AccountMode, React.ComponentType<{ className?: string }>> = {
  combo: Gamepad2,
  gaming_hub: Gamepad2,
  personal: MessagesSquare,
};

export const ModeSelector: React.FC<ModeSelectorProps> = ({ value, onSelect, disabled }) => {
  return (
    <div className="grid gap-3 sm:grid-cols-1" role="radiogroup" aria-label="Tarif / Bereich wählen">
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
            className={`sy-tap flex w-full items-start gap-4 rounded-2xl border p-4 text-left transition-colors disabled:opacity-60 sm:p-5 ${
              selected
                ? 'border-brand bg-brand/15 shadow-[0_10px_30px_rgba(106,90,249,0.25)]'
                : 'border-line bg-night-2/70 hover:border-line-strong'
            }`}
          >
            <span
              className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl border ${
                selected
                  ? 'border-brand/60 bg-brand text-white'
                  : 'border-line bg-panel-2 text-brand-soft'
              }`}
            >
              <Icon className="h-6 w-6" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-start justify-between gap-2">
                <span className="block text-base font-extrabold text-snow">{option.title}</span>
                <span
                  className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border ${
                    selected
                      ? 'border-brand bg-brand text-white'
                      : 'border-line-strong text-transparent'
                  }`}
                  aria-hidden="true"
                >
                  {selected ? <Check className="h-4 w-4" /> : null}
                </span>
              </span>
              <span className="mt-1 block text-sm leading-relaxed text-mist">
                {option.description}
              </span>
              <span className="mt-3 flex flex-col gap-1.5">
                {option.features.map((feature) => (
                  <span key={feature} className="flex items-start gap-2 text-xs text-mist">
                    <Lock className="mt-0.5 h-3 w-3 shrink-0 text-brand-soft" />
                    {feature}
                  </span>
                ))}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
};
