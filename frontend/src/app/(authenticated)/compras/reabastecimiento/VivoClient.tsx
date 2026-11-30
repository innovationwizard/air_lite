'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Boxes, ChevronDown, ChevronUp, ChevronsUpDown, CloudOff, Info, ListFilter, Loader2, PackageCheck,
  Pencil, Radio, RefreshCw, Search, TrendingUp, X,
} from 'lucide-react';
import { MAX_MANUAL_QTY } from '@/lib/compras/qty';
import { type Tendencia, type Alerta, SIN_REFERENCIA_ANIO_ANTERIOR } from '@/lib/compras/tendencia';
import { tablaATsv } from '@/lib/compras/tabla';
import {
  CLASES_ABC, type ClaseAbc, claveCanal, esClaveCanal,
  type ClaveOrden, type ClaveOrdenNumerica, type FiltroRango, type OperadorRango,
  type Orden, claveRef, siguienteOrden, vista,
} from '@/lib/compras/tabla';
import { computeKpis, computeAlza, computeTopProveedores } from '@/lib/compras/statusMetrics';
import { fmtM3, m3Sugerido, cantidadACubicar } from '@/lib/compras/cubicaje';
import { BODEGA_LABEL, BODEGA_ZONA_11, bodegaOrigen, bodegaTienePatio, bodegasReferencia, etiquetaBodega, ordenarBodegas } from '@/lib/compras/bodega';
import { COBERTURA_DEFAULTS, esCoberturaValida } from '@/lib/compras/cobertura';
import { syncAgeLabel, syncIsStale } from '@/lib/syncFreshness';
import { ExportarExcel } from './ExportarExcel';
import { SnapshotButton } from './SnapshotButton';
import { ProveedorFiltro, type ProveedorGrupo } from './ProveedorFiltro';
import { ProveedorGruposPanel } from './ProveedorGruposPanel';
import { PorqueDrawer, type FilaPorque } from './PorqueDrawer';
import { ABC_CUTOFFS } from '@/lib/compras/configRules';
import type { ColumnaPorque } from '@/lib/compras/reglasConfig';
import type { CalcRules } from '@/lib/compras/configRules';
import { TREND_THRESHOLDS } from '@/lib/compras/tendencia';
import { useUserRole } from '@/lib/auth/useUserRole';
import { CAN_MANAGE_SUPPLIER_GROUPS, isAuthorized } from '@/lib/auth/roles';
import {
  COBERTURA_DEFAULT_DIAS,
  DOH_BANDS, ENGINE_FACTORS,
  type DohBands, type ProductRow, type Sev, sugerido, doh as dohOf, sev, fmt,
} from '@/lib/compras/reabastecimientoEngine';

/**
 * Live client for /compras/reabastecimiento.
 *
 * Rows come computed from the API (engine applied server-side). Inline edits
 * (Tránsito) recompute locally with the SAME imported engine for instant
 * feedback, POST the entry (append-only), then silently refetch so the
 * server stays the source of truth. Pendiente de tomar reserva is NOT
 * editable any more (2026-09-11): it comes live from Odoo on every load —
 * Wilmer's own «Wilmer - Reservas.» filter — and ¿? means Odoo did not
 * answer, never "not typed yet".
 */

/**
 * Cuántas filas pinta la tabla. Es un tope de RENDER, no un filtro: el export
 * se lleva todas las del filtro y lo dice, porque Excel es justamente a donde
 * él va cuando el trabajo no cabe en una pantalla.
 */
const MAX_FILAS_RENDER = 400;

const SEV_PILL: Record<Sev, string> = {
  crit: 'bg-red-100 text-red-700',
  low: 'bg-amber-100 text-amber-700',
  ok: 'bg-emerald-100 text-emerald-700',
  exc: 'bg-blue-100 text-blue-700',
};

const ABC_PILL: Record<ApiRow['abc'], string> = {
  A: 'bg-emerald-100 text-emerald-700',
  B: 'bg-blue-100 text-blue-700',
  C: 'bg-amber-100 text-amber-700',
  D: 'bg-gray-100 text-gray-500',
};

/**
 * Tooltips state what each title INCLUDES and EXCLUDES, verbatim from the
 * synced composition — so any disagreement with Wilmer's mental model surfaces
 * as a bug report instead of a silent mismatch (Jorge, 2026-08-11).
 */
const BODEGA_TIP: Record<string, string> = {
  General:
    'Existencias de TODAS las bodegas físicas (incluye tiendas y Zona 11), MENOS 5DEP (reempaque). '
    + 'NO incluye Entrada/patio ni tránsito (regla Wilmer 2026-08-06).',
  'San Jose VN':
    'Existencias de 1CET/Existencias (Bodega Central) únicamente. '
    + 'No incluye tiendas, Zona 11, ni Entrada/patio (el patio se muestra aparte).',
  // Separadas el 2026-08-21 (W11): antes eran una sola bodega 'Zacapa-Petén'.
  // Wilmer: "Zacapa me debe de dar la venta de ambos, pero separada y sumada" —
  // acá va la parte SEPARADA; el total de las dos todavía no tiene vista propia.
  Zacapa:
    'Existencias de 4ZAC/Existencias (Zacapa) únicamente. No incluye Entrada/patio. '
    + '⚠️ Zacapa abastece a Petén, así que parte de esta existencia va de paso — '
    + 'no toda es demanda de Zacapa.',
  'Petén':
    'Existencias de 3PET/Existencias (Petén) únicamente. No incluye Entrada/patio. '
    + 'Petén se abastece DESDE Zacapa, no directamente de San José.',
};

const COL_TIP = {
  sugBodega:
    'Lo que el encargado del centro de distribución pidió ADEMÁS, para esta bodega. '
    + 'Se SUMA al Sugerido: no lo reemplaza, porque es un pedido adicional y no una '
    + 'corrección de la proyección. Vaciar la casilla quita la captura.',
  cod: 'Código del producto (SKU) — identidad estable desde SAE, igual que en Odoo.',
  desc: 'Descripción y proveedor del catálogo de Odoo.',
  abc:
    'Clasificación ABC de esta bodega, sobre Ord. 3m (Wilmer): '
    + 'A = acumula el primer 50% del ordenado · B = siguiente 30% · C = siguiente 15% (y la cola). '
    + 'D = menos de 10 unidades ordenadas en 3 meses, sin importar el ranking.',
  exist:
    'Existencias − reservado − pendiente de tomar reserva (en vivo desde Odoo). '
    + 'NO incluye patio ni tránsito.',
  patio: (bodega: string) => bodegaTienePatio(bodega)
    ? 'Solo 1CET/Entrada: furgones en el patio de Bodega Central. '
      + 'Se muestra aparte y NO entra al cálculo (igual que en el Excel).'
    : `${BODEGA_LABEL[bodega] ?? bodega} no tiene patio. Los furgones están en San José `
      + '(1CET/Entrada) y se ven en esa pestaña. Acá el patio es 0 y no entra al cálculo.',
  doh:
    'Días de inventario: exist. neta ÷ (promedio 3 meses ÷ 26 días hábiles). '
    + 'No es la cobertura de 90 días ni los días de Operaciones (ventas de 30 días / 30). '
    + 'Venta = ordenado (excluye cotización, cotización enviada y cancelado). '
    + 'Semáforo aprobado 2026-08-06: crítico < 3 · bajo < 7 · normal 7–30 · exceso > 30.',
  trans:
    'Órdenes de compra confirmadas con fecha de entrega FUTURA (fechas pasadas no cuentan). '
    + 'Editable: tu valor manual reemplaza al sincronizado (p. ej. el mensual de Carvajal). '
    + 'El botón ✕ quita tu captura y vuelve al valor sincronizado.',
  pend:
    'Pendiente de tomar reserva — EN VIVO desde Odoo en cada carga, con tu mismo filtro '
    + '«Wilmer - Reservas.»: entregas y traslados internos abiertos que SALEN de las existencias '
    + 'de la bodega, Demanda − Cantidad reservada (todos los estados no finales, incluido borrador). '
    + 'Va en la unidad de stock del producto, la misma de Existencias: un movimiento en unidades '
    + 'sueltas se convierte a cajas o fardos antes de restar, si no la exist. neta sale negativa '
    + 'con el inventario de Odoo en positivo. '
    + 'Resta de la exist. neta. ¿? significa que Odoo no respondió en esta carga, no cero; '
    + '0 significa que Odoo respondió y no hay nada abierto.',
  adic: 'TOTAL que entra al pedido: forecast comercial del mes en captura (sólo compra '
    + 'extraordinaria, sumando los canales) más lo que pidió la bodega. El desglose por '
    + 'canal está en las columnas siguientes.',
  canal: 'Lo que pidió ESTE canal para el mes en captura. Arriba, la compra extraordinaria: '
    + 'certeza con destinatario, entra al pedido. Debajo en gris, «N rev.»: temporada o '
    + 'faltante/crítico, que son proyección del canal y NO suman al Sugerido — se discuten '
    + 'en la reunión mensual. Clic para ordenar por lo que pidió este canal (de mayor a '
    + 'menor; otro clic invierte); lo que va a revisión no ordena.',
  ord: 'ORDENADO — la base de Wilmer y la ÚNICA que alimenta el Sugerido. '
    + 'Promedio mensual de cantidad ordenada (sale.order.line, estados venta y hecho; '
    + 'excluye cotización, cotización enviada y cancelado), por bodega de la orden.',
  fact: 'FACTURADO — la base de Raquel/contabilidad, SOLO informativa: no toca el Sugerido. '
    + 'Filtro de ella (2026-07-28): facturas publicadas, ni borrador ni canceladas, '
    + 'cuentas de INGRESO (nunca bancos, circular ni gastos); las notas de crédito restan. '
    + 'Por bodega = diario del CD correspondiente. En General = todos los diarios, '
    + 'igual que Ordenado General es todas las bodegas.',
  mes: 'Venta ORDENADA del mes en curso (parcial) y el ritmo que implica para 30 días. '
    + 'Es la comparación que pidió Wilmer el 2026-08-20: la venta del mes contra el promedio. '
    + 'Los promedios de 6 y 3 meses van por detrás cuando la demanda se mueve; esta columna '
    + 'muestra lo que ellos todavía no ven. No alimenta el Sugerido.',
  tend: 'TENDENCIA — ▲ ALZA marca los productos con DOS ALZAS SEGUIDAS: los últimos tres '
    + 'meses completos subiendo uno sobre otro. Dos y no tres, a propósito — avisar lo antes '
    + 'posible; una sola alza no significa nada y esperar una tercera llega tarde. '
    + 'Es el aviso que pidió Wilmer el 2026-08-20: '
    + '"que me tire un signo de advertencia y que diga que está subiendo… entonces yo voy a '
    + 'revisar ya mejor mi Odoo y yo digo: ah sí, este amerita que le suba la punta". '
    + 'NO cambia el Sugerido — la decisión sigue siendo suya. '
    + 'El mes en curso no cuenta (está incompleto). '
    + '¿? = todavía no se puede evaluar (falta la serie mensual); no significa "sin tendencia".',
  gap: 'Facturado 3m − Ordenado 3m, en % de lo ordenado. '
    + 'Un delta grande no es un error: son perímetros distintos. '
    + 'Lo facturado en tiendas se muestra aparte, abajo, y NUNCA se suma a una bodega.',
  sug:
    'Sugerido = max(0, forecast − max(0, exist. neta + tránsito − proyección)) + adicional. '
    + 'Forecast: promedio(6m, 3m, estacional) × 1.1 en General; promedio(6m, 3m) por bodega. '
    + 'Proyección: (promedio 3m ÷ 20) × ventana (10 General / 5 por bodega). '
    + '⚠️ El forecast se escala a los DÍAS QUE CUBRE esta bodega — 30 por defecto, '
    + '15 en Zacapa y Petén desde el 2026-08-21 a pedido de Wilmer, porque se resurten '
    + 'desde San José y no del proveedor. La ventana de proyección y el DOH NO cambian.',
  origenExist: (origen: string, bodega: string) =>
    `EXISTENCIA NETA DE ${origen.toUpperCase()}, la bodega que abastece a ${bodega} — `
    + 'la misma cifra que muestra su propia pestaña (existencias − reservado − pendiente en vivo). '
    + 'Debajo, en gris, lo que ella misma vende al mes (Ord. 3m). Es para decidir COMPRAR o '
    + 'TRASLADAR sin cambiar de pestaña — Wilmer, 2026-08-26: "si aquí me dijera que en '
    + 'San José hay 50, pero la venta mensual de San José son 200, yo no voy a trasladar esos 50". '
    + '— = el producto no existe en esa bodega (no es cero).',
  origenDoh: (origen: string, bodega: string) =>
    `DOH DE ${origen.toUpperCase()}: existencias ÷ (promedio 3 meses ÷ 26) de la bodega que abastece a ${bodega}. `
    + 'Misma cuenta que la columna DOH, no la cobertura de 90 días. Mismo semáforo: en rojo o ámbar no puede prestar; '
    + 'en azul (exceso, > 30 días) es candidata a traslado. Ordená por esta columna para ver '
    + 'primero lo que un traslado cubriría. ¿? = no hay venta ordenada en 3 meses y los días no se pueden calcular.',
  referenciaExist: (origen: string, bodega: string) =>
    `EXISTENCIA NETA DE ${origen.toUpperCase()} mientras se trabaja ${bodega}: existencias − reservado − pendiente en vivo. `
    + 'Debajo, en gris, lo que esa bodega vende al mes (Ord. 3m). Sirve para trasladar existencia antes de comprar. '
    + '— = el producto no está en esa bodega (no es cero).',
  referenciaDoh: (origen: string) =>
    `DOH DE ${origen.toUpperCase()}: existencias ÷ (promedio 3 meses ÷ 26). `
    + '¿? = no hay venta ordenada en 3 meses y los días no se pueden calcular. No es cero.',
  aPedir:
    'Cantidad que digitás para cubicar esta línea en esta bodega. Vacía = el cubicaje, la copia y el Excel '
    + 'usan el Sugerido. Un número no cambia el Sugerido ni lo que pidió la bodega. '
    + 'El botón ✕ quita la captura.',
  m3:
    'CUBICAJE de la cantidad a pedir: A pedir × m³ por unidad cuando digitaste la casilla, '
    + 'y Sugerido × m³ por unidad cuando está vacía. '
    + 'Es lo que pidió Wilmer el 2026-08-26: "los metros cúbicos del sugerido… tengo un límite '
    + 'de 3 furgones locales, entonces yo tengo que cubicar no más de eso". '
    + '¿? = el producto NO tiene volumen medido en Odoo — no es cero, y por eso no entra al '
    + 'total de arriba. ⚠️ La unidad del volumen de Odoo todavía no está verificada contra la '
    + 'UoM de stock, y las bolsas están mal medidas (O7, remedición pendiente).',
} as const;

