import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth/server';
import { CAN_VIEW_COMPRAS_INTERNACIONALES } from '@/lib/auth/roles';
import { createServerSupabaseClient, createServiceRoleClient } from '@/lib/supabase/server';
import { guiasLlegadasAPatio } from './patioRecibido';
import { noConfirmadoPorDestino } from './semana/store';
import { fetchAll } from '@/lib/supabase/paginado';
import { mesesEnTransito, sumarTransitoConfirmado, sumarTransitoPorBodega, type ModeloRow, type VentasRow } from '@/app/(authenticated)/compras-internacionales/reyma/engine';
import type {
  EnlaceFactura,
  EtaConfigPayload,
  FacturaLinea,
  FacturaPdfLinea,
  NcConfig,
  OrdenGlobal,
  PedidoGuardado,
  PlanGuardado,
  ReymaVivoPayload,
  SyncIssue,
  TransitoDetalle,
  VivoRow,
} from '@/app/(authenticated)/compras-internacionales/reyma-vivo/types';
import { DIAS_HABILES_DEFAULT } from '@/app/(authenticated)/compras-internacionales/reyma-vivo/eta';

export const dynamic = 'force-dynamic';

/**
 * GET /api/compras-internacionales/reyma — the LIVE Reyma model (Alexis / Compras Internacionales).
 *
 * Assembles the phase-1 engine's input shape from the latest successful
 * `reyma_*` sync (ml/odoo_sync_reyma.py). The engine itself runs client-side —
 * imported, never reimplemented — so this route only resolves DATA rules, all
 * measured/confirmed (docs/inventarios/RESPUESTAS_ALEXIS_2026-08-04.md):
 *
 *  - psx (pendientes por surtir) counts ONLY rows with edad <= 8 días (rule 3);
 *    the unfiltered total is returned alongside for transparency.
 *  - transito on the modelo is every factura still in transit this month or the
 *    previous one, every destination, taken from the clock in Guatemala.
 *    The weekly MRP of each bodega counts only the facturas going there.
 *    A loaded factura starts as EN TRÁNSITO CONFIRMADO. Marking the guía
 *    received drops it. A San José guía is marked received when one patio
 *    snapshot rises by every box on it, and that mark stays after the boxes
 *    move on into the bodega. Entrega directa stays out.
 *    Tránsito no confirmado is not added into the modelo column.
 *  - proyección default = promedio móvil of the last N complete months
 *    (N=2, Alexis: "sobre dos meses... se miraban aterrizaditos"; abierto a 3).
 *    Editable client-side; persistence lands in L3.
 *  - ventas stitched per source-resolution rule: sale_order (qty_delivered)
 *    wins where it has data (>= 2024-10); sales_history (SAE) fills earlier
 *    months. Documented deviation: mean Δ 72.8 cajas on overlap.
 *
 * RBAC: middleware check_route_access (migration 20260805000002) +
 * in-handler requireAuth(CAN_VIEW_COMPRAS_INTERNACIONALES).
 */

const MESES_PROMEDIO_MOVIL = 2;
const MAX_EDAD_PENDIENTES_DIAS = 8;
const COD_FURGON_COMPLETO = '77201046';

/** NUMERIC de Postgres a veces viaja como string. null se queda null. */
function numeroONull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? n : null;
}

function diasONull(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null;
  const dias = v.filter((d): d is string => typeof d === 'string' && d.trim() !== '');
  return dias.length > 0 ? dias : null;
}
// NC Duroport: lista medida (hoja NC del libro, 8 claves VT; Alexis 2026-08-04).
// La categoría ya no sirve de filtro: desde 2026-08-05 es x_studio_material.
const NC_CODIGOS = [
  '77201000', '77201035', '77201036', '77201039',
  '77201041', '77201046', '77201047', '77201064',
];
const SALE_ORDER_DESDE = { anio: 2024, mes: 10 }; // probe: sale.order.line starts 2024-10

