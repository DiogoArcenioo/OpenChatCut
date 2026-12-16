import { useCallback, useEffect, useRef, useState } from 'react';
import { uploadFile } from '../../media/uploadTransport';
import { audioPath } from './narrationModel';

const API = '/api/local-narration';

interface Health {
  available: boolean;
  gpu?: { name: string; vramGb: number };
  loaded?: { tts: boolean; asr: boolean };
  busy?: boolean;
}

interface VoiceSettings { temperature: number; topP: number; takes: number; verify: boolean; normalizeNumbers: boolean }

interface ClonedVoice {
  id: string;
  name: string;
  status: 'building' | 'ready' | 'error';
  createdAt: number;
  stats?: { totalMinutes: number; usableMinutes: number; usableSegments: number };
  settings?: VoiceSettings;
  reference?: { candidateId: string; text: string; duration: number; similarity?: number | null };
  candidates?: Array<{ id: string; text: string; duration: number; score: number; similarity?: number | null }>;
}

interface Job { status: 'queued' | 'running' | 'done' | 'error'; progress: number; message: string; voiceId?: string; error?: string }

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(API + path, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  const body = await r.json().catch(() => ({})) as T & { error?: string };
  if (!r.ok) throw new Error(body.error ?? 'Falha no clonador de voz.');
  return body;
}

/** Similaridade de locutor (cosseno) em porcentagem legível. */
function similarityLabel(value: number): string {
  return `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`;
}

const TIPS = [
  'Grave 30 minutos ou mais, em vários arquivos se preferir.',
  'Ambiente silencioso, sem eco, sempre com o mesmo microfone e distância.',
  'Leia com a mesma energia que você usa nos vídeos: o clone copia o jeito de narrar.',
  'Varie as frases (perguntas, exclamações, pausas) e evite música de fundo.',
  'Narrações antigas também servem, desde que sem trilha sonora.',
];

