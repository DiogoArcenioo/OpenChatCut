/**
 * Outras telas (ex.: a narração da produção) pedem que o painel inicial abra
 * numa seção específica. O pedido vale para uma única abertura.
 */
const KEY = 'occ:home-section';

export function openHomeSection(section: string): void {
  try { sessionStorage.setItem(KEY, section); } catch { /* sem sessionStorage: abre na seção padrão */ }
  window.location.hash = '#/';
}

export function takeHomeSection<T extends string>(allowed: readonly T[]): T | undefined {
  try {
    const value = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return allowed.find((s) => s === value);
  } catch {
    return undefined;
  }
}