interface ProductRowDb {
  codigo: string;
  clave: string | null;
  nombre_odoo: string | null;
  descripcion: string | null;
  categoria: string;
  categoria_fuente: string;
  cubicaje: number;
  precio_factura: number | null;
  activo: boolean;
}
interface StockRowDb { codigo: string; bodega: string; cantidad: number }
interface PendRowDb { codigo: string; cantidad: number; edad_dias: number | null; bodega_origen: string | null }
interface TransRowDb {
  codigo: string; po_name: string; fecha_planeada: string | null;
  cantidad_pendiente: number; destino: string | null;
  es_entrega_directa: boolean; es_fecha_pasada: boolean;
}
interface VentaRowDb { codigo: string; anio: number; mes: number; cajas: number; fuente: string; bodega: string }
interface OverrideRowDb { codigo: string; cajas: number | null; autor: string; created_at: string }
interface NcConfigRowDb {
  tarifa_usd: number; vigente_hasta: string | null; nota: string | null;
  autor: string; created_at: string;
}
interface NotaRowDb { po_name: string; eta: string | null; nota: string | null; autor: string; created_at: string }
interface FacturaRowDb {
  factura: string; fecha: string | null; referencia: string | null;
  tipo: 'factura' | 'nota_credito'; codigo: string; cantidad: number; precio_unit: number;
}
interface EtaConfigRowDb {
  destino: string; dias_habiles: number; autor: string; created_at: string;
}
interface PlanRowDb { semana: string; payload: unknown; autor: string; created_at: string }
interface PedidoRowDb { mes: string; payload: unknown; autor: string; created_at: string }
interface PoLineaRowDb {
  mes: string | null; po_name: string; codigo: string;
  cajas: number; recibidas: number; precio_unit: number | null;
}
interface FacturaPdfRowDb {
  folio_fiscal: string; factura: string; guia: string | null; destino: string | null;
  fecha: string; eta: string | null; codigo: string; clave: string;
  cantidad: number; precio_unit: number; recibida: boolean;
}
/** N14: enlace persistido PDF ↔ Odoo (append-only, última fila por par manda). */
interface MatchRowDb {
  folio_fiscal: string; factura: string; odoo_factura: string;
  tier: number; regla: string; estado: string; autor: string; created_at: string;
}

/** Parámetros por modelo. NULL = nadie lo ha declarado; no se sustituye. */
interface ModeloProveedorDb {
  slug: string; nombre: string; provisional: boolean;
  capacidad_m3: number | null; max_furgones_dia: number | null;
  furgones_semana: number | null; dias_despacho: string[] | null;
  cod_comodin: string | null; desc_comodin: string | null;
  semanas_seguridad: number | null; lead_time_dias: number | null;
  objetivo_semanas: number | null; alzas_precio_anio: number | null;
  notas: string | null;
}

/**
 * One row per code. A month can be two purchase orders (inicial + complemento);
 * the boxes add. A code on two lines of the same order adds too.
 */
function armarOrdenGlobal(
  lineas: PoLineaRowDb[],
  mes: string,
  fecha: string | null,
): OrdenGlobal | null {
  if (lineas.length === 0) return null;
  const nombres = [...new Set(lineas.map((l) => l.po_name))].sort();
  const porCodigo = new Map<string, { codigo: string; cajas: number; recibidas: number; precioUnit: number | null }>();
  for (const l of lineas) {
    const cajas = Number(l.cajas) || 0;
    const recibidas = Number(l.recibidas) || 0;
    const precio = l.precio_unit == null ? null : Number(l.precio_unit);
    const cur = porCodigo.get(l.codigo) ?? { codigo: l.codigo, cajas: 0, recibidas: 0, precioUnit: precio };
    cur.cajas += cajas;
    cur.recibidas += recibidas;
    if (cur.precioUnit == null && precio != null) cur.precioUnit = precio;
    porCodigo.set(l.codigo, cur);
  }
  return {
    mes: `${mes}-01`,
    poName: nombres.join(' + '),
    autor: 'Odoo',
    fecha: fecha ?? '',
    lineas: [...porCodigo.values()].sort((a, b) => a.codigo.localeCompare(b.codigo)),
  };
}

