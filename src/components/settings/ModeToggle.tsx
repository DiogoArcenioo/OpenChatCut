// Light/dark switch for every screen outside the editor (the editor is always dark).
import { useState } from 'react';
import { applySystemMode, getSystemMode } from '../../skins';

export function ModeToggle() {
  const [mode, setMode] = useState(getSystemMode);
  const next = mode === 'claro' ? 'escuro' : 'claro';
  const label = `Mudar para o modo ${next}`;
  return (
    <button type="button" className="occ-mode-toggle" title={label} aria-label={label}
      onClick={() => { applySystemMode(next); setMode(next); }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {mode === 'claro'
          ? <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />
          : <><circle cx="12" cy="12" r="4.2" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></>}
      </svg>
      {next === 'escuro' ? 'Modo escuro' : 'Modo claro'}
    </button>
  );
}
