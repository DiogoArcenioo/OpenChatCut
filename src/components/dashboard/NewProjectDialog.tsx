import { useEffect, useRef, useState } from 'react';
import { StylePicker } from '../profiles/ProfileCover';
import { loadProfiles, type EditingProfile } from '../profiles/profileModel';

export interface NewProject { name: string; style?: EditingProfile }

export function NewProjectDialog({ onCreate, onClose }: { onCreate: (project: NewProject) => Promise<void>; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  const [style, setStyle] = useState<EditingProfile>();
  const [profiles, setProfiles] = useState<EditingProfile[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    dialog.current?.showModal();
    let alive = true;
    void loadProfiles().then((items) => { if (alive) setProfiles(items); }).catch(() => { if (alive) setError('Não foi possível carregar seus estilos.'); });
    return () => { alive = false; };
  }, []);
  async function create() {
    if (busy) return;
    setBusy(true); setError('');
    try { await onCreate({ name: name.trim() || 'Novo projeto', style }); }
    catch { setError('Não foi possível criar o projeto. Tente de novo.'); setBusy(false); }
  }
  return (
    <dialog ref={dialog} className="occ-new-project" aria-labelledby="occ-new-project-title" onClose={onClose} onCancel={(e) => { if (busy) e.preventDefault(); }}>
      <form onSubmit={(e) => { e.preventDefault(); void create(); }}>
        <h2 id="occ-new-project-title">Novo projeto</h2>
        <label className="occ-field"><span>Nome</span><input autoFocus value={name} placeholder="Novo projeto" maxLength={120} onChange={(e) => setName(e.target.value)} /></label>
        <div className="occ-field"><span>Estilo de edição</span>
          <StylePicker profiles={profiles} value={style?.id ?? ''} disabled={busy} onChange={setStyle} />
          <small>{style ? 'A IA do editor vai seguir este estilo em tudo o que fizer no projeto.' : 'Escolha um estilo para a IA editar do jeito do seu canal.'}</small>
        </div>
        {error && <p role="alert" className="occ-study-error">{error}</p>}
        <footer>
          <button type="button" className="occ-btn" disabled={busy} onClick={() => dialog.current?.close()}>Cancelar</button>
          <button className="occ-btn occ-btn--primary" disabled={busy}>Criar projeto</button>
        </footer>
      </form>
    </dialog>
  );
}
