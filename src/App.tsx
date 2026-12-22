
import { ProductionRoute } from './components/production/ProductionWorkspace';
import { ScriptRoute } from './components/scripts/ScriptWorkspace';
import { useLayoutEffect } from 'react';
import { applySurface } from './skins';
import { useT } from './i18n/locale';
import {
  useAgentBackendSync,
  useAppRoute,
  useProjects,
} from './app/appShell';
import { AppSplash, DashboardRoute, EditorRoute } from './app/AppViews';
import { useInferenceWarmup } from './hooks/useInferenceWarmup';
import { useUiScaleShortcuts } from './hooks/useUiScaleShortcuts';

export default function App() {
  const t = useT();
  const route = useAppRoute();
  const surface = route.name === 'editor' ? 'editor' : 'system';
  useLayoutEffect(() => applySurface(surface), [surface]);
  useAgentBackendSync();
  // No warmup where the editor can't open (insecure context, see editorAccess).
  useInferenceWarmup(route.name === 'editor' && window.isSecureContext);
  useUiScaleShortcuts();
  const { projects, refresh } = useProjects();

  if (route.name === 'production') return <ProductionRoute key={route.id} id={route.id} />;
  if (route.name === 'script') return <ScriptRoute key={route.id} id={route.id} />;
  if (!projects) return <AppSplash text={t('加载中…')} />;
  if (route.name === 'editor') {
    return <EditorRoute route={route} projects={projects} refresh={refresh} />;
  }
  return <DashboardRoute projects={projects} refresh={refresh} />;
}
