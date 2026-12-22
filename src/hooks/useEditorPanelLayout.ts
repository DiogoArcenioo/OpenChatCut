import { usePersistedState } from './usePersistedState';

const HEADER_HEIGHT = 41;
const COLLAPSED_CHAT_WIDTH = 0;
const BASELINE_WIDTH = 1463;
const BASELINE_CONTENT_HEIGHT = 761;

const DEFAULT_CHAT_RATIO = 356 / BASELINE_WIDTH;
const DEFAULT_LIBRARY_RATIO = 406 / BASELINE_WIDTH;
const DEFAULT_TIMELINE_RATIO = 250 / BASELINE_CONTENT_HEIGHT;
/** With the timeline hidden, its playback bar stays. */
const TRANSPORT_HEIGHT = 54;
const MIN_CHAT_RATIO = 320 / BASELINE_WIDTH;
const MIN_LIBRARY_RATIO = 176 / BASELINE_WIDTH;
const MIN_PREVIEW_RATIO = 280 / BASELINE_WIDTH;
const MIN_TIMELINE_RATIO = 200 / BASELINE_CONTENT_HEIGHT;
const MIN_UPPER_RATIO = 300 / BASELINE_CONTENT_HEIGHT;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function finiteRatio(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function roundRatio(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function viewportWidth(): number {
  return typeof window === 'undefined' ? BASELINE_WIDTH : Math.max(1, window.innerWidth);
}

function contentHeight(): number {
  if (typeof window === 'undefined') return BASELINE_CONTENT_HEIGHT;
  return Math.max(1, window.innerHeight - HEADER_HEIGHT);
}

function normalizeRatios(chat: number, library: number, timeline: number) {
  const chatRatio = clamp(
    finiteRatio(chat, DEFAULT_CHAT_RATIO),
    MIN_CHAT_RATIO,
    1 - MIN_LIBRARY_RATIO - MIN_PREVIEW_RATIO,
  );
  return {
    chatRatio,
    libraryRatio: clamp(
      finiteRatio(library, DEFAULT_LIBRARY_RATIO),
      MIN_LIBRARY_RATIO,
      1 - chatRatio - MIN_PREVIEW_RATIO,
    ),
    timelineRatio: clamp(
      finiteRatio(timeline, DEFAULT_TIMELINE_RATIO),
      MIN_TIMELINE_RATIO,
      1 - MIN_UPPER_RATIO,
    ),
  };
}

export interface PanelToggle { open: boolean; toggle: () => void }

export interface EditorPanelLayout {
  media: PanelToggle;
  timeline: PanelToggle;
  gridTemplateColumns: string;
  gridTemplateRows: string;
  resizeChat: (delta: number) => void;
  resizeLibrary: (delta: number) => void;
  resizeTimeline: (delta: number) => void;
}

/**
 * Keeps user-resized editor panels as viewport-relative ratios. CSS vw/fr tracks
 * then react to both window resizing and browser zoom without a JS resize loop.
 */
export function useEditorPanelLayout(chatCollapsed: boolean): EditorPanelLayout {
  // The AI does most of the editing, so a project opens with the chat, the video
  // and a slim timeline; the media library is one click away.
  const [mediaOpen, setMediaOpen] = usePersistedState('cc.mediaPanelOpen', false);
  const [timelineOpen, setTimelineOpen] = usePersistedState('cc.timelinePanelOpen', true);
  const [storedChatRatio, setChatRatio] = usePersistedState(
    'openchatcut.chatRatio.ui-v2',
    DEFAULT_CHAT_RATIO,
  );
  const [storedLibraryRatio, setLibraryRatio] = usePersistedState(
    'openchatcut.libraryRatio.ui-v2',
    DEFAULT_LIBRARY_RATIO,
  );
  const [storedTimelineRatio, setTimelineRatio] = usePersistedState(
    'openchatcut.timelineRatio.ui-v3',
    DEFAULT_TIMELINE_RATIO,
  );

  const { chatRatio, libraryRatio, timelineRatio } = normalizeRatios(
    storedChatRatio,
    storedLibraryRatio,
    storedTimelineRatio,
  );

  const chatTrack = chatCollapsed ? `${COLLAPSED_CHAT_WIDTH}px` : `${chatRatio * 100}vw`;
  const gridTemplateColumns = `${chatTrack} 0 ${mediaOpen ? `${libraryRatio * 100}vw` : '0px'} 0 minmax(0, 1fr)`;
  const gridTemplateRows = !timelineOpen
    ? `${HEADER_HEIGHT}px minmax(0, 1fr) 0 ${TRANSPORT_HEIGHT}px`
    : `${HEADER_HEIGHT}px minmax(0, ${1 - timelineRatio}fr) 0 minmax(0, ${timelineRatio}fr)`;

  const resizeChat = (delta: number) => setChatRatio((current) => roundRatio(clamp(
    finiteRatio(current, DEFAULT_CHAT_RATIO) + delta / viewportWidth(),
    MIN_CHAT_RATIO,
    1 - libraryRatio - MIN_PREVIEW_RATIO,
  )));
  const resizeLibrary = (delta: number) => setLibraryRatio((current) => {
    const chatShare = chatCollapsed ? COLLAPSED_CHAT_WIDTH / viewportWidth() : chatRatio;
    return roundRatio(clamp(
      finiteRatio(current, DEFAULT_LIBRARY_RATIO) + delta / viewportWidth(),
      MIN_LIBRARY_RATIO,
      1 - chatShare - MIN_PREVIEW_RATIO,
    ));
  });
  const resizeTimeline = (delta: number) => setTimelineRatio((current) => roundRatio(clamp(
    finiteRatio(current, DEFAULT_TIMELINE_RATIO) - delta / contentHeight(),
    MIN_TIMELINE_RATIO,
    1 - MIN_UPPER_RATIO,
  )));

  const media = { open: mediaOpen, toggle: () => setMediaOpen((v) => !v) };
  const timeline = { open: timelineOpen, toggle: () => setTimelineOpen((v) => !v) };
  return { media, timeline, gridTemplateColumns, gridTemplateRows, resizeChat, resizeLibrary, resizeTimeline };
}
