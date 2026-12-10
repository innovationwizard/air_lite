/**
 * Pastillas de la sesión. Apagar una trata ese componente como cero en la
 * suma de esa columna y de esa vista nada más. El motor no cambia: se le
 * pasa la fila ya recortada, y con todas encendidas la fila es la original.
 */
import { sumarTransitoPorBodega } from '../reyma/engine';
import type { VivoRow } from './types';

export type VistaPastillas = 'modelo' | 'SJ' | 'ZAC' | 'PET' | 'Z11';

const SEP = '\u0000';

export function clavePastilla(vista: VistaPastillas, columna: string, etiqueta: string): string {
  return `${vista}${SEP}${columna}${SEP}${etiqueta}`;
}

export function alternarPastilla(apagadas: ReadonlySet<string>, clave: string): Set<string> {
  const next = new Set(apagadas);
  if (next.has(clave)) next.delete(clave);
  else next.add(clave);
  return next;
}

export function etiquetaEstaApagada(
  apagadas: ReadonlySet<string>,
  vista: VistaPastillas,
  columna: string,
  etiqueta: string,
): boolean {
  return apagadas.has(clavePastilla(vista, columna, etiqueta));
}

export function apagadasDeColumna(
  apagadas: ReadonlySet<string>,
  vista: VistaPastillas,
  columna: string,
): Set<string> {
  const prefix = `${vista}${SEP}${columna}${SEP}`;
  const out = new Set<string>();
  for (const clave of apagadas) {
    if (clave.startsWith(prefix)) out.add(clave.slice(prefix.length));
  }
  return out;
}

export function vistaTieneApagadas(apagadas: ReadonlySet<string>, vista: VistaPastillas): boolean {
  const prefix = `${vista}${SEP}`;
  for (const clave of apagadas) {
    if (clave.startsWith(prefix)) return true;
  }
  return false;
}

export interface ConfirmadoBodega {
  SJ: number;
  ZAC: number;
  PET: number;
}

/** Tránsito confirmado por destino, la misma cuenta que arma la columna del Modelo. */
export function confirmadoPorCodigo(
  facturas: Array<{ codigo: string; fecha: string; destino: string | null; cantidad: number; recibida?: boolean }>,
): Map<string, ConfirmadoBodega> {
  const porBodega = sumarTransitoPorBodega(facturas);
  const out = new Map<string, ConfirmadoBodega>();
  for (const [cod, rec] of porBodega) {
    out.set(cod, { SJ: rec.SJ ?? 0, ZAC: rec.ZAC ?? 0, PET: rec.PET ?? 0 });
  }
  return out;
}

function parte(apagada: boolean, monto: number): number {
  return apagada ? 0 : monto;
}

/**
 * Recorta los componentes del Modelo. El tránsito confirmado resta sólo el
 * destino apagado; lo que no tiene pastilla (otro destino) se queda.
 */
export function filaModeloConPills(
  row: VivoRow,
  apagadas: ReadonlySet<string>,
  confirmado: ConfirmadoBodega,
): VivoRow {
  const ap = (columna: string, etiqueta: string) => etiquetaEstaApagada(apagadas, 'modelo', columna, etiqueta);
  const sjConfirmado = typeof row.transitoSanJose === 'number' ? row.transitoSanJose : confirmado.SJ;
  let transito = row.transito;
  if (ap('transito', 'SJ')) transito -= sjConfirmado;
  if (ap('transito', 'ZAC')) transito -= confirmado.ZAC;
  if (ap('transito', 'PET')) transito -= confirmado.PET;
  return {
    ...row,
    sj: parte(ap('modelo.invDisp', 'SJ'), row.sj),
    z11: parte(ap('modelo.invDisp', 'Z11'), row.z11),
    pet: parte(ap('modelo.invDisp', 'PET'), row.pet),
    zac: parte(ap('modelo.invDisp', 'ZAC'), row.zac),
    pat: parte(ap('modelo.invDisp', 'PAT'), row.pat),
    psx: parte(ap('modelo.invDisp', 'PxS'), row.psx),
    transito,
    transitoNoConfirmado: parte(ap('transitoNoConfirmado', 'SJ'), row.transitoNoConfirmado ?? 0),
    entregaDirecta: parte(ap('entregaDirecta', 'ED'), row.entregaDirecta),
  };
}

/** Recorta Inv Disp Bodega, Tránsito y Tránsito no conf. del MRP de San José. */
export function filaMrpSjConPills(row: VivoRow, apagadas: ReadonlySet<string>): VivoRow {
  const ap = (columna: string, etiqueta: string) => etiquetaEstaApagada(apagadas, 'SJ', columna, etiqueta);
  return {
    ...row,
    sj: parte(ap('mrp.invDispBodega', 'SJ'), row.sj),
    pat: parte(ap('mrp.invDispBodega', 'PAT'), row.pat),
    psx: parte(ap('mrp.invDispBodega', 'PxS'), row.psx),
    transitoSanJose: ap('mrp.transito', 'SJ') ? 0 : row.transitoSanJose,
    transitoNoConfirmado: ap('transitoNoConfirmado', 'SJ') ? 0 : row.transitoNoConfirmado,
  };
}

/** Recorta Inv. bodega y Tránsito de la bodega regional que está en pantalla. */
export function filasRegionalesConPills(
  rows: VivoRow[],
  bodega: 'ZAC' | 'PET' | 'Z11',
  apagadas: ReadonlySet<string>,
): VivoRow[] {
  const invOff = etiquetaEstaApagada(apagadas, bodega, 'regional.inv', bodega);
  const trOff = etiquetaEstaApagada(apagadas, bodega, 'regional.transito', bodega);
  if (!invOff && !trOff) return rows;
  return rows.map((r) => {
    const next: VivoRow = { ...r };
    if (invOff) {
      if (bodega === 'ZAC') next.zac = 0;
      else if (bodega === 'PET') next.pet = 0;
      else next.z11 = 0;
    }
    if (trOff) next.transitoPorDestino = { ...r.transitoPorDestino, [bodega]: 0 };
    return next;
  });
}
