// "Mais" menu of the editor's top bar: everything that is not needed on every
// edit, as rows with a visible label. Entries keep their own trigger and dialog;
// the panel only lays their icon buttons out as rows (see .cc-more-panel).
import { useRef, useState, type ReactNode } from 'react';
import { Icon } from './icons';

export function TopBarMore({ children }: { children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => setOpen(false);
  return (
    <div className="cc-more" onKeyDown={(event) => {
      if (event.key !== 'Escape' || !open) return;
      event.stopPropagation(); close(); trigger.current?.focus();
    }}>
      <button ref={trigger} type="button" className="cc-bar-btn" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((v) => !v)}>
        <Icon name="more" size={16} /><span>Mais</span>
      </button>
      {open && <div className="cc-more-backdrop" onClick={close} />}
      {open && <div className="cc-more-panel" role="group" aria-label="Mais opções">{children(close)}</div>}
    </div>
  );
}
