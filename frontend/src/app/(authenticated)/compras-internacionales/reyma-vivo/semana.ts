/**
 * La semana de despacho de Reyma: el documento que `packLines` propone y
 * Alexis edita. No inventa capacidad ni cajas. La capacidad y el código que
 * viaja solo entran como argumentos, los mismos que ya usa el packer.
 */
import { WORKBOOK_CONSTANTS, type MrpDerived } from '../reyma/engine';
import { generarPlan, type PlanFurgon, type PlanOpts } from './planificacion';

export const DESTINO_DIRECTA = 'entrega-directa';

export interface LineaSemana {
  codigo: string;
  cajasPropuestas: number;
  cajas: number;
}

export interface FurgonSemana {
  numero: number;
  dia: string | null;
  dedicado: boolean;
  destino: string;
  cliente: string | null;
  estado: string;
  folio: string | null;
  lineas: LineaSemana[];
}

/** Jueves de la semana calendario de `iso` (lunes a domingo). */
export function juevesDeLaSemana(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  const dow = utc.getUTCDay();
  const lunesBase = dow === 0 ? 7 : dow;
  utc.setUTCDate(utc.getUTCDate() + (4 - lunesBase));
  return utc.toISOString().slice(0, 10);
}

export function esJueves(iso: string): boolean {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 4;
}

/** Día del mes y cantidad de días de ese mes. Para ponerlos al lado del fill. */
export function fraccionMes(iso: string): { dia: number; dias: number } {
  const [y, m, d] = iso.split('-').map(Number);
  return { dia: d, dias: new Date(Date.UTC(y, m, 0)).getUTCDate() };
}

/**
 * Arma la semana con el packer que ya existe. Entran las filas cuya cobertura
 * está bajo la zona de esa fila (`semanasObjetivo`, que sin override es
 * `mrpSafetyWeeks`). Un código en el borde de la zona no entra.
 */
export function proponerSemana(rows: MrpDerived[], opts: PlanOpts): { furgones: PlanFurgon[]; avisos: string[] } {
  const zona = rows.filter((r) => r.l < r.semanasObjetivo && (r.w ?? 0) > 0 && r.m > 0);
  return generarPlan(zona, opts);
}

export function cajasPorFurgonCompleto(capacidad: number, cubicaje: number): number {
  if (!(capacidad > 0) || !(cubicaje > 0)) return 0;
  return Math.floor(capacidad / cubicaje);
}

/** Cajas que ya se mandaron y todavía no tienen factura, por código. La entrega directa no entra. */
export function cajasNoConfirmadas(
  furgones: FurgonSemana[],
  destino: string,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const f of furgones) {
    if (f.folio) continue;
    if (f.destino === DESTINO_DIRECTA) continue;
    if (f.destino !== destino) continue;
    if (f.estado !== 'enviado' && f.estado !== 'editado') continue;
    for (const l of f.lineas) {
      out.set(l.codigo, (out.get(l.codigo) ?? 0) + l.cajas);
    }
  }
  return out;
}

/** Cambia las cajas de un código y deja el resto de las líneas como estaban. */
export function aplicarCajas(lineas: LineaSemana[], codigo: string, cajas: number): LineaSemana[] {
  return lineas.map((l) => (l.codigo === codigo ? { ...l, cajas } : l));
}

/**
 * Un furgón, una factura. Devuelve el motivo del rechazo, o null si se puede enlazar.
 */
export function rechazoDeEnlace(
  furgon: { folio: string | null },
  factura: { folio: string; furgonId: string | null },
): string | null {
  if (furgon.folio) return 'Ese furgón ya tiene factura';
  if (factura.furgonId) return 'Esa factura ya está en un furgón';
  return null;
}

/** El patio de ahora menos el patio de la fecha de la factura cubre cada código del furgón. */
export function patioAlcanza(
  lineas: { codigo: string; cajas: number }[],
  antes: Record<string, number> | null,
  ahora: Record<string, number>,
): boolean {
  if (!antes || lineas.length === 0) return false;
  return lineas.every((l) => (ahora[l.codigo] ?? 0) - (antes[l.codigo] ?? 0) >= l.cajas);
}

export function cabeEnFurgon(m3Actual: number, m3Extra: number, capacidad: number): boolean {
  return m3Actual + m3Extra <= capacidad + 1e-9;
}

/** La banda que el motor ya usa cuando Alexis no escribió otra para el código. */
export function zonaPorDefecto(): number {
  return WORKBOOK_CONSTANTS.mrpSafetyWeeks;
}