interface ApiRow {
  productId: number;
  cod: string; desc: string; prov: string; cat: string;
  /** Grupo de proveedores (2026-09-04) — null si el proveedor no está agrupado. */
  provGroupId: string | null;
  /** ABC (Wilmer, 2026-09-03) — ver classifyAbc en rows.ts. */
  abc: 'A' | 'B' | 'C' | 'D';
  /** m³ por unidad. null = sin medir — nunca 0, ver volumenM3 en rows.ts. */
  volM3: number | null;
  /**
   * W18 — la bodega que ABASTECE a ésta, en sus propias cifras (ver rows.ts).
   * null = sin origen (meta.bodegaOrigen null) o el producto no está allá.
   */
  origen: {
    exist: number; existencias: number; reserved: number; patio: number;
    pending: number | null; p3: number; doh: number | null;
  } | null;
  /** Inventario de otras bodegas, en el orden de las columnas. */
  referencias?: { bodega: string; etiqueta: string; dato: ApiRow['origen'] }[];
  /** Cantidad digitada para cubicar. null = la casilla está vacía. */
  cantidadPedida?: number | null;
  /** Odoo product.template "Can be Purchased" — drives el filtro «Solo comprables». */
  purchaseOk: boolean;
  exist: number; existencias: number; reserved: number; patio: number;
  /** Live from Odoo this load. null = Odoo did not answer (flags.pendingUnknown); 0 = nothing open. */
  pending: number | null;
  trans: number; transOverridden: boolean;
  adic: number; adicComercial: number; sugBodega: number | null;
  /** Proyección comercial a revisión (temporada + crítico) — se muestra, no se suma. */
  adicRevision: number;
  /** QUIÉN pidió CUÁNTO: slug del canal → sus cantidades. */
  adicPorArea: Record<string, { directo: number; aRevision: number }>;
  proyeccion?: number;
  divergencia?: { estado: string; pct: number | null; motivo: string | null };
  transitoDetalle: { fecha: string | null; qty: number; orden: string | null }[];
  p6: number; p3: number; h: number; win: number;
  /** G4 invoiced lens — display only, never fed to the engine. null = sync has not computed it. */
  f6: number | null; f3: number | null;
  /** Venta del mes en curso (parcial), días transcurridos y ritmo a 30 días. Display only. */
  mtd: number | null; mtdDias: number | null; mtdRitmo: number | null;
  seasonalMotivo: string | null;
  /** Rising-trend evaluation over the last 3 complete months. Display only. */
  tendencia: Tendencia;
  alerta: Alerta;
  doh: number; sug: number;
  flags: {
    pendingUnknown: boolean; seasonalLowConfidence: boolean; seasonalExcluded: boolean;
    tendenciaCreciente: boolean;
    revisar: boolean;
    sinReferenciaAnioAnterior: boolean;
  };
}
interface ApiMeta {
  count: number; asOf: string | null; month: string;
  /** Days of demand the Sugerido covers for this bodega (Wilmer 08-21: ZAC/PET = 15). */
  coberturaDias: number;
  lastSync: {
    id: string; status: string; started_at: string; finished_at: string | null;
    counts?: { data_horizon?: string | null; productos_sin_codigo?: string[] };
  } | null;
  /** Provenance of the live pendiente column — `error` set = every row is ¿? and this says why. */
  pendienteReserva?: { asOf: string | null; codigos: string[]; error: string | null };
  /** W18 — the bodega that supplies this one (San José → Zacapa → Petén), or null. */
  bodegaOrigen?: string | null;
  /** Factors behind the numbers. Absent → the previous constants. */
  reglas?: CalcRules;
}
interface Tiendas {
  porTienda: { tienda: string; f6: number; f3: number }[];
  total: { f6: number; f3: number };
  productos: number;
}
/** A code stored on more than one products row. `usada` is the row the sync keeps. */
interface SkuDuplicado {
  sku: string;
  filas: { id: number; nombre: string; usada: boolean }[];
}
interface ApiPayload {
  bodega: string; bodegas: string[]; rows: ApiRow[]; groups: ProveedorGrupo[];
  skusDuplicados?: SkuDuplicado[];
  /** Canales comerciales activos — rotulan y ordenan las columnas de Adicionales. */
  areasComerciales?: { slug: string; nombre: string }[];
  tiendas?: Tiendas; meta: ApiMeta;
}

/** Stable empty list so a tab switch does not rebuild the filtered view every render. */
const FILAS_VACIAS: ApiRow[] = [];

function engineRowOf(r: ApiRow, exist: number, trans: number): ProductRow {
  return {
    cod: r.cod, desc: r.desc, prov: r.prov,
    exist, doh: 0, trans, sug: 0,
    p6: r.p6, p3: r.p3, h: r.h, adic: r.adic, win: r.win,
  };
}

/**
 * `soloLectura` (2026-09-11) — la página lo decide en el servidor a partir de
 * CAN_EDIT_COMPRAS. Con él, las casillas que escriben (tránsito manual,
 * sugerido de bodega, cobertura) se pintan como texto y el botón de snapshot
 * no existe: el ceo mira la herramienta de Wilmer, no la opera. Los POST
 * están cerrados en el API de todos modos; esto evita ofrecer un botón que
 * sólo puede devolver 403.
 */
