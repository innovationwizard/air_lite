/**
 * La semana de despacho de Reyma: el documento que `agruparFurgones` propone
 * y Alexis edita. No inventa capacidad. Las cajas del pedido entran como
 * argumentos; el hueco de cada furgón mixto se llena con `CODIGO_RELLENO`
 * cuando esa fila trae cubicaje.
 */
import { WORKBOOK_CONSTANTS, type MrpDerived } from '../reyma/engine';
import {
  agruparFurgones,
  rellenoDe,
  CODIGO_RELLENO,
  PAREJA_INICIAL,
  type AgruparLinea,
  type ParejaCajas,
} from './agruparFurgones';
import { type PlanFurgon, type PlanOpts } from './planificacion';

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

export interface ProponerOpts extends PlanOpts {
  /**
   * Códigos que viajan solos. Si viene el arreglo, aunque vacío, es la lista.
   * Si no viene, se usa `codFurgonCompleto`.
   */
  codigosSolo?: string[];
  /**
   * Parejas que viajan con las mismas cajas. Si viene el arreglo, aunque vacío,
   * es la lista. Si no viene, se usa la pareja inicial.
   */
  parejas?: ParejaCajas[];
}

/** El pedido con cajas, y el relleno aunque esta semana su pedido sea cero. */
export function entraEnPropuesta(row: { cod: string; w: number | null; m: number }): boolean {
  return row.m > 0 && ((row.w ?? 0) > 0 || row.cod === CODIGO_RELLENO);
}

/**
 * Arma la semana en el orden del MRP: menor cobertura primero. Entra cada
 * fila con cajas y cubicaje. Un código de la lista sola viaja en furgones
 * enteros. Una pareja sube junta, con las mismas cajas, y el sobrante del
 * que pide más se queda fuera. El resto se parte cuando no cabe, y el
 * sobrante abre el siguiente. El hueco que queda en un furgón mixto se
 * llena con `CODIGO_RELLENO`.
 */
export function proponerSemana(
  rows: MrpDerived[],
  opts: ProponerOpts,
): { furgones: PlanFurgon[]; avisos: string[]; sugerido: number; sinSubir: AgruparLinea[] } {
  const solos = opts.codigosSolo !== undefined
    ? opts.codigosSolo.map((c) => c.trim()).filter(Boolean)
    : (opts.codFurgonCompleto ? [opts.codFurgonCompleto] : []);
  const parejas = opts.parejas !== undefined ? opts.parejas : [PAREJA_INICIAL];
  const orden = rows
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => (r.w ?? 0) > 0 && r.m > 0)
    .sort((a, b) => a.r.l - b.r.l || a.i - b.i)
    .map(({ r }) => r);
  const meta = new Map(rows.map((r) => [r.cod, r]));
  const packed = agruparFurgones(
    orden.map((r) => ({ codigo: r.cod, cajas: r.w ?? 0, cubicaje: r.m })),
    {
      capacidadM3: opts.capacidadM3,
      dias: opts.dias,
      maxPorDia: opts.maxPorDia,
      codigosSolo: solos,
      parejas,
      relleno: rellenoDe(rows.find((r) => r.cod === CODIGO_RELLENO)?.m),
    },
  );
  const furgones: PlanFurgon[] = packed.furgones.map((f) => ({
    no: f.no,
    dia: f.dia,
    dedicado: f.dedicado,
    lineas: f.lineas.map((l) => {
      const src = meta.get(l.codigo);
      return {
        cod: l.codigo,
        clave: src?.clave ?? '',
        desc: src?.descProv ?? '',
        cajas: l.cajas,
        cubicaje: l.cubicaje,
        m3: l.cajas * l.cubicaje,
      };
    }),
    totalCajas: f.totalCajas,
    totalM3: f.totalM3,
    pct: opts.capacidadM3 > 0 ? f.totalM3 / opts.capacidadM3 : 0,
  }));
  return { furgones, avisos: packed.avisos, sugerido: packed.sugerido, sinSubir: packed.sinSubir };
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