export async function GET(request: Request) {
  const auth = await requireAuth(CAN_VIEW_COMPRAS_INTERNACIONALES);
  if (auth instanceof Response) return auth;

  // A4.26 — el modelo que se está mirando. El MOTOR es el mismo para todos
  // («Es el mismo», 13-ago); lo que cambia es el alcance de códigos y los
  // parámetros. `reyma` por defecto, así que la ruta se comporta exactamente
  // como antes para quien no pide otra cosa.
  const modelo = (new URL(request.url).searchParams.get('modelo') ?? 'reyma').trim() || 'reyma';

  const service = await createServerSupabaseClient();
  try {
    // Last run that finished. A newer failed attempt stays out of this
    // payload, so the banner keeps the previous good sync. The page turns
    // the banner amber once that finish is three hours old.
    const { data: runs, error: runErr } = await service
      .from('sync_runs')
      .select('id, started_at, finished_at, counts')
      .eq('kind', 'reyma')
      .eq('status', 'success')
      .order('started_at', { ascending: false })
      .limit(1);
    if (runErr) throw new Error(runErr.message);
    if (!runs?.length) {
      return NextResponse.json(
        { error: 'Sin sincronización Reyma exitosa todavía — correr ml/odoo_sync_reyma.py' },
        { status: 503 },
      );
    }
    const run = runs[0];

    // Parámetros del modelo. Capacidad, días y máximo diario se leen de la fila
    // y un NULL se queda en NULL: no se rellena con el furgón de 100 m³ de Reyma.
    const { data: modeloCfgRaw } = await service
      .from('modelo_proveedor')
      .select('slug, nombre, provisional, capacidad_m3, max_furgones_dia, furgones_semana, '
        + 'dias_despacho, cod_comodin, desc_comodin, semanas_seguridad, lead_time_dias, '
        + 'objetivo_semanas, alzas_precio_anio, notas')
      .eq('slug', modelo).maybeSingle();
    const modeloCfg = modeloCfgRaw as ModeloProveedorDb | null;

    const [products, stock, pendientes, transito, ventas, issuesRaw] = await Promise.all([
      // El desempate por columna única NO ES OPCIONAL — ver `fetchAll` en
      // `@/lib/supabase/paginado`. Acá el duplicado no descoloca una fila: se
      // SUMA. Un pendiente contado dos veces es un pendiente que no existe.
      // `codigo` es la primary key de `reyma_products`; el resto usa `id`.
      fetchAll<ProductRowDb>(() =>
        service.from('reyma_products')
          .select('codigo, clave, nombre_odoo, descripcion, categoria, categoria_fuente, cubicaje, precio_factura, activo')
          .eq('en_alcance', true).eq('modelo', modelo), 'codigo'),
      fetchAll<StockRowDb>(() =>
        service.from('reyma_stock').select('codigo, bodega, cantidad')
          .eq('sync_id', run.id), 'id'),
      fetchAll<PendRowDb>(() =>
        service.from('reyma_pendientes').select('codigo, cantidad, edad_dias, bodega_origen')
          .eq('sync_id', run.id), 'id'),
      fetchAll<TransRowDb>(() =>
        service.from('reyma_transito')
          .select('codigo, po_name, fecha_planeada, cantidad_pendiente, destino, es_entrega_directa, es_fecha_pasada')
          .eq('sync_id', run.id), 'id'),
      fetchAll<VentaRowDb>(() =>
        service.from('reyma_ventas_mensuales').select('codigo, anio, mes, cajas, fuente, bodega'), 'id'),
      fetchAll<SyncIssue & { sync_id: string }>(() =>
        service.from('sync_issues').select('severity, entity, message, sync_id')
          .eq('sync_id', run.id), 'id'),
    ]);

    // ── L3 write-path state (append-only history; latest row wins)
    const [overridesRaw, ncRaw, notasRaw, facturasRaw, planesRaw, pedidosRaw, poLineasRaw, facturasPdfRaw, etaConfigRaw, matchRaw] = await Promise.all([
      // Append-only leído de más nuevo a más viejo: el desempate por `id`
      // (uuidv7 = orden de creación) también decide cuál gana cuando dos
      // comparten `created_at`, que antes quedaba al azar del planner.
      fetchAll<OverrideRowDb>(() =>
        service.from('reyma_proyeccion_overrides')
          .select('codigo, cajas, autor, created_at')
          .order('created_at', { ascending: false }),
        { columna: 'id', ascending: false }),
      service.from('reyma_nc_config')
        .select('tarifa_usd, vigente_hasta, nota, autor, created_at')
        .order('created_at', { ascending: false }).limit(1)
        .then(({ data, error }) => {
          if (error) throw new Error(error.message);
          return (data ?? []) as NcConfigRowDb[];
        }),
      fetchAll<NotaRowDb>(() =>
        service.from('reyma_furgon_notas')
          .select('po_name, eta, nota, autor, created_at')
          .order('created_at', { ascending: false }),
        { columna: 'id', ascending: false }),
      fetchAll<FacturaRowDb>(() =>
        service.from('reyma_facturas')
          .select('factura, fecha, referencia, tipo, codigo, cantidad, precio_unit')
          .eq('sync_id', run.id), 'id'),
      service.from('reyma_plan_despacho')
        .select('semana, payload, autor, created_at')
        .order('created_at', { ascending: false }).limit(1)
        .then(({ data, error }) => {
          if (error) throw new Error(error.message);
          return (data ?? []) as PlanRowDb[];
        }),
      service.from('reyma_pedido_mensual')
        .select('mes, payload, autor, created_at')
        .order('created_at', { ascending: false }).limit(1)
        .then(({ data, error }) => {
          if (error) throw new Error(error.message);
          return (data ?? []) as PedidoRowDb[];
        }),
      fetchAll<PoLineaRowDb>(() =>
        service.from('reyma_po_lineas')
          .select('mes, po_name, codigo, cajas, recibidas, precio_unit')
          .eq('sync_id', run.id), 'id'),
      fetchAll<FacturaPdfRowDb>(() =>
        service.from('reyma_facturas_pdf')
          .select('folio_fiscal, factura, guia, destino, fecha, eta, codigo, clave, cantidad, precio_unit, recibida'),
        'id'),
      fetchAll<EtaConfigRowDb>(() =>
        service.from('reyma_eta_config')
          .select('destino, dias_habiles, autor, created_at')
          .order('created_at', { ascending: false }),
        { columna: 'id', ascending: false }),
      fetchAll<MatchRowDb>(() =>
        service.from('reyma_factura_match')
          .select('folio_fiscal, factura, odoo_factura, tier, regla, estado, autor, created_at')
          .order('created_at', { ascending: false }),
        { columna: 'id', ascending: false }),
    ]);

    // ETA config: última fila por destino manda (append-only, mismo patrón que
    // los overrides). Default del módulo si un destino no tiene fila.
    const etaPorDestino: Record<string, number> = {};
    const etaDetalle: EtaConfigPayload['detalle'] = [];
    for (const c of etaConfigRaw) {
      if (etaPorDestino[c.destino] !== undefined) continue; // primera = más reciente
      etaPorDestino[c.destino] = c.dias_habiles;
      etaDetalle.push({
        destino: c.destino, diasHabiles: c.dias_habiles,
        autor: c.autor, fecha: c.created_at,
      });
    }
    const etaConfig: EtaConfigPayload = {
      porDestino: etaPorDestino,
      default: DIAS_HABILES_DEFAULT,
      detalle: etaDetalle.sort((x, y) => x.destino.localeCompare(y.destino)),
    };
    const overrideByCod = new Map<string, OverrideRowDb>();
    for (const o of overridesRaw) {
      if (!overrideByCod.has(o.codigo)) overrideByCod.set(o.codigo, o); // first = latest
    }
    const notaByPo = new Map<string, NotaRowDb>();
    for (const n of notasRaw) {
      if (!notaByPo.has(n.po_name)) notaByPo.set(n.po_name, n);
    }

    // ── ventas: stitch sources (sale_order wins from 2024-10; sales_history before)
    const soIdx = new Map<string, number>();
    const shIdx = new Map<string, number>();
    const soBodIdx = new Map<string, number>(); // `${codigo}|${anio}|${mes}|${bodega}` (L3.5)
    for (const v of ventas) {
      if (v.bodega && v.bodega !== 'GLOBAL') {
        if (v.fuente === 'sale_order') soBodIdx.set(`${v.codigo}|${v.anio}|${v.mes}|${v.bodega}`, v.cajas);
        continue;
      }
      const k = `${v.codigo}|${v.anio}|${v.mes}`;
      if (v.fuente === 'sale_order') soIdx.set(k, v.cajas);
      else shIdx.set(k, v.cajas);
    }
    const mesVenta = (codigo: string, anio: number, mes: number): number => {
      const k = `${codigo}|${anio}|${mes}`;
      const soHasData = anio > SALE_ORDER_DESDE.anio ||
        (anio === SALE_ORDER_DESDE.anio && mes >= SALE_ORDER_DESDE.mes);
      if (soHasData) return soIdx.get(k) ?? 0;
      return shIdx.get(k) ?? 0;
    };
    const now = new Date();
    const anioActual = now.getUTCFullYear();
    const mesActual = now.getUTCMonth() + 1;
    const ventasRows: VentasRow[] = products.map((p) => ({
      cod: p.codigo,
      clave: p.clave ?? '',
      prodReyma: p.nombre_odoo ?? '',
      desc: p.descripcion ?? '',
      v2024: Array.from({ length: 12 }, (_, i) => mesVenta(p.codigo, 2024, i + 1)),
      v2025: Array.from({ length: 12 }, (_, i) => mesVenta(p.codigo, 2025, i + 1)),
      v2026: Array.from({ length: mesActual }, (_, i) => mesVenta(p.codigo, 2026, i + 1)),
    }));

    // proyección default: promedio móvil de los últimos N meses COMPLETOS
    const mesesCompletos: Array<[number, number]> = [];
    for (let back = 1; back <= MESES_PROMEDIO_MOVIL; back++) {
      const d = new Date(Date.UTC(anioActual, mesActual - 1 - back, 1));
      mesesCompletos.push([d.getUTCFullYear(), d.getUTCMonth() + 1]);
    }
    const proyeccionDefault = (codigo: string): number => {
      const vals = mesesCompletos.map(([a, m]) => mesVenta(codigo, a, m));
      return Math.round(vals.reduce((x, y) => x + y, 0) / vals.length);
    };
    const BODEGAS_REGIONALES = ['SJ', 'Z11', 'PET', 'ZAC'];
    const proyeccionPorBodega = (codigo: string): Record<string, number> => {
      const out: Record<string, number> = {};
      for (const b of BODEGAS_REGIONALES) {
        const vals = mesesCompletos.map(([a, m]) => soBodIdx.get(`${codigo}|${a}|${m}|${b}`) ?? 0);
        out[b] = Math.round(vals.reduce((x, y) => x + y, 0) / vals.length);
      }
      return out;
    };

    // ── stock / pendientes / tránsito aggregation per código
    const stockIdx = new Map<string, Record<string, number>>();
    for (const s of stock) {
      const cur = stockIdx.get(s.codigo) ?? {};
      cur[s.bodega] = (cur[s.bodega] ?? 0) + s.cantidad;
      stockIdx.set(s.codigo, cur);
    }
    const psxContada = new Map<string, number>();
    const psxTotal = new Map<string, number>();
    const psxBod = new Map<string, Record<string, number>>();
    for (const p of pendientes) {
      psxTotal.set(p.codigo, (psxTotal.get(p.codigo) ?? 0) + p.cantidad);
      if (p.edad_dias !== null && p.edad_dias <= MAX_EDAD_PENDIENTES_DIAS) {
        psxContada.set(p.codigo, (psxContada.get(p.codigo) ?? 0) + p.cantidad);
        const bod = p.bodega_origen;
        if (bod) {
          const cur = psxBod.get(p.codigo) ?? {};
          cur[bod] = (cur[bod] ?? 0) + p.cantidad;
          psxBod.set(p.codigo, cur);
        }
      }
    }
    const transitoNormal = new Map<string, number>();
    const transitoDirecta = new Map<string, number>();
    const transitoBod = new Map<string, Record<string, number>>();
    for (const t of transito) {
      const target = t.es_entrega_directa ? transitoDirecta : transitoNormal;
      target.set(t.codigo, (target.get(t.codigo) ?? 0) + t.cantidad_pendiente);
      if (!t.es_entrega_directa && t.destino) {
        const cur = transitoBod.get(t.codigo) ?? {};
        cur[t.destino] = (cur[t.destino] ?? 0) + t.cantidad_pendiente;
        transitoBod.set(t.codigo, cur);
      }
    }

    // This month and the previous one, Guatemala. A factura stays in the sum
    // until that guía is marked received. A San José guía is marked when the
    // patio rises by all of its boxes. Entrega directa stays out.
    const llegadas = await guiasLlegadasAPatio(service, facturasPdfRaw);
    if (llegadas.length > 0) {
      const { error: recErr } = await createServiceRoleClient()
        .from('reyma_facturas_pdf')
        .update({ recibida: true })
        .in('guia', llegadas)
        .eq('recibida', false);
      if (recErr) throw new Error(recErr.message);
      const ya = new Set(llegadas);
      for (const f of facturasPdfRaw) {
        if (f.guia && ya.has(f.guia)) f.recibida = true;
      }
    }
    const lineasFactura = facturasPdfRaw.map((f) => ({
      codigo: f.codigo,
      fecha: f.fecha,
      destino: f.destino,
      cantidad: Number(f.cantidad),
      recibida: f.recibida,
    }));
    const transitoConfirmado = sumarTransitoConfirmado(lineasFactura);
    const transitoPorBodega = sumarTransitoPorBodega(lineasFactura);

    const sinFactura = await noConfirmadoPorDestino(service);
    const sinFacturaSj = sinFactura.porDestino.get('bodega-san-jose') ?? new Map<string, number>();
    const sinFacturaPet = sinFactura.porDestino.get('bodega-peten') ?? new Map<string, number>();
    const sinFacturaZac = sinFactura.porDestino.get('bodega-zacapa') ?? new Map<string, number>();
    const cobertura = new Map<string, number>();
    const { data: cobRows } = await service.from('reyma_cobertura_override').select('codigo, semanas');
    for (const c of cobRows ?? []) cobertura.set(c.codigo, Number(c.semanas));

    const rows: VivoRow[] = products.map((p) => {
      const st = stockIdx.get(p.codigo) ?? {};
      const ov = overrideByCod.get(p.codigo);
      const tieneOverride = ov !== undefined && ov.cajas !== null;
      const base: ModeloRow = {
        cod: p.codigo,
        clave: p.clave ?? '',
        prodReyma: p.nombre_odoo ?? '',
        desc: p.descripcion ?? '',
        cat: p.categoria,
        cub: p.cubicaje,
        precio: p.precio_factura ?? 0,
        sj: st['SJ'] ?? 0,
        z11: st['Z11'] ?? 0,
        pet: st['PET'] ?? 0,
        zac: st['ZAC'] ?? 0,
        pat: st['PAT'] ?? 0,
        psx: psxContada.get(p.codigo) ?? 0,
        transito: transitoConfirmado.get(p.codigo) ?? 0,
        transitoSanJose: transitoPorBodega.get(p.codigo)?.SJ ?? 0,
        transitoNoConfirmado: sinFacturaSj.get(p.codigo) ?? 0,
        semanasObjetivo: cobertura.get(p.codigo),
        proyeccion: tieneOverride ? (ov.cajas as number) : proyeccionDefault(p.codigo),
        proyOverride: tieneOverride,
        ventaPend: 0,
        descAniv: null,
      };
      return {
        ...base,
        entregaDirecta: transitoDirecta.get(p.codigo) ?? 0,
        psxTotal: psxTotal.get(p.codigo) ?? 0,
        categoriaEsFallback: p.categoria_fuente === 'xlsx',
        proyeccionInfo: tieneOverride ? { autor: ov.autor, fecha: ov.created_at } : null,
        psxPorBodega: psxBod.get(p.codigo) ?? {},
        transitoPorDestino: {
          SJ: transitoPorBodega.get(p.codigo)?.SJ ?? 0,
          PET: (transitoPorBodega.get(p.codigo)?.PET ?? 0) + (sinFacturaPet.get(p.codigo) ?? 0),
          ZAC: (transitoPorBodega.get(p.codigo)?.ZAC ?? 0) + (sinFacturaZac.get(p.codigo) ?? 0),
          Z11: transitoBod.get(p.codigo)?.Z11 ?? 0,
        },
        proyeccionPorBodega: proyeccionPorBodega(p.codigo),
      };
    });

    const transitoDetalle: TransitoDetalle[] = transito.map((t) => {
      const nota = notaByPo.get(t.po_name);
      return {
        codigo: t.codigo,
        poName: t.po_name,
        fechaPlaneada: t.fecha_planeada,
        cantidad: t.cantidad_pendiente,
        destino: t.destino,
        esEntregaDirecta: t.es_entrega_directa,
        esFechaPasada: t.es_fecha_pasada,
        eta: nota?.eta ?? null,
        // Las filas de tránsito de Odoo NO salen de una factura PDF, así que no
        // hay fecha impresa de la que calcular: la columna «ETA App» queda
        // vacía en vez de inventar una.
        etaCalculada: null,
        nota: nota?.nota ?? null,
        notaAutor: nota?.autor ?? null,
      };
    });

    const ncRow = ncRaw[0];
    const ncConfig: NcConfig = ncRow
      ? {
          tarifaUsd: ncRow.tarifa_usd,
          vigenteHasta: ncRow.vigente_hasta,
          nota: ncRow.nota,
          autor: ncRow.autor,
          fecha: ncRow.created_at,
        }
      : { tarifaUsd: 0.41, vigenteHasta: null, nota: null, autor: 'default', fecha: '' };

    const facturasOut: FacturaLinea[] = facturasRaw.map((f) => ({
      factura: f.factura,
      fecha: f.fecha,
      referencia: f.referencia,
      tipo: f.tipo,
      codigo: f.codigo,
      cantidad: f.cantidad,
      precioUnit: f.precio_unit,
    }));

    const planRow = planesRaw[0];
    const ultimoPlan: PlanGuardado | null = planRow
      ? { semana: planRow.semana, autor: planRow.autor, fecha: planRow.created_at, payload: planRow.payload }
      : null;
    const pedidoRow = pedidosRaw[0];
    const ultimoPedido: PedidoGuardado | null = pedidoRow
      ? { mes: pedidoRow.mes, autor: pedidoRow.autor, fecha: pedidoRow.created_at, payload: pedidoRow.payload }
      : null;

    // Baseline: this month in Guatemala, or the previous one while this month
    // still has no central order. Lines with no month are an old snapshot
    // (the August seed) and are not a baseline.
    const [mesOrdenPrevio, mesOrdenActual] = mesesEnTransito();
    const lineasDelMes = (clave: string) => poLineasRaw.filter((l) => (l.mes ?? '').slice(0, 7) === clave);
    const delActual = lineasDelMes(mesOrdenActual);
    const delPrevio = lineasDelMes(mesOrdenPrevio);
    const lineasMes = delActual.length > 0 ? delActual : delPrevio;
    const mesBaseline = delActual.length > 0 ? mesOrdenActual : mesOrdenPrevio;
    const ordenGlobal = armarOrdenGlobal(lineasMes, mesBaseline, run.finished_at ?? run.started_at);
    // N14 — enlaces vigentes: la última fila por par (folio, bill) manda, y los
    // rechazos NO se publican como enlace (vetan el par, no lo crean). La cola
    // de excepciones la calcula el cliente con el mismo motor puro.
    const enlaceVisto = new Set<string>();
    const enlacesFactura: EnlaceFactura[] = [];
    for (const m of matchRaw) {
      const k = `${m.folio_fiscal}|${m.odoo_factura}`;
      if (enlaceVisto.has(k)) continue; // primera = más reciente
      enlaceVisto.add(k);
      enlacesFactura.push({
        folioFiscal: m.folio_fiscal, factura: m.factura, odooFactura: m.odoo_factura,
        tier: m.tier as EnlaceFactura['tier'], regla: m.regla,
        estado: m.estado as EnlaceFactura['estado'], autor: m.autor, fecha: m.created_at,
      });
    }

    const facturasPdf: FacturaPdfLinea[] = facturasPdfRaw.map((f) => ({
      folioFiscal: f.folio_fiscal, factura: f.factura, guia: f.guia, destino: f.destino,
      fecha: f.fecha, eta: f.eta, codigo: f.codigo, clave: f.clave,
      cantidad: f.cantidad, precioUnit: f.precio_unit, recibida: f.recibida,
    }));

    const payload: ReymaVivoPayload = {
      sync: {
        id: run.id,
        startedAt: run.started_at,
        finishedAt: run.finished_at,
        counts: (run.counts ?? {}) as Record<string, number>,
      },
      // A4.26 — los parámetros del modelo que se está mirando.
      //
      // Capacidad, días de despacho y máximo por día salen de `modelo_proveedor`.
      // NULL viaja como null: la pantalla lo muestra y no arma furgones con el
      // 100 m³ de Reyma. El código de furgón completo sí conserva el piso de
      // Reyma (VT10) porque es la regla medida del libro, no un volumen.
      modelo: {
        slug: modeloCfg?.slug ?? 'reyma',
        nombre: modeloCfg?.nombre ?? 'Reyma',
        provisional: modeloCfg?.provisional ?? false,
        furgonesSemana: numeroONull(modeloCfg?.furgones_semana),
        maxFurgonesDia: numeroONull(modeloCfg?.max_furgones_dia),
        diasDespacho: diasONull(modeloCfg?.dias_despacho),
        semanasSeguridad: modeloCfg?.semanas_seguridad ?? null,
        leadTimeDias: modeloCfg?.lead_time_dias ?? null,
        objetivoSemanas: modeloCfg?.objetivo_semanas ?? null,
        alzasPrecioAnio: modeloCfg?.alzas_precio_anio ?? null,
        descComodin: modeloCfg?.desc_comodin ?? null,
        notas: modeloCfg?.notas ?? null,
      },
      config: {
        capacidadM3: numeroONull(modeloCfg?.capacidad_m3),
        codFurgonCompleto: modeloCfg?.cod_comodin ?? COD_FURGON_COMPLETO,
        mesesPromedioMovil: MESES_PROMEDIO_MOVIL,
        maxEdadPendientesDias: MAX_EDAD_PENDIENTES_DIAS,
        ncCodigos: NC_CODIGOS,
      },
      rows,
      ventas: ventasRows,
      transitoDetalle,
      issues: issuesRaw.map(({ severity, entity, message }) => ({ severity, entity, message })),
      facturas: facturasOut,
      ncConfig,
      ultimoPlan,
      ultimoPedido,
      ordenGlobal,
      facturasPdf,
      transitoNoConfirmadoLineas: sinFactura.lineas,
      enlacesFactura,
      etaConfig,
    };
    return NextResponse.json(payload);
  } catch (e) {
    const message = e instanceof Error ? e.message : 'error desconocido';
    return NextResponse.json({ error: `No se pudo armar el modelo vivo: ${message}` }, { status: 500 });
  }
}