export function VivoClient({ soloLectura = false }: { soloLectura?: boolean } = {}) {
  const [payload, setPayload] = useState<ApiPayload | null>(null);
  const [bodega, setBodega] = useState<string>('General');
  // The tab strip comes from the payload. Remember the last list so a rejected
  // response (payload cleared) does not collapse every tab back to General.
  const [bodegasConocidas, setBodegasConocidas] = useState<string[]>(['General']);
  // Monotonic id of the load currently allowed to paint. A slower response
  // for a tab the user already left must not overwrite the one on screen
  // (Wilmer, 2026-11-30: San José showed General's exist. neta).
  const cargaVigente = useRef(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [prov, setProv] = useState('');
  const [onlySug, setOnlySug] = useState(false);
  const [onlyCrit, setOnlyCrit] = useState(false);
  const [onlyAlza, setOnlyAlza] = useState(false);
  const [onlyComprables, setOnlyComprables] = useState(false);
  // «no puedo ordenar o filtrar ABC» (Wilmer) — fichas A/B/C/D, multi-selección,
  // vacío = todas. Se combina con Y con el resto, como cualquier filtro.
  const [abcSel, setAbcSel] = useState<ClaseAbc[]>([]);
  /**
   * CANALES — ver la suma o el desglose, con un clic (Wilmer, 2026-09-25).
   *
   * Los seis canales ocupan seis columnas fijas entre «Pend. reserva» y
   * «Adicionales», y no se podían cerrar: para leer Sugerido y m³ había que
   * pasar por todas, y son justo las columnas que NO se miran cuando el
   * trabajo es decidir cuánto comprar. Es el mismo gesto que ya tienen las
   * bodegas arriba — una pestaña para el roll-up, una por cada parte.
   *
   * `false` (el arranque) = sólo «Adicionales», que es la suma y SIEMPRE está:
   * ningún modo esconde el número que entra al pedido, sólo su desglose.
   * Plegar es presentación pura — no toca `list`, ni el motor, ni el Sugerido.
   */
  const [canalesAbiertos, setCanalesAbiertos] = useState(false);
  const toggleAbc = useCallback((c: ClaseAbc) => {
    setAbcSel((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));
  }, []);
  // W16/W17 — null = el orden por defecto con el que la página siempre abrió.
  const [orden, setOrden] = useState<Orden | null>(null);
  // Filtro de rango (2026-09-03) — «que pueda hacer subconjuntos… solo los que estén en X número o menos».
  // Uno por columna, combinados con Y (mismo criterio que el resto de filtros).
  const [rangos, setRangos] = useState<Partial<Record<ClaveOrdenNumerica, FiltroRango>>>({});
  // Grupos de proveedores (2026-09-04) — panel de gestión, Wilmer-only.
  const [gruposAbierto, setGruposAbierto] = useState(false);
  const [porque, setPorque] = useState<{ columna: ColumnaPorque; fila: FilaPorque | null } | null>(null);
  const abrirPorque = useCallback((columna: ColumnaPorque, fila?: ApiRow | null) => {
    const areas = payload?.areasComerciales ?? [];
    setPorque((prev) => ({
      columna,
      fila: fila === undefined ? (prev?.fila ?? null) : (fila ? aFilaPorque(fila, areas) : null),
    }));
  }, [payload]);
  const [revisarAbierto, setRevisarAbierto] = useState(false);
  const [sinCodigoAbierto, setSinCodigoAbierto] = useState(false);
  const { profile } = useUserRole();
  const puedeGestionarGrupos = isAuthorized(profile?.role, CAN_MANAGE_SUPPLIER_GROUPS);
  const onRango = useCallback((k: ClaveOrdenNumerica, r: FiltroRango | null) => {
    setRangos((prev) => {
      const next = { ...prev };
      if (r) next[k] = r; else delete next[k];
      return next;
    });
  }, []);

  const load = useCallback(async (b: string, silent = false) => {
    // Claim the screen before awaiting. Whichever call incremented last is the
    // only one allowed to paint, clear the error, or drop the spinner. An
    // earlier call — typically General, which also reads pendiente live and
    // finishes after San José — returns into a no-op.
    const id = ++cargaVigente.current;
    const sigueVigente = () => id === cargaVigente.current;
    if (!silent) setLoading(true);
    try {
      const res = await fetch(`/api/compras/reabastecimiento?bodega=${encodeURIComponent(b)}`);
      if (!sigueVigente()) return;
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      const data = (await res.json()) as ApiPayload;
      if (!sigueVigente()) return;
      if (data.bodegas?.length) setBodegasConocidas(data.bodegas);
      // The URL asked for `b`. A body that names another bodega is not usable,
      // even when this call is still the latest one.
      if (data.bodega !== b) {
        setError(
          `La descarga llegó para «${data.bodega || 'sin bodega'}» y esta pestaña pidió `
          + `${etiquetaBodega(b)}. Esos números no se mostraron.`,
        );
        setPayload((prev) => (prev?.bodega === b ? prev : null));
        return;
      }
      setPayload(data);
      setError(null);
    } catch (e) {
      if (!sigueVigente()) return;
      setError(e instanceof Error ? e.message : 'Error cargando datos');
    } finally {
      if (sigueVigente() && !silent) setLoading(false);
    }
  }, []);

  useEffect(() => { load(bodega); }, [bodega, load]);

  /**
   * Optimistic local recompute with the imported engine, then persist +
   * refetch. qty === null CLEARS the manual capture (tránsito → valor
   * sincronizado); the client can't compute that revert locally (it doesn't
   * hold the synced tránsito), so clears skip the optimistic step and let
   * the silent refetch repaint. Only tránsito is editable now — pendiente de
   * tomar reserva stopped being a capture on 2026-09-11 (see the header).
   */
  const commitEdit = useCallback(async (
    row: ApiRow,
    kind: 'transito',
    qty: number | null,
  ) => {
    setSaveError(null);
    if (qty !== null && qty > MAX_MANUAL_QTY) {
      setSaveError(
        `No se guardó el cambio de ${kind} (${row.cod}): supera el máximo de captura manual `
        + `(${fmt(MAX_MANUAL_QTY)}). Si el valor real es mayor, reportalo con el botón de bugs.`,
      );
      return;
    }
    if (qty !== null) setPayload((prev) => {
      if (!prev) return prev;
      const factors = prev.meta.reglas?.engine ?? ENGINE_FACTORS;
      const coberturaDefault = prev.meta.reglas?.cobertura.default_dias ?? COBERTURA_DEFAULT_DIAS;
      const rows = prev.rows.map((r) => {
        if (r.productId !== row.productId) return r;
        const trans = qty;
        const er = engineRowOf(r, r.exist, trans);
        return {
          ...r, trans,
          transOverridden: true,
          doh: dohOf(er, undefined, factors),
          sug: sugerido(er, trans, factors, coberturaDefault),
        };
      });
      return { ...prev, rows };
    });
    try {
      const res = await fetch(`/api/compras/reabastecimiento/${kind}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId: row.productId, bodega, qty }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      load(bodega, true); // reconcile with server truth
    } catch (e) {
      setSaveError(`No se guardó el cambio de ${kind} (${row.cod}): ${e instanceof Error ? e.message : e}`);
      load(bodega, true); // restore server truth
    }
  }, [bodega, load]);

  /**
   * A4.17 — el pedido adicional que mandó el encargado del CD.
   *
   * Sin recálculo optimista: el aditivo entra al Sugerido por el motor del
   * SERVIDOR, y recalcularlo acá sería la segunda implementación de la fórmula
   * que este módulo existe para evitar. El refetch silencioso repinta con la
   * verdad del servidor, igual que el clear de tránsito.
   */
  const commitSugBodega = useCallback(async (row: ApiRow, qty: number | null) => {
    setSaveError(null);
    try {
      const res = await fetch('/api/compras/reabastecimiento/sugerido-bodega', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId: row.productId, bodega, qty }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      load(bodega, true);
    } catch (e) {
      setSaveError(
        `No se guardó el sugerido de bodega (${row.cod}): ${e instanceof Error ? e.message : e}`);
      load(bodega, true);
    }
  }, [bodega, load]);

  /**
   * Cantidad digitada para cubicar. No entra al Sugerido, así que el m³ se
   * puede mover en la pantalla antes de que el servidor confirme: la casilla
   * vacía vuelve a ser el Sugerido. El refetch deja la fila como quedó guardada.
   */
  const commitCantidad = useCallback(async (row: ApiRow, qty: number | null) => {
    setSaveError(null);
    if (qty !== null && qty > MAX_MANUAL_QTY) {
      setSaveError(
        `No se guardó la cantidad a pedir (${row.cod}): supera el máximo de captura manual `
        + `(${fmt(MAX_MANUAL_QTY)}).`,
      );
      return;
    }
    setPayload((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        rows: prev.rows.map((r) => (r.productId === row.productId ? { ...r, cantidadPedida: qty } : r)),
      };
    });
    try {
      const res = await fetch('/api/compras/reabastecimiento/cantidad-pedida', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId: row.productId, bodega, qty }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      load(bodega, true);
    } catch (e) {
      setSaveError(
        `No se guardó la cantidad a pedir (${row.cod}): ${e instanceof Error ? e.message : e}`);
      load(bodega, true);
    }
  }, [bodega, load]);

  const [coberturaGuardando, setCoberturaGuardando] = useState(false);
  const commitCobertura = useCallback(async (dias: number) => {
    setSaveError(null);
    setCoberturaGuardando(true);
    try {
      const res = await fetch('/api/compras/reabastecimiento/cobertura', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bodega, dias }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      await load(bodega, true);
    } catch (e) {
      setSaveError(`No se guardó el horizonte de ${bodega}: ${e instanceof Error ? e.message : e}`);
    } finally {
      setCoberturaGuardando(false);
    }
  }, [bodega, load]);

  // Rows may belong to the previous tab until its replacement arrives, or to a
  // response we should have dropped. Neither is allowed to feed the numbers.
  const filas = payload?.bodega === bodega ? payload.rows : FILAS_VACIAS;
  const pestañaAjena = !loading && payload !== null && payload.bodega !== bodega;

  // Grupos de proveedores (2026-09-04) — solo los que tienen al menos una fila
  // visible en ESTA bodega, para no ensuciar el filtro con grupos vacíos acá.
  const gruposEnBodega = useMemo(() => {
    const idsPresentes = new Set(
      filas.map((r) => r.provGroupId).filter((id): id is string => id !== null),
    );
    return (payload?.groups ?? []).filter((g) => idsPresentes.has(g.id));
  }, [filas, payload]);

  // Nombres crudos SIN grupo — mismo cálculo que antes, menos los que ahora
  // están agrupados (esos se ven como su grupo, no por su nombre suelto).
  const provList = useMemo(
    () => [...new Set(
      filas.filter((r) => r.provGroupId === null).map((r) => r.prov).filter(Boolean),
    )].sort(),
    [filas],
  );

  /**
   * Filtrar y DESPUÉS ordenar — su secuencia de trabajo, en `lib/compras/tabla`
   * para que sea testeable sin renderizar la página. El orden por defecto
   * (activos primero, urgencia por DOH) se conserva: dejó de ser el único y
   * pasó a ser con el que abre.
   */
  const reglas = payload?.meta.reglas;
  const dohBands = reglas?.doh ?? DOH_BANDS;
  const engineFactors = reglas?.engine ?? ENGINE_FACTORS;
  const trendThresholds = reglas?.trend ?? TREND_THRESHOLDS;
  const coberturaBounds = reglas?.cobertura ?? COBERTURA_DEFAULTS;
  const list = useMemo(() => vista(
    filas,
    {
      texto: q,
      proveedor: prov,
      soloConSugerido: onlySug,
      soloCriticos: onlyCrit,
      soloEnAlza: onlyAlza,
      soloComprables: onlyComprables,
      abc: abcSel,
      rangos,
    },
    orden,
    dohBands,
  ), [filas, q, prov, onlySug, onlyCrit, onlyAlza, onlyComprables, abcSel, rangos, orden, dohBands]);

  const onSort = useCallback((k: ClaveOrden) => {
    setOrden((actual) => siguienteOrden(actual, k));
  }, []);

  /**
   * Plegar/desplegar los canales. Plegar SUELTA el orden si estaba puesto en
   * una columna de canal: si no, la tabla se quedaría ordenada por una columna
   * que ya no se ve —sin flecha, sin encabezado, sin forma de deshacerlo— y
   * «Institucional 500 primero» se leería como un orden aleatorio. Vuelve al
   * orden por defecto, que es con el que la página abre.
   *
   * Desplegar no toca nada: las columnas reaparecen con su flecha donde estaba.
   */
  const onCanales = useCallback((abiertos: boolean) => {
    setCanalesAbiertos(abiertos);
    if (!abiertos) setOrden((actual) => (actual && esClaveCanal(actual.clave) ? null : actual));
  }, []);

  /**
   * El proveedor tal como se lee en el filtro — el mismo cálculo que
   * `ProveedorFiltro.etiquetaActual`, porque el archivo tiene que decir lo que
   * la pantalla dice. Un grupo se resuelve a su nombre; sin filtro va VACÍO a
   * propósito (ver `proveedorParaMostrar`), para que el nombre del archivo no
   * invente un proveedor llamado «Todos».
   */
  const proveedorLabel = useMemo(() => {
    if (!prov) return '';
    if (prov.startsWith('group:')) {
      const id = prov.slice('group:'.length);
      return gruposEnBodega.find((g) => g.id === id)?.displayName ?? 'Grupo eliminado';
    }
    return prov;
  }, [prov, gruposEnBodega]);

  // computeKpis/computeAlza/computeTopProveedores live in lib/compras/statusMetrics
  // so the "proof of status" snapshot route can compute the identical numbers
  // server-side — one function, two callers, never allowed to drift apart.
  const alza = useMemo(() => computeAlza(filas), [filas]);
  const kpis = useMemo(() => computeKpis(list, dohBands), [list, dohBands]);
  const topProv = useMemo(
    () => computeTopProveedores(filas, dohBands),
    [filas, dohBands],
  );

  const sync = payload?.meta.lastSync ?? null;
  // The badge follows the last run that finished. A later failed attempt is
  // not this object (the API skips it). Past three hours the same pill goes
  // amber and says the age, instead of turning red.
  const syncStale = sync ? syncIsStale(sync.finished_at) : false;
  const syncAge = sync ? syncAgeLabel(sync.finished_at) : null;
  const skusDuplicados = payload?.skusDuplicados ?? [];
  // The sync counts every row after the first for a code, not the number of codes.
  const filasDuplicadas = skusDuplicados.reduce((n, g) => n + g.filas.length - 1, 0);
  const sinCodigo = sync?.counts?.productos_sin_codigo ?? [];
  const noData = !loading && !error && !pestañaAjena && filas.length === 0;

  /**
   * La fila, extraída para que la vista plana y la agrupada rendericen
   * EXACTAMENTE lo mismo. Duplicar este bloque sería garantizar que las dos
   * vistas se separen: la próxima columna se agregaría en una sola y nadie
   * lo notaría hasta que un número no coincida entre modos.
   */
  /**
   * Los canales que rotulan las columnas de Adicionales. Vienen del servidor, no de
   * una lista acá: la migración 20260901000006 dejó dicho que un canal nuevo
   * no debe necesitar despliegue, y ya se agregaron dos a los tres días.
   */
  const areas = useMemo(() => payload?.areasComerciales ?? [], [payload]);

  /**
   * Los canales que se PINTAN ahora mismo — plegados, ninguno.
   *
   * Uno solo para la tabla y para el Excel, a propósito: el archivo tiene que
   * poder leerse al lado de la pantalla sin traducir nada (la regla que
   * arregló el export el 26-ago), y dos listas serían dos juegos de columnas
   * la primera vez que alguien tocara una. `columnasSugerido` ya sabe qué
   * hacer con una lista vacía: se queda con «Adicionales».
   */
  const areasVisibles = useMemo(
    () => (canalesAbiertos ? areas : []), [canalesAbiertos, areas]);

  // Bodegas cuyo inventario y DOH se ven en esta pestaña, en orden de columna.
  // La primera que abastece conserva las claves de orden `origenExist` /
  // `origenDoh`. Las demás usan `ref:<bodega>:exist|doh`.
  const referencias = useMemo(
    () => bodegasReferencia(bodega).map((nombre) => ({
      bodega: nombre,
      etiqueta: etiquetaBodega(nombre),
      abastece: bodegaOrigen(bodega) === nombre,
    })),
    [bodega],
  );
  const origenLabel = referencias.find((r) => r.abastece)?.etiqueta ?? null;

  const renderFila = useCallback((r: ApiRow) => {
  const band = sev(r.doh, dohBands);
  // El resaltado de fila lo dispara la alerta COMBINADA
  // (sube Y se despegó de su base), no las dos alzas solas:
  // medido el 2026-09-01, subir por sí solo marcaba una
  // porción de la tabla demasiado grande para leerse.
  const alzaRow = r.flags.revisar;
  return (
    <tr key={r.productId}
        className={alzaRow
          ? 'bg-amber-50/70 hover:bg-amber-100/70 shadow-[inset_4px_0_0_0_rgb(245,158,11)]'
          : 'hover:bg-teal-50/50'}>
      <td className="px-3 py-2 border-b border-gray-100 text-left">{r.cod}</td>
      <td className="px-3 py-2 border-b border-gray-100 text-center cursor-pointer"
          onClick={() => abrirPorque('abc', r)}>
        <span className={`inline-block w-6 text-center px-1.5 py-0.5 rounded-full font-semibold text-xs ${ABC_PILL[r.abc]}`}>
          {r.abc}
        </span>
      </td>
      <td className="px-3 py-2 border-b border-gray-100 text-left">
        <div className="truncate max-w-[240px] text-gray-800">{r.desc}</div>
        <div className="text-gray-400 text-xs">{r.prov}</div>
      </td>
      <td className="px-3 py-2 border-b border-gray-100 text-right cursor-pointer"
          title={`existencias ${fmt(r.existencias)} − reservado ${fmt(r.reserved)} − pendiente ${r.pending ?? '¿?'}`}
          onClick={() => abrirPorque('exist', r)}>
        {fmt(r.exist)}
      </td>
      <td className="px-3 py-2 border-b border-gray-100 text-right text-gray-500 cursor-pointer"
          onClick={() => abrirPorque('patio', r)}>{fmt(r.patio)}</td>
      <td className="px-3 py-2 border-b border-gray-100 text-right cursor-pointer"
          onClick={() => abrirPorque('doh', r)}>
        <span className={`inline-block min-w-[44px] text-center px-2 py-0.5 rounded-full font-semibold text-xs ${SEV_PILL[band]}`}>
          {r.doh.toFixed(1)}
        </span>
      </td>
      {/* W18 — la bodega que abastece, al lado de la propia: comprar o
          trasladar se decide comparando estas dos parejas de columnas. */}
      {referencias.map((ref) => (
        <OrigenCells
          key={ref.bodega}
          origen={r.referencias?.find((x) => x.bodega === ref.bodega)?.dato ?? null}
          label={ref.etiqueta}
          bands={dohBands}
          weekdays={engineFactors.weekdays}
        />
      ))}
      <td className="px-3 py-2 border-b border-gray-100 text-right">
        <button type="button" className="mr-1 align-middle text-gray-300 hover:text-teal-700"
          aria-label={`Por qué el tránsito de ${r.cod}`} onClick={() => abrirPorque('trans', r)}>
          <Info size={12} />
        </button>
        <QtyInput
          value={r.trans}
          edited={r.transOverridden}
          readOnly={soloLectura}
          label={`Tránsito ${r.cod}`}
          onCommit={(v) => commitEdit(r, 'transito', v)}
          onClear={r.transOverridden
            ? () => commitEdit(r, 'transito', null) : undefined}
          clearTip="Quitar captura manual — vuelve al tránsito sincronizado"
        />
        <ProximaEntrada detalle={r.transitoDetalle} manual={r.transOverridden} />
      </td>
      {/* Live from Odoo — read-only on purpose. A box here would invite
          typing a number that Odoo already knows better and changes by the
          minute. ¿? = Odoo did not answer this load; 0 = nothing open. */}
      <td className="px-3 py-2 border-b border-gray-100 text-right cursor-pointer"
          onClick={() => abrirPorque('pend', r)}
          title={r.flags.pendingUnknown
            ? 'Sin dato: Odoo no respondió en esta carga — no es cero'
            : `En vivo desde Odoo: entregas y traslados abiertos sin reservar (${r.cod})`}>
        {r.flags.pendingUnknown
          ? <span className="text-amber-600 font-semibold">¿?</span>
          : <span className={r.pending ? 'text-gray-800' : 'text-gray-400'}>{fmt(r.pending ?? 0)}</span>}
      </td>
      {/* QUIÉN pidió CUÁNTO — una columna por canal, y el total «Adicionales»
          al final, como toda suma (Jorge, 2026-09-11).
          Un total sin autor no se puede discutir: ante «Adicionales 800» ni el
          comprador puede preguntar por qué, ni el canal defender su número en
          la reunión. Lo que va a revisión se VE, en gris y aparte, porque un
          número que nadie ve no se discute y uno que se suma solo tampoco. */}
      {areasVisibles.map((a) => {
        const ap = r.adicPorArea?.[a.slug];
        return (
          <td key={a.slug}
              className="px-3 py-2 border-b border-gray-100 text-right whitespace-nowrap">
            {ap?.directo ? <span className="text-gray-700">{fmt(ap.directo)}</span>
                         : <span className="text-gray-200">·</span>}
            {ap?.aRevision ? (
              <span className="block text-[11px] text-gray-400 leading-tight"
                    title="Proyección del canal: no suma al Sugerido, se discute en la reunión.">
                {fmt(ap.aRevision)} rev.
              </span>
            ) : null}
          </td>
        );
      })}
      <td className="px-3 py-2 border-b border-gray-100 text-right text-gray-500 cursor-pointer"
          onClick={() => abrirPorque('adic', r)}>{fmt(r.adic)}</td>
      <td className="px-3 py-2 border-b border-gray-100 text-right text-gray-700 cursor-pointer"
          onClick={() => abrirPorque('p6', r)}>{fmt(r.p6)}</td>
      <td className="px-3 py-2 border-b border-gray-100 text-right text-gray-700 cursor-pointer"
          onClick={() => abrirPorque('p3', r)}>{fmt(r.p3)}</td>
      <td className="px-3 py-2 border-b border-gray-100 text-right cursor-pointer"
          onClick={() => abrirPorque('mes', r)}>
        <MesEnCurso mtd={r.mtd} dias={r.mtdDias} ritmo={r.mtdRitmo} p3={r.p3}
          high={trendThresholds.mtd_color_high} low={trendThresholds.mtd_color_low} />
      </td>
      <td className="px-3 py-2 border-b border-gray-100 text-center cursor-pointer"
          onClick={() => abrirPorque('tend', r)}>
        <TendenciaCell t={r.tendencia} alerta={r.alerta}
                       sinRef={r.flags.sinReferenciaAnioAnterior} />
      </td>
      {/* Q9 — see the header comment. Restore these three
          together with their <Th> or the columns misalign. */}
      {/* <td className="px-3 py-2 border-b border-gray-100 text-right text-indigo-700">
        {r.f6 === null ? <span className="text-gray-300" title="Sin calcular todavía">¿?</span> : fmt(r.f6)}
      </td>
      <td className="px-3 py-2 border-b border-gray-100 text-right text-indigo-700">
        {r.f3 === null ? <span className="text-gray-300" title="Sin calcular todavía">¿?</span> : fmt(r.f3)}
      </td>
      <td className="px-3 py-2 border-b border-gray-100 text-right">
        <GapCell ordered={r.p3} invoiced={r.f3} />
      </td> */}
      <td className="px-3 py-2 border-b border-gray-100 text-right">
        <button type="button" className="mr-1 align-middle text-gray-300 hover:text-teal-700"
          aria-label={`Por qué pide bodega ${r.cod}`} onClick={() => abrirPorque('pide', r)}>
          <Info size={12} />
        </button>
        <QtyInput
          value={r.sugBodega}
          edited={r.sugBodega !== null}
          readOnly={soloLectura}
          label={`Sugerido de bodega — ${r.cod}`}
          onCommit={(v) => commitSugBodega(r, v)}
          onClear={r.sugBodega !== null ? () => commitSugBodega(r, null) : undefined}
          clearTip="Quitar el pedido del centro de distribución"
        />
      </td>
      <td className={`px-3 py-2 border-b border-gray-100 text-right font-bold cursor-pointer ${r.sug > 0 ? 'text-teal-700' : 'text-gray-400'}`}
          onClick={() => abrirPorque('sug', r)}
          title={r.flags.seasonalExcluded
            ? `Sin término estacional — ${r.seasonalMotivo ?? ''} Forecast = promedio(6m, 3m) × 1.1.`
            : r.flags.seasonalLowConfidence ? 'Estacional sin datos — confianza baja' : undefined}>
        {fmt(r.sug)}
        {alzaRow ? (
          <TrendingUp size={13} strokeWidth={3}
                      className="inline-block ml-1 -mt-0.5 text-amber-600" />
        ) : null}
        {r.flags.seasonalLowConfidence ? <span className="text-amber-500">*</span> : null}
        {r.flags.seasonalExcluded ? <span className="text-indigo-500">†</span> : null}
      </td>
      <td className="px-3 py-2 border-b border-gray-100 text-right">
        <QtyInput
          value={r.cantidadPedida ?? null}
          edited={r.cantidadPedida != null}
          readOnly={soloLectura}
          label={`A pedir ${r.cod}`}
          onCommit={(v) => commitCantidad(r, v)}
          onClear={r.cantidadPedida != null ? () => commitCantidad(r, null) : undefined}
          clearTip="Quitar la cantidad digitada — el cubicaje vuelve al Sugerido"
        />
      </td>
      <td className="px-3 py-2 border-b border-gray-100 text-right">
        <M3Cell sug={cantidadACubicar(r.sug, r.cantidadPedida)} volM3={r.volM3} />
      </td>
    </tr>
  );
  }, [commitEdit, commitSugBodega, commitCantidad, areasVisibles, referencias, soloLectura, abrirPorque,
      dohBands, engineFactors.weekdays, trendThresholds]);

  return (
    <div className="p-6 max-w-[1240px] mx-auto">
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Reabastecimiento</h1>
        </div>
        <div className="flex-1" />
        <div className="inline-flex rounded-lg bg-gray-100 p-1">
          {ordenarBodegas(payload?.bodegas?.length ? payload.bodegas : bodegasConocidas).map((b) => (
            <button
              key={b}
              onClick={() => setBodega(b)}
              title={BODEGA_TIP[b]}
              className={`px-3 py-1.5 text-sm rounded-md transition ${
                bodega === b ? 'bg-teal-700 text-white font-semibold' : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              {BODEGA_LABEL[b] ?? b}
            </button>
          ))}
        </div>
        <button
          onClick={() => load(bodega)}
          className="inline-flex items-center gap-1.5 text-sm text-gray-600 border border-gray-200 rounded-lg px-3 py-1.5 hover:text-gray-900"
        >
          <RefreshCw size={14} /> Actualizar
        </button>
      </div>

      {/* Freshness */}
      <div className="mb-4 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {sync ? (
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 border ${
              sync.status === 'failed'
                ? 'bg-red-50 text-red-700 border-red-200'
                : syncStale || sync.status !== 'success'
                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
            }`}>
              <PackageCheck size={13} />
              {sync.counts?.data_horizon
                ? `Datos de Odoo al ${new Date(sync.counts.data_horizon.replace(' ', 'T') + 'Z').toLocaleString('es-GT')}`
                : `Última sincronización Odoo: ${sync.status}`}
              {payload?.meta.asOf ? ` · sincronizado ${new Date(payload.meta.asOf).toLocaleString('es-GT')}` : ''}
              {syncAge ? ` · ${syncAge}` : ''}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 text-amber-700 px-2.5 py-1 border border-amber-200">
              <CloudOff size={13} /> Aún no hay sincronización con Odoo
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-full bg-gray-100 text-gray-600 px-2.5 py-1 border border-gray-200">
            Comercial del mes: {payload?.meta.month ?? '—'}
          </span>
        </div>
        {(filasDuplicadas > 0 || sinCodigo.length > 0) && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {filasDuplicadas > 0 && (
              <button
                type="button"
                onClick={() => setRevisarAbierto(true)}
                className="inline-flex items-center rounded-full px-2.5 py-1 border bg-orange-50 text-orange-800 border-orange-300 hover:bg-orange-100"
              >
                Hay {filasDuplicadas} {filasDuplicadas === 1 ? 'SKU duplicado' : 'SKUs duplicados'} en esta descarga
              </button>
            )}
            {sinCodigo.length > 0 && (
              <button
                type="button"
                onClick={() => setSinCodigoAbierto(true)}
                className="inline-flex items-center rounded-full px-2.5 py-1 border bg-gray-100 text-gray-700 border-gray-300 hover:bg-gray-200"
              >
                Hay {sinCodigo.length} {sinCodigo.length === 1 ? 'producto sin código' : 'productos sin código'} en esta descarga
              </button>
            )}
          </div>
        )}
      </div>

      {(error || saveError) && (
        <div className="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {error ?? saveError}
        </div>
      )}
      {/* The live pendiente column failed for THIS load: say it once, up
          here, so 400 rows of ¿? are not a mystery. Exist. neta and the
          Sugerido then run WITHOUT the subtraction — visibly, not silently. */}
      {payload?.meta.pendienteReserva?.error && (
        <div className="mb-4 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          <strong>Pendiente de tomar reserva sin dato en esta carga</strong> — Odoo no respondió
          ({payload.meta.pendienteReserva.error}). La exist. neta y el Sugerido se calcularon sin
          restarlo. Recargá la página para volver a intentarlo.
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-5">
        <Kpi label="Productos" value={fmt(kpis.total)} sub={`bodega ${bodega}`} icon={<Boxes size={16} />}
             tip={`Productos visibles con los filtros actuales. ${BODEGA_TIP[bodega] ?? ''}`} />
        <Kpi label="Requieren compra" value={fmt(kpis.need)} sub="sugerido > 0" accent
             tip="Productos con Sugerido > 0 (tras filtros)." />
        <Kpi label="Unidades sugeridas" value={fmt(kpis.totSug)} sub="suma del Sugerido" accent
             tip="Suma del Sugerido de los productos que requieren compra (tras filtros)." />
        {/* W21 — the running total he books furgones against. The holes are
            said on the card itself, not in a tooltip: a total that reads as
            complete when 40 lines are unmeasured is the one reading that
            under-fills a truck. */}
        <Kpi label="m³ sugerido" value={fmtM3(kpis.m3Sug)}
             sub={kpis.sinCubicaje > 0
               ? `⚠ ${fmt(kpis.sinCubicaje)} sin cubicaje — total incompleto`
               : 'A pedir, o el Sugerido si la casilla está vacía'}
             accent warn={kpis.sinCubicaje > 0}
             tip={'Suma de la cantidad a cubicar × m³ por unidad (A pedir, o el Sugerido si la casilla está vacía). '
               + 'Los productos sin volumen medido en Odoo NO suman: se cuentan aparte como «sin cubicaje». '
               + 'La unidad del volumen de Odoo no está verificada contra la UoM de stock y las bolsas '
               + 'están mal medidas (O7) — no reserves furgones con esta cifra sin revisar esas filas.'} />
        <Kpi label="Quiebre inminente" value={fmt(kpis.crit)} sub="DOH < 3 días" danger
             tip="Productos con DOH < 3 días (banda crítica del semáforo, tras filtros)." />
      </div>

      <div className="space-y-4">
        <div className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden">
          <div className="flex flex-wrap gap-2 items-center p-3 border-b border-gray-100">
            <div className="relative flex-1 min-w-[160px]">
              <Search size={15} className="absolute left-2.5 top-2.5 text-gray-400" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar código o descripción…"
                className="w-full pl-8 pr-2 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <ProveedorFiltro
              value={prov}
              onChange={setProv}
              grupos={gruposEnBodega}
              nombresSueltos={provList}
              onGestionar={puedeGestionarGrupos ? () => setGruposAbierto(true) : undefined}
            />
            <label className="text-xs text-gray-600 inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={onlySug} onChange={(e) => setOnlySug(e.target.checked)} /> Solo con sugerido
            </label>
            <label className="text-xs text-gray-600 inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={onlyCrit} onChange={(e) => setOnlyCrit(e.target.checked)} /> Solo quiebre
            </label>
            <label className={`text-xs inline-flex items-center gap-1.5 cursor-pointer rounded-full px-2.5 py-1 border font-semibold ${
              onlyAlza
                ? 'bg-amber-500 text-white border-amber-500'
                : 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'}`}>
              <input type="checkbox" className="accent-amber-600"
                     checked={onlyAlza} onChange={(e) => setOnlyAlza(e.target.checked)} />
              <TrendingUp size={13} strokeWidth={3} />
              Solo en alza ({alza.creciente})
            </label>
            <label className="text-xs text-gray-600 inline-flex items-center gap-1.5 cursor-pointer"
                   title="Deja fuera los productos marcados en Odoo como no comprables (purchase_ok).">
              <input type="checkbox" checked={onlyComprables}
                     onChange={(e) => setOnlyComprables(e.target.checked)} /> Solo comprables
            </label>
            {/* Fichas ABC: clic enciende/apaga una clase; ninguna encendida =
                todas. Apagar las cuatro no vacía la tabla a propósito. */}
            <div className="inline-flex items-center gap-1" role="group" aria-label="Filtrar por clase ABC"
                 title={`${COL_TIP.abc} Clic para mostrar sólo esas clases; ninguna encendida = todas.`}>
              <span className="text-xs text-gray-600 mr-0.5">ABC</span>
              {CLASES_ABC.map((c) => {
                const on = abcSel.includes(c);
                return (
                  <button key={c} type="button" aria-pressed={on} onClick={() => toggleAbc(c)}
                          className={`w-7 h-7 rounded-full text-xs font-bold border transition ${
                            on ? `${ABC_PILL[c]} border-current` : 'bg-white text-gray-400 border-gray-200 hover:text-gray-700'}`}>
                    {c}
                  </button>
                );
              })}
            </div>
            {/* CANALES — la suma o el desglose, un clic (Wilmer, 2026-09-25).
                Mismo gesto que las pestañas de bodega de arriba. Sólo aparece
                si hay canales que plegar: con cero, el botón no decidiría nada. */}
            {areas.length > 0 ? (
              <div className="inline-flex items-center gap-1" role="group"
                   aria-label="Columnas de canales comerciales"
                   title={'CANALES: «Suma» deja sólo la columna Adicionales; «Por canal» abre una '
                     + `columna por cada uno (${areas.length}), y cada una se ordena con un clic. `
                     + 'Adicionales —el número que entra al pedido— se ve siempre en los dos modos '
                     + 'y también se ordena: esto cambia el DESGLOSE, nunca el Sugerido ni el m³. '
                     + 'El Excel sale con las mismas columnas que estés viendo. '
                     + 'Si pliegas mientras ordenabas por un canal, la tabla vuelve al orden normal.'}>
                <span className="text-xs text-gray-600 mr-0.5">Canales</span>
                <div className="inline-flex rounded-lg bg-gray-100 p-0.5">
                  <button type="button" aria-pressed={!canalesAbiertos}
                          onClick={() => onCanales(false)}
                          className={`px-2.5 py-1 text-xs rounded-md transition ${
                            !canalesAbiertos
                              ? 'bg-teal-700 text-white font-semibold'
                              : 'text-gray-600 hover:text-gray-900'}`}>
                    Suma
                  </button>
                  <button type="button" aria-pressed={canalesAbiertos}
                          onClick={() => onCanales(true)}
                          className={`px-2.5 py-1 text-xs rounded-md transition ${
                            canalesAbiertos
                              ? 'bg-teal-700 text-white font-semibold'
                              : 'text-gray-600 hover:text-gray-900'}`}>
                    Por canal ({areas.length})
                  </button>
                </div>
              </div>
            ) : null}
            <div className="ml-auto flex items-center gap-2">
              <CopiarTabla filas={list} bodega={bodega} />
              {/*
                * WYSIWYG por construcción: recibe `list` — el MISMO arreglo que
                * la tabla de abajo pinta, ya filtrado y ordenado por `vista()`.
                * No se le pasa un id para que vuelva a buscar los datos: ese
                * viaje de ida y vuelta era el que devolvía otra bodega y
                * códigos de otro proveedor (D1–D3 del 26-ago).
                */}
              <ExportarExcel
                filas={list}
                areas={areasVisibles}
                contexto={{
                  bodega,
                  bodegaLabel: BODEGA_LABEL[bodega] ?? bodega,
                  bodegaDetalle: BODEGA_TIP[bodega],
                  bodegaOrigenLabel: origenLabel,
                  etiquetasReferencia: referencias.map((r) => r.etiqueta),
                  proveedorLabel,
                  filtros: {
                    texto: q, proveedor: prov, soloConSugerido: onlySug, soloCriticos: onlyCrit,
                    soloEnAlza: onlyAlza, soloComprables: onlyComprables, abc: abcSel, rangos,
                  },
                  orden,
                  coberturaDias: payload?.meta.coberturaDias ?? coberturaBounds.default_dias,
                  datosAl: sync?.counts?.data_horizon ?? payload?.meta.asOf ?? null,
                  totalSinFiltros: filas.length,
                  // Es el mismo número en toda la tabla (días transcurridos del
                  // mes), así que va al encabezado y no a una columna.
                  mtdDias: list.find((r) => r.mtdDias !== null)?.mtdDias ?? null,
                }}
                filasEnPantalla={MAX_FILAS_RENDER}
              />
              {soloLectura ? null : (
              <SnapshotButton
                bodega={bodega}
                filtros={{
                  texto: q, proveedor: prov, soloConSugerido: onlySug, soloCriticos: onlyCrit,
                  soloEnAlza: onlyAlza, soloComprables: onlyComprables, abc: abcSel, rangos,
                }}
                orden={orden}
                visibleCount={list.length}
              />
              )}
            </div>
          </div>

          {alza.noEvaluable > 0 && alza.total > 0 ? (
            <div className="mx-3 mb-3 flex items-start gap-2 rounded-lg border border-gray-300 bg-gray-50 px-3 py-2 text-xs text-gray-700">
              <AlertTriangle size={14} className="mt-0.5 shrink-0 text-gray-500" />
              <span>
                <b>{alza.noEvaluable}</b> de {alza.total} productos todavía <b>no se pueden evaluar</b> por
                tendencia — les falta la serie mensual, que se llena en la próxima sincronización.
                Eso <b>no</b> quiere decir que no estén subiendo.
              </span>
            </div>
          ) : null}

          {payload?.meta ? (
            <CoberturaInput
              bodega={bodega}
              dias={payload.meta.coberturaDias}
              guardando={coberturaGuardando}
              readOnly={soloLectura}
              min={coberturaBounds.min_dias}
              max={coberturaBounds.max_dias}
              onCommit={(d) => void commitCobertura(d)}
            />
          ) : null}

          {loading ? (
            <div className="p-10 text-center text-sm text-gray-500">Cargando datos en vivo…</div>
          ) : pestañaAjena ? (
            <div className="p-10 text-center text-sm text-gray-500">
              Los números cargados son de <b>{etiquetaBodega(payload?.bodega ?? '')}</b> y esta pestaña es{' '}
              <b>{etiquetaBodega(bodega)}</b>. No se muestran.
            </div>
          ) : noData ? (
            <div className="p-10 text-center text-sm text-gray-500">
              <CloudOff size={22} className="mx-auto mb-2 text-gray-400" />
              Sin datos para <b>{bodega}</b> — la sincronización con Odoo aún no ha corrido.
            </div>
          ) : (
            <>
            {bodega === 'Zacapa' && filas.length > 0
              && filas.every((r) => !r.referencias?.some((ref) => ref.bodega === BODEGA_ZONA_11 && ref.dato)) ? (
              <div className="mx-3 mb-3 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                Zona 11 entra con la próxima sincronización con Odoo. Hasta entonces estas columnas quedan en —.
              </div>
            ) : null}
            <div className="overflow-auto max-h-[60vh]">
              <table className="w-full text-[13px]">
                <thead className="sticky top-0 bg-white z-10">
                  <tr className="text-[11px] uppercase tracking-wide text-gray-500">
                    <Th left tip={COL_TIP.cod} sortKey="cod" orden={orden} onSort={onSort}>Código</Th>
                    <Th tip={`${COL_TIP.abc} Clic para ordenar A→D; otro clic, D→A.`}
                        sortKey="abc" orden={orden} onSort={onSort}
                        onInfo={() => abrirPorque('abc')}>ABC</Th>
                    <Th left tip={COL_TIP.desc} sortKey="prov" orden={orden} onSort={onSort}>Descripción / Proveedor</Th>
                    <Th tip={COL_TIP.exist} sortKey="exist" orden={orden} onSort={onSort}
                        filtroKey="exist" rango={rangos.exist} onRango={onRango}
                        onInfo={() => abrirPorque('exist')}>Exist. neta</Th>
                    <Th tip={COL_TIP.patio(bodega)} sortKey="patio" orden={orden} onSort={onSort}
                        filtroKey="patio" rango={rangos.patio} onRango={onRango}
                        onInfo={() => abrirPorque('patio')}>Patio</Th>
                    <Th tip={COL_TIP.doh} sortKey="doh" orden={orden} onSort={onSort}
                        filtroKey="doh" rango={rangos.doh} onRango={onRango}
                        onInfo={() => abrirPorque('doh')}>DOH</Th>
                    {referencias.map((ref) => {
                      const sortExist = ref.abastece ? 'origenExist' as const : claveRef(ref.bodega, 'exist');
                      const sortDoh = ref.abastece ? 'origenDoh' as const : claveRef(ref.bodega, 'doh');
                      const tipExist = ref.abastece
                        ? COL_TIP.origenExist(ref.etiqueta, etiquetaBodega(bodega))
                        : COL_TIP.referenciaExist(ref.etiqueta, etiquetaBodega(bodega));
                      const tipDoh = ref.abastece
                        ? COL_TIP.origenDoh(ref.etiqueta, etiquetaBodega(bodega))
                        : COL_TIP.referenciaDoh(ref.etiqueta);
                      return (
                        <Fragment key={ref.bodega}>
                          <Th tip={tipExist}
                              sortKey={sortExist} orden={orden} onSort={onSort}
                              filtroKey={sortExist} rango={rangos[sortExist]} onRango={onRango}
                              accent>Exist. {ref.etiqueta}</Th>
                          <Th tip={tipDoh}
                              sortKey={sortDoh} orden={orden} onSort={onSort}
                              filtroKey={sortDoh} rango={rangos[sortDoh]} onRango={onRango}
                              accent>DOH {ref.etiqueta}</Th>
                        </Fragment>
                      );
                    })}
                    <Th tip={COL_TIP.trans} sortKey="trans" orden={orden} onSort={onSort}
                        filtroKey="trans" rango={rangos.trans} onRango={onRango}
                        onInfo={() => abrirPorque('trans')}><span className="inline-flex items-center gap-1">Tránsito <Pencil size={11} /></span></Th>
                    <Th tip={COL_TIP.pend} sortKey="pending" orden={orden} onSort={onSort}
                        filtroKey="pending" rango={rangos.pending} onRango={onRango}
                        onInfo={() => abrirPorque('pend')}><span className="inline-flex items-center gap-1">Pend. reserva <Radio size={11} /></span></Th>
                    {/* Ordenables desde 2026-09-25 (Wilmer). `ClaveOrden` sigue
                        siendo una unión, pero ahora admite `canal:<slug>` —
                        los canales son datos que cambian sin despliegue, así
                        que la clave se construye con `claveCanal`. Ordena por
                        lo que ENTRA al pedido; lo que va a revisión se ve
                        debajo en gris y no ordena. Sin `filtroKey`: el filtro
                        ≤/≥ por canal no se pidió, y `rangos` está tipado por
                        columna fija. El bloque conserva su orden: tipos de
                        cliente, luego sedes (ver `ordenarAreas`), luego la suma. */}
                    {areasVisibles.map((a) => (
                      <Th key={a.slug} tip={COL_TIP.canal}
                          sortKey={claveCanal(a.slug)} orden={orden} onSort={onSort}>
                        {a.nombre}
                      </Th>
                    ))}
                    <Th tip={COL_TIP.adic} sortKey="adic" orden={orden} onSort={onSort}
                        filtroKey="adic" rango={rangos.adic} onRango={onRango}
                        onInfo={() => abrirPorque('adic')}>Adicionales</Th>
                    <Th tip={COL_TIP.ord} sortKey="p6" orden={orden} onSort={onSort}
                        filtroKey="p6" rango={rangos.p6} onRango={onRango}
                        onInfo={() => abrirPorque('p6')}>Ord. 6m</Th>
                    <Th tip={COL_TIP.ord} sortKey="p3" orden={orden} onSort={onSort}
                        filtroKey="p3" rango={rangos.p3} onRango={onRango}
                        onInfo={() => abrirPorque('p3')}>Ord. 3m</Th>
                    <Th tip={COL_TIP.mes} filtroKey="mtd" rango={rangos.mtd} onRango={onRango}
                        onInfo={() => abrirPorque('mes')}>Mes en curso</Th>
                    <Th tip={COL_TIP.tend} onInfo={() => abrirPorque('tend')}>Tendencia</Th>
                    {/* Q9 (Jorge, 2026-08-26) — facturación is off Wilmer's screen.
                        His reason, given twice: "yo trabajo con lo ordenado, no con
                        esto" — invoiced sales are censored by our own stockouts, so
                        reading them as demand bakes the shortage into the next order.
                        Δ goes with them: it is Facturado 3m − Ordenado 3m, meaningless
                        once its sources are gone. Presentation only — f3/f6 still
                        arrive from the API and never reached the engine. */}
                    {/* <Th tip={COL_TIP.fact}>Fact. 6m</Th>
                    <Th tip={COL_TIP.fact}>Fact. 3m</Th>
                    <Th tip={COL_TIP.gap}>Δ</Th> */}
                    <Th tip={COL_TIP.sugBodega} onInfo={() => abrirPorque('pide')}>Pide bodega</Th>
                    <Th tip={COL_TIP.sug} sortKey="sug" orden={orden} onSort={onSort}
                        filtroKey="sug" rango={rangos.sug} onRango={onRango}
                        onInfo={() => abrirPorque('sug')}>Sugerido</Th>
                    <Th tip={COL_TIP.aPedir}><span className="inline-flex items-center gap-1">A pedir <Pencil size={11} /></span></Th>
                    <Th tip={COL_TIP.m3}>m³</Th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {list.slice(0, MAX_FILAS_RENDER).map((r) => renderFila(r))}
                </tbody>
              </table>
            </div>
            </>
          )}
          <div className="text-xs text-gray-500 px-3 py-2.5 border-t border-gray-100">
            Mostrando <b>{Math.min(MAX_FILAS_RENDER, list.length)}</b> de <b>{list.length}</b> productos
            {list.length > MAX_FILAS_RENDER ? ` (primeros ${MAX_FILAS_RENDER} — refiná con filtros)` : ''} · bodega <b>{bodega}</b>
            {' '}· <span className="inline-flex items-center gap-1 font-semibold text-amber-700"><TrendingUp size={12} strokeWidth={3} />ALZA</span>
            {' '}= dos alzas seguidas (3 meses completos subiendo) — aviso, no cambia el Sugerido
            {' '}· <span className="text-amber-600">*</span> = estacional con confianza baja
            {list.some((r) => r.flags.seasonalExcluded)
              ? <> · <span className="text-indigo-500">†</span> = sin término estacional por decisión explícita (ver el tooltip del Sugerido)</>
              : null}
          </div>
          {/* Q24 (Jorge, 2026-08-27) — COMMENTED OUT, not deleted, on purpose.
              Wilmer has never said anything about this panel, for or against;
              nobody knows whether he reads it. So it goes dark and we watch:
              if he does not notice its absence within a few days, it and
              `TiendasPanel` below come out for good. If he asks where it
              went, uncomment this line and nothing was lost.
              The API still returns `payload.tiendas` — no endpoint changed. */}
          {/* {payload?.tiendas ? <TiendasPanel tiendas={payload.tiendas} /> : null} */}
        </div>

        <div className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden max-w-md">
          <h2
            title="Suma de unidades sugeridas por proveedor (top 8, sin filtros). Barra roja = el proveedor tiene productos en quiebre (DOH < 3) que requieren compra."
            className="text-xs uppercase tracking-wide text-gray-500 font-semibold px-4 py-3 border-b border-gray-100 cursor-help"
          >
            Top afectaciones por proveedor
          </h2>
          <ul>
            {topProv.arr.map((a) => (
              <li key={a.p} className="px-4 py-2.5 border-b border-gray-100 last:border-0">
                <div className="flex justify-between gap-2 text-[13px]">
                  <span className="truncate text-gray-800">{a.p}</span>
                  <b className="tabular-nums">{fmt(a.sug)}</b>
                </div>
                <div
                  className="h-1.5 rounded mt-1.5"
                  style={{
                    width: `${((a.sug / topProv.max) * 100).toFixed(0)}%`,
                    background: a.crit > 0 ? '#c0392b' : '#0e7c86',
                  }}
                />
                <div className="text-xs text-gray-400 mt-0.5">{a.crit} en quiebre</div>
              </li>
            ))}
            {topProv.arr.length === 0 && (
              <li className="px-4 py-3 text-xs text-gray-400">Sin datos aún.</li>
            )}
          </ul>
        </div>
      </div>
      {gruposAbierto && (
        <ProveedorGruposPanel onClose={() => { setGruposAbierto(false); load(bodega, true); }} />
      )}
      {revisarAbierto && (
        <RevisarSkusDuplicados
          grupos={skusDuplicados}
          onClose={() => setRevisarAbierto(false)}
        />
      )}
      {sinCodigoAbierto && (
        <ProductosSinCodigo
          nombres={sinCodigo}
          onClose={() => setSinCodigoAbierto(false)}
        />
      )}
      {porque && (
        <PorqueDrawer
          columna={porque.columna}
          bodega={bodega}
          etiqueta={BODEGA_LABEL[bodega] ?? bodega}
          fila={porque.fila}
          coberturaDias={payload?.meta.coberturaDias}
          abcFilas={filas.map((r) => ({ cod: r.cod, p3: r.p3 }))}
          factores={{
            weekdays: engineFactors.weekdays,
            t_divisor: engineFactors.t_divisor,
            general_growth: engineFactors.general_growth,
            win_general: engineFactors.win_general,
            default_dias: coberturaBounds.default_dias,
            min_qty_for_class: (reglas?.abc ?? ABC_CUTOFFS).min_qty_for_class,
            a_share: (reglas?.abc ?? ABC_CUTOFFS).a_share,
            b_share: (reglas?.abc ?? ABC_CUTOFFS).b_share,
            mtd_color_high: trendThresholds.mtd_color_high,
            mtd_color_low: trendThresholds.mtd_color_low,
          }}
          onClose={() => setPorque(null)}
        />
      )}
    </div>
  );
}

function aFilaPorque(r: ApiRow, areas: { slug: string; nombre: string }[] = []): FilaPorque {
  return {
    cod: r.cod,
    exist: r.exist,
    existencias: r.existencias,
    reserved: r.reserved,
    patio: r.patio,
    pending: r.pending,
    trans: r.trans,
    transOverridden: r.transOverridden,
    transitoDetalle: r.transitoDetalle,
    doh: r.doh,
    sug: r.sug,
    abc: r.abc,
    p6: r.p6,
    p3: r.p3,
    h: r.h,
    win: r.win,
    adic: r.adic,
    adicComercial: r.adicComercial,
    sugBodega: r.sugBodega,
    proyeccion: r.proyeccion,
    mtd: r.mtd,
    mtdDias: r.mtdDias,
    mtdRitmo: r.mtdRitmo,
    tendencia: r.tendencia,
    divergencia: r.divergencia,
    alerta: r.alerta,
    canales: areas
      .map((a) => ({ nombre: a.nombre, directo: r.adicPorArea?.[a.slug]?.directo ?? 0 }))
      .filter((c) => c.directo > 0),
  };
}

/**
 * Review of SKUs stored more than once. The sync keeps the oldest row of each
 * code (lowest id) and ignores the rest. Nothing here deletes a row — the
 * action is to look.
 */
function RevisarSkusDuplicados({
  grupos, onClose,
}: {
  grupos: SkuDuplicado[];
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-4">
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- overlay: cerrar al hacer click fuera, mismo patrón de ProveedorGruposPanel */}
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="revisar-skus-titulo"
        className="relative z-10 w-full max-w-lg max-h-[80vh] bg-white rounded-xl shadow-xl border border-gray-200 flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
          <h2 id="revisar-skus-titulo" className="text-sm font-semibold text-gray-900">Revisar</h2>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-700" aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>
        <p className="px-4 pt-3 text-xs text-gray-600">
          La sincronización se queda con la primera fila de cada código y no usa las demás.
        </p>
        <div className="overflow-auto px-4 py-3 space-y-4">
          {grupos.map((g) => (
            <section key={g.sku}>
              <h3 className="text-xs font-semibold text-gray-900 font-mono">{g.sku}</h3>
              <ul className="mt-1 divide-y divide-gray-100 border border-gray-100 rounded-lg">
                {g.filas.map((f) => (
                  <li key={f.id} className="flex items-baseline gap-2 px-2.5 py-1.5 text-xs">
                    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      f.usada ? 'bg-emerald-50 text-emerald-800' : 'bg-gray-100 text-gray-500'
                    }`}>
                      {f.usada ? 'Se usa' : 'No se usa'}
                    </span>
                    <span className="text-gray-900">{f.nombre}</span>
                    <span className="ml-auto font-mono text-[10px] text-gray-400">#{f.id}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Products Odoo has with no code. The sync does not import them, so they
 * never become rows on this page. Read-only: there is nothing to do here.
 */
function ProductosSinCodigo({
  nombres, onClose,
}: {
  nombres: string[];
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-4">
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- overlay: cerrar al hacer click fuera, mismo patrón de ProveedorGruposPanel */}
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="sin-codigo-titulo"
        className="relative z-10 w-full max-w-lg max-h-[80vh] bg-white rounded-xl shadow-xl border border-gray-200 flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
          <h2 id="sin-codigo-titulo" className="text-sm font-semibold text-gray-900">Productos sin código</h2>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-700" aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>
        <p className="px-4 pt-3 text-xs text-gray-600">
          No aparecen en la tabla de compra. No tienen código en Odoo, y la mayoría no son producto de recompra.
        </p>
        <ul className="overflow-auto px-4 py-3 divide-y divide-gray-100">
          {nombres.map((nombre, i) => (
            <li key={`${nombre}-${i}`} className="py-1.5 text-xs text-gray-900">{nombre}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/**
 * G4 — the delta between the two lenses, stated plainly.
 *
 * A big delta is NOT an error and must never read like one: Wilmer's ordered
 * basis and Raquel's invoiced basis cover different perimeters. Measured
 * 2026-08-20 for July: on the distribution centres the two agree within 4.1%;
 * company-wide they differ by 113%, and that difference is retail store
 * billing, which appears in its own panel below the table.
 */
/**
 * "Compara la venta del mes vs el promedio" — Wilmer, 2026-08-20.
 *
 * The month-to-date figure with the days elapsed, plus the 30-day pace it
 * implies. The day count is never omitted: a partial month read as a full one
 * is exactly the misreading this column exists to prevent.
 */
/**
 * The rising-trend badge (Wilmer, 2026-08-20).
 *
 * Deliberately loud: he asked for a colour change or a warning sign, and the
 * marker it replaces — a 1-character amber asterisk — is exactly the kind of
 * thing that gets scrolled past. It is a NOTIFICATION: nothing here changes
 * the Sugerido.
 *
 * The tooltip carries the three months and their quantities, so the alert
 * argues for itself and he can see at a glance whether the rise is 5,084 →
 * 6,459 or 1 → 3. Magnitude is shown rather than filtered, because no minimum
 * was agreed and inventing one would hide real rises on slow movers.
 *
 * `no-evaluable` renders ¿? with the reason, never a blank or a dash: "we
 * cannot tell" and "it is not rising" are different answers.
 */
function TendenciaCell(
  { t, alerta, sinRef }: { t: Tendencia; alerta: Alerta; sinRef: boolean },
) {
  // «Revisar» gana sobre todo lo demás: es la conjunción de venir subiendo y
  // haberse despegado del propio promedio de 6 meses, que es el conjunto chico
  // y accionable. Ver el bloque DIVERGENCIA en lib/compras/tendencia.ts.
  if (alerta.estado === 'revisar') {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2 py-0.5
                   text-[11px] font-bold uppercase tracking-wide text-white shadow-sm cursor-help"
        title={`${alerta.motivo} Es un aviso para que lo revises en Odoo; `
          + 'el Sugerido no fue modificado.'
          + (sinRef ? ` ${SIN_REFERENCIA_ANIO_ANTERIOR}.` : '')}
      >
        <TrendingUp size={12} strokeWidth={3} />
        Revisar
      </span>
    );
  }
  if (t.estado === 'no-evaluable') {
    return (
      <span className="text-gray-300 cursor-help"
            title={`Tendencia no evaluable — ${t.motivo ?? 'sin dato'}. No significa que no esté subiendo.`}>
        ¿?
      </span>
    );
  }
  if (t.estado === 'sin-tendencia') {
    return <span className="text-gray-300" title="Sin dos alzas seguidas en los últimos 3 meses completos">—</span>;
  }
  const detalle = t.meses.map((m) => `${m.month}: ${fmt(m.qty)}`).join('  →  ');
  const pct = t.alzaPct === null ? '' : `  (+${t.alzaPct.toFixed(0)}%)`;
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white shadow-sm cursor-help"
      title={`Dos alzas seguidas — ${detalle}${pct}. `
        + 'Aviso para que lo revises en Odoo; el Sugerido no fue modificado.'}
    >
      <TrendingUp size={12} strokeWidth={3} />
      Alza
    </span>
  );
}

function MesEnCurso({ mtd, dias, ritmo, p3, high = TREND_THRESHOLDS.mtd_color_high, low = TREND_THRESHOLDS.mtd_color_low }: {
  mtd: number | null; dias: number | null; ritmo: number | null; p3: number;
  high?: number; low?: number;
}) {
  if (mtd === null || dias === null) return <span className="text-gray-300">—</span>;
  const tone = !p3 || ritmo === null ? 'text-gray-500'
    : ritmo > p3 * high ? 'text-teal-700 font-semibold'
      : ritmo < p3 * low ? 'text-amber-700' : 'text-gray-600';
  return (
    <span className={tone}
          title={`${fmt(mtd)} ordenado en ${dias} día${dias === 1 ? '' : 's'} del mes`
            + (ritmo !== null ? ` · ritmo ${fmt(ritmo)}/30 días vs promedio 3m ${fmt(p3)}` : '')}>
      {fmt(mtd)}
      <span className="text-gray-400 text-[11px]"> /{dias}d</span>
    </span>
  );
}

/** DORMANT since 2026-08-26 (Q9) — kept so restoring the Δ column is one edit. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- dormant, see above
function GapCell({ ordered, invoiced }: { ordered: number; invoiced: number | null }) {
  if (invoiced === null) return <span className="text-gray-300">—</span>;
  if (!ordered) {
    return invoiced
      ? <span className="text-indigo-600 text-xs" title="Facturado sin nada ordenado en la ventana">solo fact.</span>
      : <span className="text-gray-300">—</span>;
  }
  const pct = ((invoiced - ordered) / ordered) * 100;
  const tone = Math.abs(pct) < 10 ? 'text-gray-400'
    : Math.abs(pct) < 30 ? 'text-amber-600' : 'text-indigo-600';
  return (
    <span className={`text-xs ${tone}`} title={`Facturado 3m ${invoiced} vs ordenado 3m ${ordered}`}>
      {pct > 0 ? '+' : ''}{pct.toFixed(0)}%
    </span>
  );
}

/**
 * G4 — the retail perimeter, shown apart on purpose.
 *
 * Wilmer 2026-08-06 said tienda demand is a traslado that "al final es un
 * número para San José", but tiendas also place their own sale orders, so
 * folding these invoices into a bodega would double-count. Decision
 * 2026-08-20: show the split and let Wilmer and Raquel settle it with the
 * numbers in front of them.
 *
 * DORMANT since 2026-08-27 (Q24) — the call site above is commented out while
 * we find out whether Wilmer reads this at all. He has never mentioned it,
 * either way. Kept intact so restoring it is one line; delete both if the
 * silence holds.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- dormant, see above
function TiendasPanel({ tiendas }: { tiendas: Tiendas }) {
  if (!tiendas.porTienda.length) return null;
  return (
    <div className="mt-4 rounded-lg border border-indigo-200 bg-indigo-50/40 p-4">
      <h3 className="text-sm font-semibold text-indigo-900">
        Facturado en tiendas — perímetro aparte, fuera del abasto
      </h3>
      <p className="mt-1 text-[11px] text-indigo-900/70 max-w-3xl">
        Estas ventas están en el reporte de Raquel y <b>no</b> en la base de Wilmer: las tiendas
        facturan al público sin orden de venta. No se suman a ninguna bodega ni al Sugerido —
        se muestran para que la diferencia entre los dos reportes tenga nombre en vez de discutirse.
        {' '}<b>{tiendas.productos}</b> productos.
      </p>
      <table className="mt-3 text-xs tabular-nums">
        <thead>
          <tr className="text-[10px] uppercase tracking-wide text-indigo-900/60">
            <th className="text-left font-semibold px-3 py-1.5">Tienda</th>
            <th className="text-right font-semibold px-3 py-1.5">Fact. 6m</th>
            <th className="text-right font-semibold px-3 py-1.5">Fact. 3m</th>
          </tr>
        </thead>
        <tbody>
          {tiendas.porTienda.map((t) => (
            <tr key={t.tienda} className="border-t border-indigo-100">
              <td className="px-3 py-1.5 text-left text-indigo-900">{t.tienda}</td>
              <td className="px-3 py-1.5 text-right text-indigo-800">{fmt(t.f6)}</td>
              <td className="px-3 py-1.5 text-right text-indigo-800">{fmt(t.f3)}</td>
            </tr>
          ))}
          <tr className="border-t-2 border-indigo-200 font-semibold">
            <td className="px-3 py-1.5 text-left text-indigo-900">Total tiendas</td>
            <td className="px-3 py-1.5 text-right text-indigo-900">{fmt(tiendas.total.f6)}</td>
            <td className="px-3 py-1.5 text-right text-indigo-900">{fmt(tiendas.total.f3)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/**
 * W16 — un encabezado ordena si se le pasa `sortKey`.
 *
 * Los que no la reciben (Mes en curso, Tendencia) siguen siendo rótulos: no
 * son una cifra simple sobre la que «mayor a menor» signifique algo.
 */
function Th({
  children, left, tip, sortKey, orden, onSort, filtroKey, rango, onRango, accent, onInfo,
}: {
  children: React.ReactNode;
  left?: boolean;
  tip?: string;
  /** W18 — columnas de OTRA bodega (la que abastece): fondo celeste, igual que sus celdas. */
  accent?: boolean;
  sortKey?: ClaveOrden;
  orden?: Orden | null;
  onSort?: (k: ClaveOrden) => void;
  /** Filtro de rango (2026-09-03) — columna numérica que acepta un filtro ≤/≥, además de (u opcional a) ordenar. */
  filtroKey?: ClaveOrdenNumerica;
  rango?: FiltroRango;
  onRango?: (k: ClaveOrdenNumerica, r: FiltroRango | null) => void;
  onInfo?: () => void;
}) {
  const activa = Boolean(sortKey && orden && orden.clave === sortKey);
  const ordenable = Boolean(sortKey && onSort);
  return (
    <th
      title={tip}
      aria-sort={activa ? (orden!.dir === 'asc' ? 'ascending' : 'descending') : undefined}
      className={`${left ? 'text-left' : 'text-right'} font-semibold px-3 py-2.5 border-b border-gray-200 whitespace-nowrap ${
        ordenable ? 'cursor-pointer select-none hover:text-gray-900' : tip ? 'cursor-help' : ''
      } ${activa ? 'text-teal-700' : ''} ${accent ? 'bg-sky-50/60 text-sky-800' : ''}`}
      onClick={ordenable ? () => onSort!(sortKey!) : undefined}
    >
      <span className={`inline-flex items-center gap-1 ${left ? '' : 'flex-row-reverse'}`}>
        {children}
        {ordenable && (
          activa
            ? (orden!.dir === 'asc' ? <ChevronUp size={12} strokeWidth={3} /> : <ChevronDown size={12} strokeWidth={3} />)
            : <ChevronsUpDown size={11} className="text-gray-300" />
        )}
        {filtroKey && onRango && <RangoFiltro clave={filtroKey} rango={rango} onChange={onRango} />}
        {onInfo && (
          <button
            type="button"
            className="text-gray-400 hover:text-teal-700"
            aria-label="Por qué esta columna"
            onClick={(e) => { e.stopPropagation(); onInfo(); }}
          >
            <Info size={12} />
          </button>
        )}
      </span>
    </th>
  );
}

/**
 * Filtro de rango (2026-09-03) — «poder hacer subconjuntos… solo los que estén en X número o menos».
 *
 * Un filtro ≤/≥ por columna, uno por columna, combinados con Y en `tabla.ts`.
 * Vive en el encabezado (no en una barra aparte) para que quede junto al
 * control de orden de la MISMA columna — es el mismo gesto de Excel.
 */
function RangoFiltro({
  clave, rango, onChange,
}: {
  clave: ClaveOrdenNumerica;
  rango?: FiltroRango;
  onChange: (k: ClaveOrdenNumerica, r: FiltroRango | null) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [operador, setOperador] = useState<OperadorRango>(rango?.operador ?? 'lte');
  const [valor, setValor] = useState(rango ? String(rango.valor) : '');
  const activo = Boolean(rango);

  const abrir = (e: React.MouseEvent) => {
    e.stopPropagation();
    setOperador(rango?.operador ?? 'lte');
    setValor(rango ? String(rango.valor) : '');
    setAbierto((v) => !v);
  };

  const aplicar = (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const n = Number(valor);
    if (valor.trim() === '' || Number.isNaN(n)) return;
    onChange(clave, { operador, valor: n });
    setAbierto(false);
  };

  const limpiar = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange(clave, null);
    setValor('');
    setAbierto(false);
  };

  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- solo evita que el click abra/cierre el orden de la columna
    <span className="relative inline-flex normal-case font-normal" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={abrir}
        title={activo ? `Filtro activo: ${operador === 'lte' ? '≤' : '≥'} ${rango!.valor} — click para editar` : 'Filtrar esta columna'}
        className={`p-0.5 rounded ${activo ? 'text-teal-700' : 'text-gray-300 hover:text-gray-500'}`}
      >
        <ListFilter size={11} />
      </button>
      {abierto && (
        <>
          {/* Fondo transparente para cerrar al hacer click fuera, mismo truco que otros popovers de la página. */}
          <div className="fixed inset-0 z-20" onClick={(e) => { e.stopPropagation(); setAbierto(false); }} />
          <form
            onSubmit={aplicar}
            onClick={(e) => e.stopPropagation()}
            className="absolute right-0 top-full mt-1 z-30 flex items-center gap-1 rounded-lg border border-gray-200 bg-white p-2 shadow-lg"
          >
            <select
              value={operador}
              onChange={(e) => setOperador(e.target.value as OperadorRango)}
              className="text-xs border border-gray-200 rounded px-1 py-1"
            >
              <option value="lte">≤</option>
              <option value="gte">≥</option>
            </select>
            <input
              type="number"
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              autoFocus
              className="w-20 text-xs border border-gray-200 rounded px-1.5 py-1"
              placeholder="valor"
            />
            <button type="submit" className="text-xs text-teal-700 font-semibold px-1.5 py-1 hover:bg-teal-50 rounded">
              Aplicar
            </button>
            {activo && (
              <button type="button" onClick={limpiar} title="Quitar filtro" className="text-gray-400 hover:text-gray-600 px-0.5">
                <X size={12} />
              </button>
            )}
          </form>
        </>
      )}
    </span>
  );
}

export function QtyInput({ value, edited, unknown, label, onCommit, onClear, clearTip, readOnly }: {
  value: number | null;
  edited: boolean;
  unknown?: boolean;
  /** Sólo lectura: el número como texto, sin casilla ni ✕ — nada que invite a escribir. */
  readOnly?: boolean;
  label: string;
  onCommit: (v: number) => void;
  /** Present only while a manual capture exists — appends a clear entry. */
  onClear?: () => void;
  clearTip?: string;
}) {
  const [draft, setDraft] = useState<string>(value === null ? '' : String(Math.round(value)));
  useEffect(() => { setDraft(value === null ? '' : String(Math.round(value))); }, [value]);
  /**
   * W19 — emptying the box and tabbing out used to do NOTHING, silently.
   *
   * Wilmer, 2026-08-26, trying to remove a tránsito that was not his bodega's:
   * *"el tránsito no lo puedo quitar"* → he blanked the field → Jorge: *"dale
   * tabulación"* → *"Ah, no lo cambió."* → *"ahorita tengo que dar refresh"*.
   * Jorge: *"eso sí es un error de la aplicación"*.
   *
   * The old `if (draft.trim() === '') return` was written for `pendiente`,
   * where blank means "unknown" and must not be read as zero. It is correct
   * about zero and wrong about the gesture: it left the box visually empty
   * while the stored value was untouched, so the row LOOKED edited and the
   * Sugerido did not move. A silent no-op is the one outcome an input must
   * never have.
   *
   * Now blanking means what the ✕ next to it means — clear the manual capture
   * — whenever there is one to clear. With nothing captured there is nothing
   * to clear, so the draft simply snaps back to the real value instead of
   * lying about it. Either way the box always shows what is stored.
   */
  const commit = () => {
    if (draft.trim() === '') {
      if (onClear) onClear();
      else setDraft(value === null ? '' : String(Math.round(value)));
      return;
    }
    const v = parseFloat(draft);
    if (Number.isFinite(v) && v >= 0 && v !== value) onCommit(v);
  };
  if (readOnly) {
    return (
      <span aria-label={label} className={`inline-block min-w-[72px] text-right tabular-nums ${edited ? 'text-teal-700 font-semibold' : ''}`}
            title={edited ? 'Captura manual' : undefined}>
        {unknown ? '¿?' : value === null ? '—' : fmt(value)}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1">
      {unknown && <span title="Sin dato — no es cero" className="text-gray-400 font-bold">¿?</span>}
      <input
        type="number"
        min={0}
        max={MAX_MANUAL_QTY}
        value={draft}
        placeholder={unknown ? '—' : undefined}
        aria-label={label}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        className={`w-[72px] text-right tabular-nums px-1.5 py-1 border rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600 ${
          edited ? 'border-teal-500 ring-1 ring-teal-500' : 'border-gray-200'
        }`}
      />
      {onClear && (
        <button
          type="button"
          title={clearTip}
          aria-label={`Quitar captura manual — ${label}`}
          onClick={onClear}
          className="text-gray-400 hover:text-red-600 transition"
        >
          <X size={13} />
        </button>
      )}
    </span>
  );
}

/**
 * «Sugerido a N días» — un número que se DIGITA, no un menú (Wilmer,
 * 2026-09-11): *«necesito enviar orden de compra a este proveedor que tienen
 * un lead time de 35 días, entonces entiendo debería colocar sugerido 65 por
 * mi lead time»*. Su horizonte es una suma (cobertura + lead time), y una
 * lista de seis valores nunca la tiene.
 *
 * Se guarda al salir del campo o con Enter, sólo si cambió y es válido
 * (entero 1–365, el CHECK de la tabla). Escape devuelve el valor guardado.
 */
function CoberturaInput({
  bodega, dias, guardando, readOnly, onCommit,
  min = COBERTURA_DEFAULTS.min_dias, max = COBERTURA_DEFAULTS.max_dias,
}: {
  bodega: string; dias: number; guardando: boolean; readOnly?: boolean;
  min?: number; max?: number; onCommit: (dias: number) => void;
}) {
  const [texto, setTexto] = useState(String(dias));
  useEffect(() => { setTexto(String(dias)); }, [dias]);
  if (readOnly) {
    return (
      <div className="mx-3 mb-3 inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-1.5 text-xs text-gray-700"
           title={`Cuántos días de demanda cubre el Sugerido en ${bodega}. Lo fija Compras.`}>
        <span className="font-semibold">Sugerido a</span>
        <span className="tabular-nums">{dias}</span>
        <span className="text-gray-500">días</span>
      </div>
    );
  }
  const valor = texto.trim() === '' ? NaN : Number(texto);
  const valido = esCoberturaValida(valor, { min, max });
  const commit = () => {
    if (!valido) { setTexto(String(dias)); return; }
    if (valor !== dias) onCommit(valor);
  };
  return (
    <div className="mx-3 mb-3 inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-1.5 text-xs text-gray-700"
         title={`Cuántos días de demanda cubre el Sugerido en ${bodega}. Cada bodega tiene el suyo. `
           + `Digitá el número: cobertura + lead time del proveedor (p. ej. 30 + 35 = 65). Entre ${min} y ${max}.`}>
      <span className="font-semibold">Sugerido a</span>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        value={texto}
        disabled={guardando}
        aria-label={`Días que cubre el Sugerido en ${bodega}`}
        aria-invalid={!valido}
        onChange={(e) => setTexto(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur(); }
          if (e.key === 'Escape') { setTexto(String(dias)); (e.target as HTMLInputElement).blur(); }
        }}
        className={`w-16 rounded border bg-white px-1.5 py-0.5 text-right text-xs font-semibold text-gray-700
                    focus:outline-none focus:ring-2 focus:ring-teal-600 disabled:opacity-50 ${
                    valido ? 'border-gray-300' : 'border-red-400 bg-red-50'}`}
      />
      <span className="text-gray-500">días</span>
      {!valido && texto.trim() !== '' ? (
        <span className="text-red-600">entre {min} y {max}</span>
      ) : null}
      {guardando && <Loader2 size={12} className="animate-spin text-gray-400" />}
    </div>
  );
}

function Kpi({ label, value, sub, icon, accent, danger, warn, tip }: {
  label: string; value: string; sub: string;
  icon?: React.ReactNode; accent?: boolean; danger?: boolean; warn?: boolean; tip?: string;
}) {
  return (
    <div title={tip} className={`bg-white border border-gray-200 rounded-xl p-4 shadow-sm ${tip ? 'cursor-help' : ''}`}>
      <div className="text-[11px] uppercase tracking-wide text-gray-500 font-semibold flex items-center gap-1">
        {icon} {label}
      </div>
      <div className={`text-2xl font-bold tabular-nums mt-1 ${
        danger ? 'text-red-600' : accent ? 'text-teal-700' : 'text-gray-900'
      }`}>
        {value}
      </div>
      <div className={`text-xs mt-0.5 ${warn ? 'text-amber-700 font-semibold' : 'text-gray-500'}`}>{sub}</div>
    </div>
  );
}

/**
 * W18 — las dos celdas de la bodega que ABASTECE: su existencia neta (con su
 * venta mensual debajo, que es lo que decide si puede prestar) y su DOH con
 * el mismo semáforo. Sin fila allá se pinta — y no 0: «no está en San José»
 * y «San José tiene 0» llevan a decisiones distintas.
 */
function OrigenCells({
  origen, label, bands = DOH_BANDS, weekdays = ENGINE_FACTORS.weekdays,
}: {
  origen: ApiRow['origen']; label: string; bands?: DohBands; weekdays?: number;
}) {
  if (!origen) {
    return (
      <>
        <td className="px-3 py-2 border-b border-gray-100 text-right bg-sky-50/40">
          <span className="text-gray-300 cursor-help" title={`El producto no existe en ${label}`}>—</span>
        </td>
        <td className="px-3 py-2 border-b border-gray-100 text-right bg-sky-50/40">
          <span className="text-gray-300">—</span>
        </td>
      </>
    );
  }
  const band = origen.doh === null ? null : sev(origen.doh, bands);
  const pendiente = origen.pending === null ? '¿?' : fmt(origen.pending);
  return (
    <>
      <td className="px-3 py-2 border-b border-gray-100 text-right bg-sky-50/40"
          title={`${label}: existencias ${fmt(origen.existencias)} − reservado ${fmt(origen.reserved)} `
            + `− pendiente ${pendiente} = ${fmt(origen.exist)}`
            + (origen.patio ? ` · patio ${fmt(origen.patio)} (no incluido)` : '')
            + (origen.pending === null ? ' · ⚠ pendiente sin dato en esta carga' : '')}>
        <span className="text-gray-800">{fmt(origen.exist)}</span>
        {origen.pending === null ? <span className="text-amber-600 font-semibold">*</span> : null}
        <span className="block text-[11px] text-gray-400 leading-tight">vende {fmt(origen.p3)}/mes</span>
      </td>
      <td className="px-3 py-2 border-b border-gray-100 text-right bg-sky-50/40"
          title={origen.doh === null
            ? `${label}: sin venta ordenada en 3 meses. Los días de inventario no se pueden calcular.`
            : `${label}: ${fmt(origen.exist)} ÷ (${fmt(origen.p3)} ÷ ${weekdays}) = ${origen.doh.toFixed(1)} días`}>
        {origen.doh === null ? (
          <span className="text-amber-600 font-semibold">¿?</span>
        ) : (
          <span className={`inline-block min-w-[44px] text-center px-2 py-0.5 rounded-full font-semibold text-xs ${SEV_PILL[band ?? 'ok']}`}>
            {origen.doh.toFixed(1)}
          </span>
        )}
      </td>
    </>
  );
}

/**
 * W21 — m³ de la línea: Sugerido × m³ por unidad.
 *
 * Sin volumen medido se pinta ¿? y NUNCA 0: un 0 dice «no ocupa espacio» y es
 * lo que haría subestimar un furgón (ver lib/compras/cubicaje.ts). Con Sugerido
 * 0 el m³ es 0 de verdad y va en gris, igual que el Sugerido de al lado.
 */
function M3Cell({ sug, volM3 }: { sug: number; volM3: number | null }) {
  const m3 = m3Sugerido(sug, volM3);
  if (m3 === null) {
    return (
      <span className="text-amber-600 font-semibold cursor-help"
            title="Sin cubicaje: el producto no tiene volumen medido en Odoo. No es cero — no entra al total de arriba.">
        ¿?
      </span>
    );
  }
  return (
    <span className={sug > 0 ? 'text-gray-800' : 'text-gray-400'}
          title={`${fmt(sug)} × ${volM3} m³ por unidad`}>
      {fmtM3(m3)}
    </span>
  );
}

/**
 * COPIAR — la tabla visible al portapapeles, en TSV.
 *
 * Responde a *«yo no digito, me prefiero copiar y pegar porque se me equivocó
 * un código»*. Se pega directo en la grilla de Odoo o en Excel: sin descargar,
 * sin abrir un archivo, y sin el riesgo de que Excel corrompa los códigos con
 * ceros a la izquierda al abrir un CSV.
 *
 * Copia EXACTAMENTE lo que está en pantalla — mismo orden, mismos filtros,
 * mismas filas. `list` ya viene ordenada y filtrada; acá no se vuelve a decidir
 * nada. Ese fue el defecto del 26-ago: el archivo se armaba por su cuenta y
 * devolvía otra bodega y códigos de otro proveedor.
 *
 * Las columnas son las de digitación —código, descripción, cantidad a pedir—
 * y no toda la tabla. La cantidad es A pedir cuando la digitó, y el Sugerido
 * cuando la casilla está vacía. El resto de la pantalla es para decidir.
 */
function CopiarTabla({ filas, bodega }: { filas: ApiRow[]; bodega: string }) {
  const [copiado, setCopiado] = useState<string | null>(null);

  const copiar = useCallback(async () => {
    const tsv = tablaATsv(filas, [
      { encabezado: 'Código', valor: (r: ApiRow) => r.cod },
      { encabezado: 'Descripción', valor: (r: ApiRow) => r.desc },
      { encabezado: 'A pedir', valor: (r: ApiRow) => Math.round(cantidadACubicar(r.sug, r.cantidadPedida)) },
    ]);
    try {
      await navigator.clipboard.writeText(tsv);
      setCopiado(`${filas.length} filas copiadas`);
    } catch {
      // Sin permiso de portapapeles (o sin HTTPS) no se pierde el trabajo:
      // el textarea de respaldo deja seleccionar y copiar a mano.
      setCopiado('No se pudo copiar automáticamente');
    }
    setTimeout(() => setCopiado(null), 3000);
  }, [filas]);

  return (
    <div className="inline-flex items-center gap-2">
      <button
        onClick={copiar}
        disabled={filas.length === 0}
        className="whitespace-nowrap rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs
                   text-gray-600 hover:bg-gray-50 disabled:opacity-40"
        title={`Copiar código, descripción y la cantidad a pedir de las ${filas.length} filas visibles de ${bodega}. Casilla vacía = Sugerido.`}
      >
        Copiar
      </button>
      {copiado && <span className="text-xs text-gray-500">{copiado}</span>}
    </div>
  );
}

/**
 * A6.15 — «1,200 en tránsito: 500 entran el 24».
 *
 * Debajo del total, la PRÓXIMA entrada; el resto al pasar el mouse. Saber que
 * vienen 1,200 no ayuda a decidir si hay que comprar — lo que decide es si
 * entran esta semana o el mes que viene.
 *
 * ⚠️ NO SE MUESTRA cuando hay captura manual de tránsito. El desglose describe
 * lo que el sincronizador leyó de Odoo, y una captura manual REEMPLAZA ese
 * número: enseñar un desglose que ya no suma el total que está arriba es peor
 * que no mostrar nada, porque invita a confiar en fechas que no corresponden a
 * la cantidad visible.
 */
function ProximaEntrada(
  { detalle, manual }: {
    detalle: { fecha: string | null; qty: number; orden: string | null }[];
    manual: boolean;
  },
) {
  if (manual || detalle.length === 0) return null;

  const fmtFecha = (f: string | null) => (f
    ? new Date(`${f}T00:00:00`).toLocaleDateString('es-GT', { day: 'numeric', month: 'short' })
    : 'sin fecha');

  const [primera, ...resto] = detalle;
  const detalleCompleto = detalle
    .map((d) => `${fmt(d.qty)} — ${fmtFecha(d.fecha)}${d.orden ? ` (${d.orden})` : ''}`)
    .join('\n');

  return (
    <span
      className="block text-[11px] text-gray-500 cursor-help leading-tight"
      title={`Entradas previstas:\n${detalleCompleto}`}
    >
      {fmt(primera.qty)} el {fmtFecha(primera.fecha)}
      {resto.length > 0 && <span className="text-gray-400"> +{resto.length}</span>}
    </span>
  );
}
