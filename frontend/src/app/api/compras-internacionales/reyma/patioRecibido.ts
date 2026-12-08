import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAll } from '@/lib/supabase/paginado';
import {
  guiasRecibidasPorPatio,
  mesesEnTransito,
  type GuiaPatio,
  type PatioSnapshot,
} from '@/app/(authenticated)/compras-internacionales/reyma/engine';

export interface FacturaParaPatio {
  guia: string | null;
  destino: string | null;
  fecha: string;
  codigo: string;
  cantidad: number;
  recibida?: boolean;
}

interface SyncRow { id: string; started_at: string }
interface StockRow { sync_id: string; codigo: string; cantidad: number }

/** The calendar day before `YYYY-MM-DD`, so the first snapshot is a baseline. */
function diaAnterior(fecha: string): string {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  const dt = new Date(Date.UTC(anio, mes - 1, dia));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

/**
 * San José guías still in transit whose patio rose, in one sync, by every
 * box on the guía, and whose boxes the latest patio still holds. Reads the
 * stock snapshots from the day before the earliest factura. Does not write.
 */
export async function guiasLlegadasAPatio(
  db: SupabaseClient,
  facturas: FacturaParaPatio[],
  ahora: Date = new Date(),
): Promise<string[]> {
  const meses = new Set(mesesEnTransito(ahora));
  const porGuia = new Map<string, { fecha: string; sanJose: boolean; lineas: Map<string, number> }>();
  for (const f of facturas) {
    if (f.recibida || !f.guia || f.destino === 'entrega-directa') continue;
    const fecha = String(f.fecha).slice(0, 10);
    if (!meses.has(fecha.slice(0, 7))) continue;
    const g = porGuia.get(f.guia) ?? { fecha, sanJose: true, lineas: new Map() };
    if (fecha < g.fecha) g.fecha = fecha;
    if (f.destino !== 'bodega-san-jose') g.sanJose = false;
    g.lineas.set(f.codigo, (g.lineas.get(f.codigo) ?? 0) + Number(f.cantidad));
    porGuia.set(f.guia, g);
  }
  const candidatas: GuiaPatio[] = [];
  for (const [guia, g] of porGuia) {
    if (!g.sanJose) continue;
    candidatas.push({
      guia,
      fecha: g.fecha,
      lineas: [...g.lineas.entries()].map(([codigo, cantidad]) => ({ codigo, cantidad })),
    });
  }
  if (candidatas.length === 0) return [];

  const codigos = [...new Set(candidatas.flatMap((g) => g.lineas.map((l) => l.codigo)))];
  const desde = diaAnterior(candidatas.reduce((min, g) => (g.fecha < min ? g.fecha : min), candidatas[0].fecha));
  const syncs = await fetchAll<SyncRow>(() =>
    db.from('sync_runs')
      .select('id, started_at')
      .eq('kind', 'reyma')
      .eq('status', 'success')
      .gte('started_at', `${desde}T06:00:00.000Z`),
    'id');
  syncs.sort((a, b) => a.started_at.localeCompare(b.started_at));
  if (syncs.length === 0) return [];

  const porSync = new Map<string, Record<string, number>>();
  for (const s of syncs) porSync.set(s.id, {});
  const LOTE = 40;
  const lotes: string[][] = [];
  for (let i = 0; i < syncs.length; i += LOTE) lotes.push(syncs.slice(i, i + LOTE).map((s) => s.id));
  const grupos = await Promise.all(lotes.map((ids) => fetchAll<StockRow>(() =>
    db.from('reyma_stock')
      .select('id, sync_id, codigo, cantidad')
      .eq('bodega', 'PAT')
      .in('sync_id', ids)
      .in('codigo', codigos),
    'id')));
  for (const filas of grupos) {
    for (const fila of filas) {
      const patio = porSync.get(fila.sync_id);
      if (patio) patio[fila.codigo] = Number(fila.cantidad);
    }
  }

  const snapshots: PatioSnapshot[] = syncs.map((s) => ({ at: s.started_at, patio: porSync.get(s.id) ?? {} }));
  return guiasRecibidasPorPatio(candidatas, snapshots);
}