export function VoiceCloner({ activeVoiceId, onUse, onRemoved, onVoices }: {
  activeVoiceId?: string;
  /** Sem onUse (módulo Vozes), o botão "Usar na narração" não aparece. */
  onUse?: (voice: { id: string; name: string }) => void;
  onRemoved?: (voiceId: string) => void;
  /** Avisa quais vozes clonadas estão prontas, para o seletor da narração listá-las. */
  onVoices?: (voices: { id: string; name: string }[]) => void;
}) {
  const [health, setHealth] = useState<Health>({ available: false });
  const [voices, setVoices] = useState<ClonedVoice[]>([]);
  const [open, setOpen] = useState<string>();
  const [detail, setDetail] = useState<ClonedVoice>();
  const [name, setName] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [job, setJob] = useState<Job>();
  const [uploading, setUploading] = useState<string>();
  const [error, setError] = useState('');
  const [testText, setTestText] = useState('Olá! Esta é a minha voz clonada narrando um trecho de teste para o canal.');
  const [test, setTest] = useState<{ src: string; quality?: number; similarity?: number; busy: boolean }>({ src: '', busy: false });
  const [refText, setRefText] = useState('');
  const alive = useRef(true);
  const reportVoices = useRef(onVoices);
  useEffect(() => { reportVoices.current = onVoices; }, [onVoices]);

  const refresh = useCallback(async () => {
    try {
      const h = await api<Health>('');
      if (!alive.current) return;
      setHealth(h);
      if (h.available) {
        const list = await api<{ voices: ClonedVoice[] }>('/voices');
        if (!alive.current) return;
        setVoices(list.voices);
        reportVoices.current?.(list.voices.filter((v) => v.status === 'ready').map((v) => ({ id: v.id, name: v.name })));
      }
    } catch {
      if (alive.current) setHealth({ available: false });
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void refresh();
    return () => { alive.current = false; };
  }, [refresh]);

  const loadDetail = useCallback(async (id: string) => {
    const v = await api<ClonedVoice>(`/voices/${id}`);
    if (!alive.current) return;
    setDetail(v);
    setRefText(v.reference?.text ?? '');
  }, []);

  function toggle(id: string | undefined) {
    setOpen(id);
    setDetail(undefined);
    setTest({ src: '', busy: false });
    if (id) void loadDetail(id).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }

  async function create() {
    setError('');
    try {
      const sources: string[] = [];
      for (const [i, file] of files.entries()) {
        setUploading(`Enviando ${i + 1} de ${files.length}: ${file.name}`);
        const result = await uploadFile(file, (ratio) => {
          if (alive.current) setUploading(`Enviando ${i + 1} de ${files.length}: ${file.name} (${Math.round(ratio * 100)}%)`);
        });
        if (!audioPath(result.src)) throw new Error('Arquivo não armazenado.');
        sources.push(result.src);
      }
      setUploading(undefined);
      const { jobId } = await api<{ jobId: string }>('/voices', { method: 'POST', body: JSON.stringify({ name: name.trim(), sources }) });
      setJob({ status: 'queued', progress: 0, message: 'Na fila…' });
      let misses = 0;
      for (;;) {
        await new Promise((r) => setTimeout(r, 1500));
        if (!alive.current) return;
        let j: Job;
        try {
          j = await api<Job>(`/jobs/${jobId}`);
          misses = 0;
        } catch (e) {
          // Carregar o modelo na GPU deixa o serviço sem responder por alguns segundos.
          if (++misses > 60) throw e;
          continue;
        }
        setJob(j);
        if (j.status === 'done') {
          setName('');
          setFiles([]);
          await refresh();
          if (j.voiceId) toggle(j.voiceId);
          break;
        }
        if (j.status === 'error') throw new Error(j.error ?? 'Falha ao criar a voz.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setUploading(undefined);
    }
  }

  async function chooseReference(candidateId: string, text?: string) {
    if (!open) return;
    setError('');
    try {
      const v = await api<ClonedVoice>(`/voices/${open}/reference`, { method: 'PUT', body: JSON.stringify({ candidateId, text }) });
      setDetail(v);
      setRefText(v.reference?.text ?? '');
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  async function saveSettings(patch: Partial<VoiceSettings>) {
    if (!open) return;
    try {
      const v = await api<ClonedVoice>(`/voices/${open}/settings`, { method: 'PUT', body: JSON.stringify(patch) });
      setDetail(v);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  async function runTest() {
    if (!open || !testText.trim()) return;
    setError('');
    setTest({ src: '', busy: true });
    try {
      const r = await api<{ path: string; quality?: number; similarity?: number }>('', {
        method: 'POST', body: JSON.stringify({ text: testText.trim(), voiceId: open, speed: 1, pauseMs: 0 }),
      });
      setTest({ src: r.path, quality: r.quality, similarity: r.similarity, busy: false });
    } catch (e) {
      setTest({ src: '', busy: false });
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function remove(voice: ClonedVoice) {
    if (!confirm(`Apagar a voz "${voice.name}"? As gravações de treino desta voz serão excluídas do clonador.`)) return;
    try {
      await api(`/voices/${voice.id}`, { method: 'DELETE' });
      onRemoved?.(voice.id);
      if (open === voice.id) toggle(undefined);
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  const building = !!uploading || (job && (job.status === 'queued' || job.status === 'running'));
  const settings = detail?.settings;

  return (
    <div className="occ-narration-card occ-cloner">
      <div className="occ-narration-row">
        <strong>Clonador de voz local</strong>
        <span className={`occ-cloner-dot${health.available ? ' is-on' : ''}`} aria-hidden="true" />
        <small>{health.available ? `Conectado${health.gpu ? ` · ${health.gpu.name}` : ''}` : 'Desligado'}</small>
        <button className="occ-btn" onClick={() => void refresh()}>Verificar</button>
      </div>

      {!health.available && (
        <p className="occ-cloner-hint">
          Abra o clonador com <code>npm run voice:start</code> (ou pelo atalho “Abrir OpenChatCut”, que já o inicia).
          Na primeira vez rode <code>npm run voice:setup</code> para instalar. Tudo roda no seu computador: nenhum áudio sai daqui.
        </p>
      )}

      {health.available && (
        <>
          <details className="occ-cloner-new" open={!voices.length}>
            <summary>Clonar uma nova voz</summary>
            <ul className="occ-cloner-tips">{TIPS.map((t) => <li key={t}>{t}</li>)}</ul>
            <fieldset disabled={!!building}>
              <div className="occ-narration-fields">
                <label>Nome da voz<input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Minha voz" /></label>
                <label>Gravações (áudio ou vídeo)
                  <input type="file" multiple accept="audio/*,video/*,.wav,.mp3,.m4a,.flac,.ogg,.mp4,.mov"
                    onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
                </label>
                <button className="occ-btn occ-btn--primary" disabled={!name.trim() || !files.length} onClick={() => void create()}>
                  Clonar voz
                </button>
              </div>
            </fieldset>
            {files.length > 0 && !building && (
              <small>{files.length} arquivo(s) · {(files.reduce((s, f) => s + f.size, 0) / 1024 / 1024).toFixed(0)} MB</small>
            )}
            {uploading && <p role="status">{uploading}</p>}
            {job && job.status !== 'done' && !uploading && (
              <div className="occ-cloner-progress" role="status">
                <div className="occ-cloner-bar"><span style={{ width: `${Math.max(2, job.progress)}%` }} /></div>
                <small>{job.message} {job.status === 'running' && `${Math.round(job.progress)}%`}</small>
              </div>
            )}
          </details>

          {voices.map((v) => (
            <div key={v.id} className={`occ-cloner-voice${open === v.id ? ' is-open' : ''}`}>
              <div className="occ-narration-row">
                <strong>{v.name}</strong>
                <small>
                  {v.status === 'ready' && v.stats ? `${v.stats.usableMinutes} min úteis de ${v.stats.totalMinutes} min gravados` :
                    v.status === 'building' ? 'Criando…' : 'Falhou'}
                </small>
                {v.status === 'ready' && onUse && (
                  <button className="occ-btn" disabled={activeVoiceId === v.id} onClick={() => onUse({ id: v.id, name: v.name })}>
                    {activeVoiceId === v.id ? 'Em uso na narração' : 'Usar na narração'}
                  </button>
                )}
                <button className="occ-btn" onClick={() => toggle(open === v.id ? undefined : v.id)}>{open === v.id ? 'Fechar' : 'Ajustar'}</button>
                <button className="occ-btn" onClick={() => void remove(v)}>Apagar</button>
              </div>

              {open === v.id && detail && detail.status === 'ready' && settings && (
                <div className="occ-cloner-detail">
                  <h3>Teste</h3>
                  <textarea rows={2} value={testText} maxLength={1000} onChange={(e) => setTestText(e.target.value)} />
                  <div className="occ-narration-row">
                    <button className="occ-btn occ-btn--primary" disabled={test.busy} onClick={() => void runTest()}>
                      {test.busy ? (health.loaded?.tts ? 'Gerando…' : 'Carregando modelo na GPU…') : 'Ouvir minha voz'}
                    </button>
                    {test.quality !== undefined && <small>Fidelidade ao texto: {Math.round(test.quality * 100)}%</small>}
                    {test.similarity !== undefined && <small>Semelhança com a voz original: {similarityLabel(test.similarity)}</small>}
                  </div>
                  {test.src && <audio controls autoPlay src={test.src} />}

                  <h3>Trecho de referência</h3>
                  <p className="occ-cloner-hint">
                    O clone imita o tom, o ritmo e a emoção do trecho escolhido. Os candidatos já vêm ordenados pela semelhança medida com a voz original; ouça e troque se outro soar melhor.
                  </p>
                  {detail.candidates?.map((c) => (
                    <div key={c.id} className={`occ-cloner-candidate${detail.reference?.candidateId === c.id ? ' is-active' : ''}`}>
                      <audio controls preload="none" src={`${API}/voices/${v.id}/candidates/${c.id}/audio`} />
                      <p>{c.text}</p>
                      <div className="occ-narration-row">
                        <small>{c.duration.toFixed(1)} s{typeof c.similarity === 'number' ? ` · semelhança ${similarityLabel(c.similarity)}` : ` · nota ${c.score.toFixed(0)}`}</small>
                        <button className="occ-btn" disabled={detail.reference?.candidateId === c.id} onClick={() => void chooseReference(c.id)}>
                          {detail.reference?.candidateId === c.id ? 'Referência atual' : 'Usar este trecho'}
                        </button>
                      </div>
                    </div>
                  ))}
                  <label>Transcrição exata da referência (corrija se o Whisper errou alguma palavra)
                    <textarea rows={2} value={refText} maxLength={600} onChange={(e) => setRefText(e.target.value)} />
                  </label>
                  <button className="occ-btn" disabled={!detail.reference || refText.trim() === detail.reference.text}
                    onClick={() => detail.reference && void chooseReference(detail.reference.candidateId, refText)}>
                    Salvar transcrição
                  </button>

                  <h3>Qualidade</h3>
                  <div className="occ-narration-fields">
                    <label>Expressividade ({settings.temperature.toFixed(2)})
                      <input type="range" min={0.5} max={1} step={0.05} value={settings.temperature}
                        onChange={(e) => setDetail({ ...detail, settings: { ...settings, temperature: Number(e.target.value) } })}
                        onPointerUp={(e) => void saveSettings({ temperature: Number((e.target as HTMLInputElement).value) })}
                        onKeyUp={(e) => void saveSettings({ temperature: Number((e.target as HTMLInputElement).value) })} />
                    </label>
                    <label>Tentativas por frase
                      <select value={settings.takes} onChange={(e) => void saveSettings({ takes: Number(e.target.value) })}>
                        {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                      </select>
                    </label>
                    <label className="occ-cloner-check">
                      <input type="checkbox" checked={settings.verify} onChange={(e) => void saveSettings({ verify: e.target.checked })} />
                      Conferir cada frase com o Whisper
                    </label>
                    <label className="occ-cloner-check">
                      <input type="checkbox" checked={settings.normalizeNumbers} onChange={(e) => void saveSettings({ normalizeNumbers: e.target.checked })} />
                      Ler números e valores por extenso
                    </label>
                  </div>
                  <small>
                    Mais expressividade deixa a fala mais viva; menos deixa mais estável. Com a conferência ligada, frases com palavras puladas
                    ou inventadas são geradas de novo e fica a melhor tentativa.
                  </small>
                </div>
              )}
            </div>
          ))}
        </>
      )}
      {error && <p role="alert" className="occ-cloner-error">{error}</p>}
    </div>
  );
}
