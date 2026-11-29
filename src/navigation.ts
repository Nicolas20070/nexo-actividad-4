import { matchPath } from 'react-router-dom';

export const paths = {
  dashboard: '/',
  suppliers: '/proveedores',
  contracts: '/contratos',
  documents: '/documentos',
  evaluations: '/evaluaciones',
  commitments: '/compromisos',
  calendar: '/calendario',
  alerts: '/alertas',
  audit: '/auditoria',
  settings: '/configuracion',
} as const;

export type Page = keyof typeof paths;

export function resolveLocation(pathname: string): { page: Page | null; detail?: string } {
  const contract = matchPath('/contratos/:id', pathname);
  if (contract) return { page: 'contracts', detail: contract.params.id };
  const page = (Object.keys(paths) as Page[]).find((key) => matchPath(paths[key], pathname));
  return { page: page ?? null };
}
