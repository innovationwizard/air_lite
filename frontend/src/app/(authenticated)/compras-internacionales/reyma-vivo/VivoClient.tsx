'use client';

import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Activity, AlertTriangle, Info, Save, Truck, X } from 'lucide-react';
import { syncAgeLabel, syncIsStale } from '@/lib/syncFreshness';
import {
  computeMrp,
  modeloDerived,
  ventasDerived,
  fmt,
  xround,
  type MrpDerived,
  type ReymaData,
  type VentasRow,
} from '../reyma/engine';
import {
  mrpRegional,
  OBJETIVO_SEMANAS_REGIONAL_DEFAULT,
  type PlanFurgon,
} from './planificacion';
import {
  agruparFurgones,
  rellenoDe,
  CODIGO_RELLENO,
  PAREJA_INICIAL,
  vistaAgrupada,
  vistaEnOrden,
  type FurgonVista,
  type TrozoFurgon,
  type VistaFurgon,
} from './agruparFurgones';
import {
  filasSaltando,
  fraseDeCapacidad,
  furgonesParciales,
  imprimirFurgones,
  numerosDelCodigo,
  textoDeFurgones,
  type FilaSalto,
  type FurgonImpreso,
} from './furgonTabla';
import { juevesDeLaSemana } from './semana';
import { CeldaInfoTransito, filasTransitoConfirmado, filasTransitoNoConfirmado } from './TransitoInfo';
import type { EnlaceFactura, ReymaVivoPayload, VivoRow } from './types';
import { computeSaldos, conVolumen, type VolumenRow } from './saldos';
import { conciliar, type Enlace, type Excepcion } from './conciliacion';
import { diasHabilesDe, resolverEta } from './eta';
import { ColumnaProvider, ThCol } from './ColumnaModal';
import type { ColumnaId } from './explicacionColumnas';
import {
  alternarPastilla,
  apagadasDeColumna,
  clavePastilla,
  confirmadoPorCodigo,
  filaModeloConPills,
  filaMrpSjConPills,
  filasRegionalesConPills,
  vistaTieneApagadas,
  type VistaPastillas,
} from './pillsColumna';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Documento externo imprimible (C5/C6): ventana limpia + print — "un PDF o algo externo" (Alexis). */
function abrirImpresion(titulo: string, cuerpo: string): string | null {
  const w = window.open('', '_blank', 'width=900,height=700');
  if (!w) return 'Ventana de impresión bloqueada — permitir popups';
  w.document.write(
    `<!doctype html><html lang="es"><head><meta charset="utf-8"/><title>${esc(titulo)}</title>` +
      '<style>body{font-family:Arial,Helvetica,sans-serif;font-size:12px;margin:24px;color:#111}' +
      'h1{font-size:16px;margin:0 0 4px}h2{font-size:13px;margin:16px 0 6px}' +
      'table{border-collapse:collapse;width:100%;margin:6px 0}th,td{border:1px solid #999;padding:3px 6px;text-align:left}' +
      'td.n,th.n{text-align:right}tr.sub td{font-weight:bold;background:#f0f0f0}' +
      '.meta{color:#555;font-size:11px;margin-bottom:12px}' +
      '.nota{margin-top:14px;font-size:11px;color:#333;border-top:1px solid #ccc;padding-top:8px}</style>' +
      `</head><body>${cuerpo}<script>window.onload=function(){window.print()}</` +
      'script></body></html>',
  );
  w.document.close();
  return null;
}

async function postJson(path: string, body: unknown): Promise<string | null> {
  try {
    const r = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!r.ok) {
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      return j.error ?? `HTTP ${r.status}`;
    }
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : 'error de red';
  }
}

// ---------------------------------------------------------------- helpers

const TD = 'px-2 py-1 whitespace-nowrap';
const TDR = 'px-2 py-1 text-right whitespace-nowrap tabular-nums';

function qty(n: number): string {
  return Number.isInteger(n) ? fmt(n) : fmt(n, 2);
}

/**
 * Texto de «Escribir Cantidad». Vacío no es cero: el cero sólo se muestra
 * cuando hay una corrección guardada cuyo valor es 0, o cuando Alexis lo escribe.
 * `undefined` = no es un número válido (no se guarda). `null` = celda vacía.
 */
function parseCantidad(raw: string): number | null | undefined {
  const t = raw.trim();
  if (t === '') return null;
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(t)) return undefined;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return n;
}

function cajasMesEmpresa(v: VentasRow, anio: number, mes: number): number {
  const serie = anio === 2024 ? v.v2024 : anio === 2025 ? v.v2025 : anio === 2026 ? v.v2026 : undefined;
  if (!serie || mes < 1 || mes > serie.length) return 0;
  return serie[mes - 1] ?? 0;
}

/** Mismo promedio de meses completos que arma la proyección por defecto en el API. */
function promedioEmpresa(v: VentasRow, meses: number): number {
  if (meses < 1) return 0;
  const ahora = new Date();
  const anio = ahora.getUTCFullYear();
  const mes = ahora.getUTCMonth() + 1;
  let suma = 0;
  for (let back = 1; back <= meses; back++) {
    const d = new Date(Date.UTC(anio, mes - 1 - back, 1));
    suma += cajasMesEmpresa(v, d.getUTCFullYear(), d.getUTCMonth() + 1);
  }
  return Math.round(suma / meses);
}

function textoCantidad(
  cod: string,
  draft: Record<string, string>,
  row: { proyOverride: boolean; proyeccion: number } | undefined,
): string {
  if (Object.prototype.hasOwnProperty.call(draft, cod)) return draft[cod];
  if (row?.proyOverride) return String(row.proyeccion);
  return '';
}

/** Capacidad usable de furgón. null, 0 o NaN no se sustituyen por 100 m³. */
function capacidadUsable(n: number | null | undefined): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0;
}

function pastilla(
  vista: VistaPastillas,
  columna: string,
  apagadas: ReadonlySet<string>,
  alternar: (vista: VistaPastillas, columna: string, etiqueta: string) => void,
) {
  return {
    pillsOff: apagadasDeColumna(apagadas, vista, columna),
    onPill: (etiqueta: string) => alternar(vista, columna, etiqueta),
  };
}

function vistoDe(row: VivoRow) {
  return {
    transito: row.transito,
    transitoNoConfirmado: row.transitoNoConfirmado ?? 0,
    entregaDirecta: row.entregaDirecta,
  };
}

/** MRP semanal con las mismas reglas de capacidad que la vista en vivo. */
function armarMrp(rows: VivoRow[], payload: ReymaVivoPayload, ventasByCod: Map<string, VentasRow>) {
  const modeloByCod = new Map(rows.map((r) => [r.cod, r]));
  const capMotor = capacidadUsable(payload.config.capacidadM3) ? payload.config.capacidadM3 : null;
  const mrpData = {
    mrp: {
      titulo: '',
      leyenda: '',
      capacidadM3: capMotor ?? 1,
      codFurgonCompleto: capMotor ? payload.config.codFurgonCompleto : '\u0000',
      rows: rows.map((r) => ({
        cod: r.cod,
        furgon: null,
        inZ2Range: true,
        inDespacho: true,
      })),
      furgonDias: [],
    },
  } as unknown as ReymaData;
  return computeMrp(mrpData, modeloByCod, ventasByCod, {});
}
function m3(n: number): string {
  return fmt(n, 2);
}

/** Hasta 100% la barra se llena y al llegar queda verde. Pasado 100% queda llena, en rojo, con un tramo extra. */
function BarraFill({ fill }: { fill: number }) {
  const sobre = fill > 1;
  const color = sobre
    ? 'bg-red-600'
    : fill >= 1
      ? 'bg-emerald-500'
      : fill >= 0.8
        ? 'bg-blue-500'
        : 'bg-amber-500';
  const exceso = sobre ? Math.min(fill - 1, 1) : 0;
  const puntos = ((fill - 1) * 100).toLocaleString('es-GT', { maximumFractionDigits: 1 });
  return (
    <div className="flex items-center gap-2">
      <div className="flex items-center gap-0.5">
        <div className="h-2 w-24 overflow-hidden rounded bg-slate-200">
          <div className={`h-full ${color}`} style={{ width: `${Math.min(100, fill * 100)}%` }} />
        </div>
        {sobre && (
          <div
            className="h-2 rounded bg-red-600"
            style={{ width: `${Math.max(4, exceso * 96)}px` }}
            title={`Exceso de ${puntos} puntos sobre el pedido`}
          />
        )}
      </div>
      <span className={`tabular-nums ${sobre ? 'font-semibold text-red-600' : ''}`}>
        {(fill * 100).toLocaleString('es-GT', { maximumFractionDigits: 1 })}%
      </span>
    </div>
  );
}

function mensajeSinPo(): string {
  return 'No hay orden central para este mes ni para el anterior en la última sincronización. '
    + 'Esa orden es la PO de San José (PO-P-) confirmada en Odoo cuya referencia de proveedor nombra el mes. '
    + 'El mes lo toma el reloj, en Guatemala. No se registra a mano.';
}

/**
 * N14 — el motor corre con las decisiones ya persistidas. El número no depende
 * de que alguien apriete «Ejecutar conciliación»: si el dedupe esperara una fila
 * escrita, una carga nueva volvería a contar dos veces.
 */
function useOrdenSaldos(payload: ReymaVivoPayload) {
  return useMemo(() => {
    const og = payload.ordenGlobal;
    if (!og || og.lineas.length === 0) return null;
    const mes = og.mes.slice(0, 7);
    const conciliacion = conciliar(
      payload.facturas,
      payload.facturasPdf,
      mes,
      payload.enlacesFactura.map((e) => ({
        folioFiscal: e.folioFiscal,
        odooFactura: e.odooFactura,
        estado: e.estado,
        tier: e.tier,
        regla: e.regla,
        autor: e.autor,
        fecha: e.fecha,
      })),
    );
    const saldos = computeSaldos(
      og,
      payload.facturas,
      payload.facturasPdf,
      conciliacion.enlaces.map((e) => ({ factura: e.factura, odooFactura: e.odooFactura })),
    );
    const volumen = conVolumen(saldos, new Map(payload.rows.map((r) => [r.cod, r.cub])));
    return {
      og,
      mes,
      conciliacion,
      saldos,
      volumen,
      porCodigo: new Map(volumen.rows.map((r) => [r.codigo, r])),
    };
  }, [payload]);
}

function NotaSinCubicaje({ codigos }: { codigos: string[] }) {
  if (codigos.length === 0) return null;
  return (
    <div className="mt-3 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
      Sin cubicaje, el m³ de estos códigos cuenta cero: {codigos.join(', ')}.
    </div>
  );
}

function TiraPo({
  orden,
}: {
  orden: ReturnType<typeof useOrdenSaldos>;
}) {
  if (!orden) {
    return (
      <div className="mb-4 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
        {mensajeSinPo()}
      </div>
    );
  }
  const { saldos, volumen, og, mes } = orden;
  const saldo = saldos.totales.pedido - saldos.totales.facturado;
  const cards: Array<{ l: string; v: string; rojo?: boolean }> = [
    { l: 'Pedido (cajas)', v: fmt(saldos.totales.pedido) },
    { l: 'Facturado (cajas)', v: fmt(saldos.totales.facturado) },
    { l: 'Recibidas (cajas)', v: fmt(saldos.totales.recibidas) },
    { l: 'Saldo (cajas)', v: fmt(saldo), rojo: saldo < 0 },
    { l: 'Pedido (m³)', v: `${m3(volumen.totales.m3Pedido)} m³` },
    { l: 'Facturado (m³)', v: `${m3(volumen.totales.m3Facturado)} m³` },
  ];
  return (
    <div className="mb-4 rounded-lg border border-slate-200 bg-white p-4">
      <h3 className="mb-2 text-sm font-semibold text-slate-700">
        Orden global {og.poName} ({mes}) · cuánto se han comido las facturas
      </h3>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-7">
        {cards.map((k) => (
          <div key={k.l} className="rounded-lg border border-slate-200 px-3 py-2">
            <div className="text-[11px] text-slate-500">{k.l}</div>
            <div className={`text-lg font-bold tabular-nums ${k.rojo ? 'text-red-600' : 'text-slate-800'}`}>{k.v}</div>
          </div>
        ))}
        <div className="rounded-lg border border-slate-200 px-3 py-2">
          <div className="text-[11px] text-slate-500">Fill rate global</div>
          <div className="mt-1"><BarraFill fill={saldos.totales.fill} /></div>
        </div>
      </div>
      <NotaSinCubicaje codigos={volumen.totales.sinCubicaje} />
    </div>
  );
}

function CeldaPo({ codigo, porCodigo }: { codigo: string; porCodigo: Map<string, VolumenRow> | null }) {
  if (!porCodigo) return <td className={TD}>sin PO</td>;
  const row = porCodigo.get(codigo);
  if (!row) return <td className={TD}>sin PO</td>;
  return (
    <td className={TD}>
      <BarraFill fill={row.fill} />
    </td>
  );
}

function prioridadChip(o: string) {
  const cls = o.startsWith('CRITICO')
    ? 'bg-red-100 text-red-700'
    : o.startsWith('PRECAUCION')
      ? 'bg-amber-100 text-amber-700'
      : 'bg-emerald-100 text-emerald-700';
  return <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${cls}`}>{o}</span>;
}

const TABS = [
  { id: 'modelo', label: 'Modelo' },
  { id: 'pedido', label: 'Pedido mensual' },
  { id: 'mrp', label: 'MRP + Plan de despacho' },
  { id: 'nc', label: 'NC Duroport y precios' },
  { id: 'cumplimiento', label: 'Cumplimiento' },
  { id: 'ventas', label: 'Ventas' },
  { id: 'datos', label: 'Datos y sincronización' },
] as const;
type TabId = (typeof TABS)[number]['id'];

// ---------------------------------------------------------------- component

/**
 * A4.26 — la MISMA pantalla sirve a los cuatro modelos de Alexis.
 *
 * «Ese mismo modelo hay que replicarlo en Carvajal. Es el mismo» (13-ago). Por
 * eso acá no hay una rama por proveedor: el componente recibe el slug, la API
 * devuelve el alcance y los parámetros de ese modelo, y todo lo demás —el
 * motor, la paridad de 2,752 celdas, el MRP, los furgones— es literalmente el
 * mismo código. Un segundo componente sería la forma garantizada de que los dos
 * se separen.
 */
/**
 * `soloLectura` (2026-09-11) — lo decide la página en el servidor a partir de
 * CAN_EDIT_COMPRAS_INTERNACIONALES. Con él, cada casilla que escribe (precio,
 * Escribir Cantidad, ETA/nota, tarifa NC) se pinta como texto y los botones que
 * persisten (Guardar plan/pedido/NC, Ejecutar conciliación,
 * Es la misma / No lo es) no existen. Lo que sólo calcula en el navegador
 * (Generar plan/pedido, Imprimir/PDF) se queda: mirar no es operar. El ceo
 * mira el modelo de Alexis sin que un número suyo aparezca como override de
 * Alexis. Los POST están cerrados en el API igual; esto evita un botón que
 * sólo puede devolver 403.
 */
export function VivoClient({ modelo = 'reyma', soloLectura = false }: { modelo?: string; soloLectura?: boolean } = {}) {
  const [payload, setPayload] = useState<ReymaVivoPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>('modelo');
  const [cantidadDraft, setCantidadDraft] = useState<Record<string, string>>({});
  const [columnaAbierta, setColumnaAbierta] = useState<ColumnaId | null>(null);
  const cerrarColumna = useCallback(() => setColumnaAbierta(null), []);
  const [apagadas, setApagadas] = useState<ReadonlySet<string>>(() => new Set());
  const alternar = useCallback((vista: VistaPastillas, columna: string, etiqueta: string) => {
    setApagadas((prev) => alternarPastilla(prev, clavePastilla(vista, columna, etiqueta)));
  }, []);

  const load = useCallback(() => {
    fetch(`/api/compras-internacionales/reyma?modelo=${encodeURIComponent(modelo)}`)
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
        setPayload(body as ReymaVivoPayload);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [modelo]);

  useEffect(() => {
    load();
  }, [load]);

  const flash = useCallback((msg: string) => {
    setSaveMsg(msg);
    setTimeout(() => setSaveMsg(null), 4000);
  }, []);

  const commitCantidad = useCallback(async (codigo: string, raw: string) => {
    const parsed = parseCantidad(raw);
    if (parsed === undefined) {
      setCantidadDraft((prev) => {
        if (!Object.prototype.hasOwnProperty.call(prev, codigo)) return prev;
        const next = { ...prev };
        delete next[codigo];
        return next;
      });
      return;
    }
    const row = payload?.rows.find((r) => r.cod === codigo);
    if (!payload || !row) return;
    const persistido: number | null = row.proyOverride ? row.proyeccion : null;
    setCantidadDraft((prev) => {
      if (!Object.prototype.hasOwnProperty.call(prev, codigo)) return prev;
      const next = { ...prev };
      delete next[codigo];
      return next;
    });
    if (parsed === persistido) return;
    const previo = {
      proyeccion: row.proyeccion,
      proyOverride: row.proyOverride,
      proyeccionInfo: row.proyeccionInfo,
    };
    const ventas = payload.ventas.find((v) => v.cod === codigo);
    const siguiente = parsed === null
      ? (ventas ? promedioEmpresa(ventas, payload.config.mesesPromedioMovil) : row.proyeccion)
      : parsed;
    setPayload((cur) => cur && ({
      ...cur,
      rows: cur.rows.map((r) => r.cod === codigo ? {
        ...r,
        proyeccion: siguiente,
        proyOverride: parsed !== null,
        proyeccionInfo: parsed !== null ? r.proyeccionInfo : null,
      } : r),
    }));
    const e = await postJson('/api/compras-internacionales/reyma/proyeccion', { codigo, cajas: parsed });
    if (e) {
      setPayload((cur) => cur && ({
        ...cur,
        rows: cur.rows.map((r) => r.cod === codigo ? { ...r, ...previo } : r),
      }));
      setCantidadDraft((prev) => ({ ...prev, [codigo]: raw }));
      flash(`Error: ${e}`);
      return;
    }
    flash(parsed === null
      ? `Proyección de ${codigo} vuelve a automática ✓`
      : `Proyección de ${codigo} → ${parsed} ✓`);
    load();
  }, [payload, flash, load]);

  const computed = useMemo(() => {
    if (!payload) return null;
    const ventasByCod = new Map<string, VentasRow>(payload.ventas.map((v) => [v.cod, v]));
    const der = payload.rows.map((r) => ({
      row: r,
      d: modeloDerived(r, ventasByCod),
      visto: vistoDe(r),
    }));
    // MRP through the SAME engine: no furgón assignments yet (bin-packing = L3),
    // so W/X compute and furgón/día stay null. Type assertion documented: computeMrp
    // only touches data.mrp.* of ReymaData.
    // Sin capacidad no se redondea el código de furgón completo contra 100 m³.
    // El motor exige un número; con el código dedicado en blanco ese número no
    // entra en ninguna fila. Reyma trae 100 y su código, y el cálculo no se mueve.
    const mrp = armarMrp(payload.rows, payload, ventasByCod);
    const mrpSorted = [...mrp.rows].sort((a, b) => a.l - b.l);
    const totCajas = der.reduce((a, x) => a + x.d.u, 0);
    const totM3 = der.reduce((a, x) => a + x.d.v, 0);
    const criticos = mrp.rows.filter((r) => r.l < 2).length;
    return { ventasByCod, der, mrpSorted, totCajas, totM3, criticos };
  }, [payload]);

  const numeros = useMemo(() => {
    if (!computed || !payload || apagadas.size === 0) return computed;
    const modeloOff = vistaTieneApagadas(apagadas, 'modelo');
    const sjOff = vistaTieneApagadas(apagadas, 'SJ');
    if (!modeloOff && !sjOff) return computed;
    let { der, totCajas, totM3, mrpSorted, criticos } = computed;
    if (modeloOff) {
      const confirmado = confirmadoPorCodigo(payload.facturasPdf);
      const cero: { SJ: number; ZAC: number; PET: number } = { SJ: 0, ZAC: 0, PET: 0 };
      der = payload.rows.map((r) => {
        const visto = filaModeloConPills(r, apagadas, confirmado.get(r.cod) ?? cero);
        return { row: r, d: modeloDerived(visto, computed.ventasByCod), visto: vistoDe(visto) };
      });
      totCajas = der.reduce((a, x) => a + x.d.u, 0);
      totM3 = der.reduce((a, x) => a + x.d.v, 0);
    }
    if (sjOff) {
      const mrp = armarMrp(payload.rows.map((r) => filaMrpSjConPills(r, apagadas)), payload, computed.ventasByCod);
      mrpSorted = [...mrp.rows].sort((a, b) => a.l - b.l);
      criticos = mrp.rows.filter((r) => r.l < 2).length;
    }
    return { ...computed, der, totCajas, totM3, mrpSorted, criticos };
  }, [computed, payload, apagadas]);

  if (error) {
    return (
      <div className="p-6 max-w-[900px] mx-auto">
        <div className="rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <AlertTriangle className="mr-1 inline h-4 w-4" /> {error}
        </div>
      </div>
    );
  }
  if (!payload || !computed || !numeros) {
    return (
      <div className="p-6 flex items-center gap-2 text-sm text-slate-500">
        <Activity className="h-4 w-4 animate-pulse" /> Cargando datos en vivo…
      </div>
    );
  }

  const syncDate = payload.sync.finishedAt
    ? new Date(payload.sync.finishedAt).toLocaleString('es-GT')
    : '—';
  // The API already returns the last successful run, so a failed hour never
  // replaces this line. Past three hours the banner goes amber and says so.
  const syncStale = syncIsStale(payload.sync.finishedAt);
  const syncAge = syncAgeLabel(payload.sync.finishedAt);
  // El mismo cliente sirve a Reyma y Carvajal (A4.26): el título sale del
  // modelo que devolvió el API, no de un literal.
  const nombreModelo = `Modelo ${payload?.modelo?.nombre ?? modelo.charAt(0).toUpperCase() + modelo.slice(1)}`;

  return (
    <ColumnaProvider abierta={columnaAbierta} onAbrir={setColumnaAbierta} onCerrar={cerrarColumna}>
    <div className="p-6 max-w-[1400px] mx-auto">
      <div className="mb-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-bold text-slate-800">{nombreModelo}</h1>
          {saveMsg && <span className="text-xs font-medium text-emerald-700">{saveMsg}</span>}
        </div>
        <div className={`mt-2 rounded-md border px-3 py-2 text-xs ${
          syncStale
            ? 'border-amber-200 bg-amber-50 text-amber-900'
            : 'border-emerald-200 bg-emerald-50 text-emerald-900'
        }`}>
          Última sincronización: <strong>{syncDate}</strong>
          {syncAge ? <> · {syncAge}</> : null}
        </div>
        {!capacidadUsable(payload.config.capacidadM3) && (
          <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
            <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
            <strong>{payload.modelo?.nombre ?? 'Este modelo'}</strong> no tiene capacidad de furgón
            (<span className="font-mono">modelo_proveedor.capacidad_m3</span> está vacía). El plan de
            despacho no se arma hasta que se cargue la capacidad de este modelo.
          </div>
        )}
      </div>

      {/* KPIs */}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Productos en alcance', value: fmt(payload.rows.length) },
          { label: 'Pedido óptimo total (cajas)', value: fmt(numeros.totCajas) },
          {
            label: 'Volumen pedido (m³ / furgones)',
            value: capacidadUsable(payload.config.capacidadM3)
              ? `${m3(numeros.totM3)} / ${fmt(Math.ceil(numeros.totM3 / payload.config.capacidadM3))}`
              : `${m3(numeros.totM3)} m³ · capacidad sin definir`,
          },
          { label: 'Críticos (< 2 semanas)', value: fmt(numeros.criticos) },
        ].map((k) => (
          <div key={k.label} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-[11px] text-slate-500">{k.label}</div>
            <div className="text-lg font-bold text-slate-800 tabular-nums">{k.value}</div>
          </div>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap gap-1 border-b border-slate-200">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-t border-b-2 -mb-px ${
              tab === t.id
                ? 'border-emerald-600 text-emerald-700 bg-white'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'modelo' && (
        <TabModelo
          payload={payload}
          computed={{ ...computed, der: numeros.der }}
          flash={flash}
          onSaved={load}
          soloLectura={soloLectura}
          apagadas={apagadas}
          alternar={alternar}
        />
      )}
      {tab === 'pedido' && (
        <TabPedido
          modelo={modelo}
          payload={payload}
          computed={computed}
          flash={flash}
          onSaved={load}
          soloLectura={soloLectura}
        />
      )}
      {tab === 'mrp' && (
        <TabMrp
          payload={payload}
          mrpSorted={numeros.mrpSorted}
          flash={flash}
          onSaved={load}
          conRelleno={modelo === 'reyma'}
          soloLectura={soloLectura}
          cantidadDraft={cantidadDraft}
          onCantidad={(codigo, valor) => setCantidadDraft((prev) => ({ ...prev, [codigo]: valor }))}
          onCantidadBlur={(codigo, valor) => { void commitCantidad(codigo, valor); }}
          apagadas={apagadas}
          alternar={alternar}
        />
      )}
      {tab === 'nc' && <TabNc payload={payload} flash={flash} onSaved={load} soloLectura={soloLectura} />}
      {tab === 'cumplimiento' && <TabCumplimiento payload={payload} soloLectura={soloLectura} />}
      {tab === 'ventas' && <TabVentas payload={payload} computed={computed} />}
      {tab === 'datos' && <TabDatos payload={payload} flash={flash} onSaved={load} soloLectura={soloLectura} />}
    </div>
    </ColumnaProvider>
  );
}

interface VistoColumna {
  transito: number;
  transitoNoConfirmado: number;
  entregaDirecta: number;
}

interface Computed {
  ventasByCod: Map<string, VentasRow>;
  der: Array<{ row: VivoRow; d: ReturnType<typeof modeloDerived>; visto: VistoColumna }>;
  mrpSorted: MrpDerived[];
  totCajas: number;
  totM3: number;
  criticos: number;
}

// ---------------------------------------------------------------- tabs

function TabModelo({
  payload,
  computed,
  flash,
  onSaved,
  soloLectura,
  apagadas,
  alternar,
}: {
  payload: ReymaVivoPayload;
  computed: Computed;
  flash: (m: string) => void;
  onSaved: () => void;
  soloLectura: boolean;
  apagadas: ReadonlySet<string>;
  alternar: (vista: VistaPastillas, columna: string, etiqueta: string) => void;
}) {
  // C3: búsqueda, filtro por categoría, agrupar, ordenar por nivel (pedidos de Alexis en la demo)
  const [q, setQ] = useState('');
  const [catSel, setCatSel] = useState<string>('');
  const [agrupar, setAgrupar] = useState(false);
  const [ordenNivel, setOrdenNivel] = useState(false);
  const nivelByCod = useMemo(
    () => new Map(computed.mrpSorted.map((d) => [d.cod, d.l])),
    [computed.mrpSorted],
  );
  const categorias = useMemo(
    () => [...new Set(payload.rows.map((r) => r.cat))].sort(),
    [payload.rows],
  );
  const visibles = useMemo(() => {
    const query = q.trim().toLowerCase();
    let list = computed.der.filter(({ row: r }) => {
      if (catSel && r.cat !== catSel) return false;
      if (query &&
        !(r.cod.includes(query) || r.clave.toLowerCase().includes(query) ||
          (r.desc || '').toLowerCase().includes(query) || (r.prodReyma || '').toLowerCase().includes(query))) {
        return false;
      }
      return true;
    });
    if (ordenNivel) {
      list = [...list].sort(
        (a, b) => (nivelByCod.get(a.row.cod) ?? 999) - (nivelByCod.get(b.row.cod) ?? 999),
      );
    }
    if (agrupar) {
      list = [...list].sort((a, b) =>
        a.row.cat === b.row.cat ? 0 : a.row.cat.localeCompare(b.row.cat));
    }
    return list;
  }, [computed.der, q, catSel, ordenNivel, agrupar, nivelByCod]);

  const guardarPrecio = async (codigo: string, actual: number, nuevo: number) => {
    if (!isFinite(nuevo) || nuevo <= 0 || Math.abs(nuevo - actual) < 1e-9) return;
    const e = await postJson('/api/compras-internacionales/reyma/precio', { codigo, precio: nuevo });
    if (!e) onSaved();
    flash(e ? `Error: ${e}` : `Precio de ${codigo} → ${nuevo} ✓`);
  };

  let lastCat: string | null = null;
  return (
    <div className="bg-white rounded-lg border border-slate-200 p-4">
      {/* C3: controles "acá arriba… a un solo lado" */}
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
        <input
          type="search"
          placeholder="Buscar código / clave / descripción…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="w-64 rounded border border-slate-300 px-2 py-1"
        />
        <select
          value={catSel}
          onChange={(e) => setCatSel(e.target.value)}
          className="rounded border border-slate-300 px-2 py-1"
        >
          <option value="">Todas las categorías</option>
          {categorias.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <label className="inline-flex items-center gap-1">
          <input type="checkbox" checked={agrupar} onChange={(e) => setAgrupar(e.target.checked)} />
          Agrupar por categoría
        </label>
        <label className="inline-flex items-center gap-1">
          <input type="checkbox" checked={ordenNivel} onChange={(e) => setOrdenNivel(e.target.checked)} />
          Menor nivel de inventario primero
        </label>
        <span className="text-slate-400">{visibles.length}/{computed.der.length} productos</span>
      </div>
      <div className="overflow-x-auto">
        <table className="text-xs border-collapse min-w-full">
          <thead className="bg-slate-50">
            <tr>
              <ThCol id="codigo">Código</ThCol>
              <ThCol id="clave">Clave</ThCol>
              <ThCol id="descripcion">Descripción</ThCol>
              <ThCol id="categoria">Categoría</ThCol>
              <ThCol id="precioUsd" align="right">Precio USD</ThCol>
              <ThCol id="stock.sj" align="right">San José</ThCol>
              <ThCol id="stock.z11" align="right">Zona 11</ThCol>
              <ThCol id="stock.pet" align="right">Petén</ThCol>
              <ThCol id="stock.zac" align="right">Zacapa</ThCol>
              <ThCol id="stock.pat" align="right">Patios</ThCol>
              <ThCol id="pxs" align="right">PxS (≤8d)</ThCol>
              <ThCol id="modelo.invDisp" align="right" pills={['SJ', 'Z11', 'PET', 'ZAC', 'PAT', '\u2212', 'PxS']} {...pastilla('modelo', 'modelo.invDisp', apagadas, alternar)}>Inv. Disp.</ThCol>
              <ThCol id="transito" align="right" pills={['SJ', 'ZAC', 'PET']} {...pastilla('modelo', 'transito', apagadas, alternar)}>Tránsito</ThCol>
              <th className="w-5 px-0" />
              <ThCol id="transitoNoConfirmado" align="right" pills={['SJ']} {...pastilla('modelo', 'transitoNoConfirmado', apagadas, alternar)}>Tránsito no conf.</ThCol>
              <th className="w-5 px-0" />
              <ThCol id="entregaDirecta" align="right" pills={['ED']} {...pastilla('modelo', 'entregaDirecta', apagadas, alternar)}>Ent. Directa</ThCol>
              <ThCol id="proyeccion" align="right">Proyección</ThCol>
              <ThCol id="modelo.stockSeg" align="right">Stock Seg.</ThCol>
              <ThCol id="modelo.pedidoOptimo" align="right">Pedido Óptimo</ThCol>
              <ThCol id="modelo.vol" align="right">Vol. m³</ThCol>
            </tr>
          </thead>
          <tbody>
            {visibles.map(({ row: r, d, visto }) => {
              const header =
                agrupar && r.cat !== lastCat ? (
                  <tr key={`h-${r.cat}`} className="bg-emerald-50">
                    <td className={`${TD} font-semibold text-emerald-800`} colSpan={21}>
                      {r.cat} · {visibles.filter((x) => x.row.cat === r.cat).length} productos ·{' '}
                      {qty(visibles.filter((x) => x.row.cat === r.cat).reduce((a, x) => a + x.d.u, 0))} cajas pedido ·{' '}
                      {m3(visibles.filter((x) => x.row.cat === r.cat).reduce((a, x) => a + x.d.v, 0))} m³
                    </td>
                  </tr>
                ) : null;
              lastCat = r.cat;
              return [
                header,
              <tr key={r.cod} className="border-t border-slate-100 hover:bg-slate-50">
                <td className={`${TD} font-mono`}>{r.cod}</td>
                <td className={TD}>{r.clave}</td>
                <td className={`${TD} max-w-[240px] truncate`} title={r.prodReyma}>
                  {r.desc || r.prodReyma}
                </td>
                <td className={TD}>
                  {r.cat}
                  {r.categoriaEsFallback && (
                    <span className="ml-1 rounded bg-slate-200 px-1 text-[9px]" title="Sin x_studio_material en Odoo — categoría del Excel de respaldo">
                      xlsx
                    </span>
                  )}
                </td>
                <td className={TDR}>
                  {soloLectura ? (
                    <span title="Precio de compra — lo fija Compras Internacionales">{r.precio ? r.precio.toFixed(2) : '—'}</span>
                  ) : (
                  <input
                    key={`${r.cod}-${r.precio}`}
                    type="number"
                    step="0.01"
                    min={0}
                    defaultValue={r.precio || ''}
                    onBlur={(e) => guardarPrecio(r.cod, r.precio, Number(e.target.value))}
                    onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                    className="w-20 rounded border border-yellow-300 bg-yellow-50 px-1 py-0.5 text-right text-xs tabular-nums focus:outline-none focus:ring-1 focus:ring-emerald-400"
                    title="Precio de compra editable (C2) — se guarda al salir de la celda; alimenta NC y verificación de precios"
                  />
                  )}
                </td>
                <td className={TDR}>{qty(r.sj)}</td>
                <td className={TDR}>{qty(r.z11)}</td>
                <td className={TDR}>{qty(r.pet)}</td>
                <td className={TDR}>{qty(r.zac)}</td>
                <td className={TDR}>{qty(r.pat)}</td>
                <td className={TDR} title={`Total sin filtro de edad: ${qty(r.psxTotal)}`}>
                  {qty(r.psx)}
                </td>
                <td className={`${TDR} font-medium ${d.n < 0 ? 'text-red-600' : ''}`}>{qty(d.n)}</td>
                <td className={TDR}>{qty(visto.transito)}</td>
                <CeldaInfoTransito titulo={`Tránsito confirmado · ${r.clave || r.cod}`} filas={filasTransitoConfirmado(payload.facturasPdf, r.cod)} />
                <td className={TDR}>{visto.transitoNoConfirmado ? qty(visto.transitoNoConfirmado) : ''}</td>
                <CeldaInfoTransito titulo={`Tránsito no confirmado · ${r.clave || r.cod}`} filas={filasTransitoNoConfirmado(payload.transitoNoConfirmadoLineas ?? [], r.cod)} />
                <td className={TDR}>{visto.entregaDirecta ? qty(visto.entregaDirecta) : ''}</td>
                <td className={TDR}>
                  <span className="inline-flex items-center gap-1">
                    {r.proyOverride && r.proyeccionInfo && (
                      <span
                        className="rounded bg-purple-100 px-1 text-[9px] font-bold text-purple-700"
                        title={`Override guardado por ${r.proyeccionInfo.autor} (${new Date(r.proyeccionInfo.fecha).toLocaleDateString('es-GT')})`}
                      >
                        AJ
                      </span>
                    )}
                    <span className="tabular-nums" title={r.proyOverride ? 'Override persistido (AJ)' : `Promedio móvil ${payload.config.mesesPromedioMovil} meses`}>
                      {qty(r.proyeccion)}
                    </span>
                  </span>
                </td>
                <td className={TDR}>{qty(d.r)}</td>
                <td className={`${TDR} font-semibold ${d.u > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>{qty(d.u)}</td>
                <td className={TDR}>{m3(d.v)}</td>
              </tr>,
              ];
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface SemanaCorta {
  semana: { corte: string; capacidad_m3: number } | null;
  furgones: {
    numero: number;
    dia: string | null;
    dedicado: boolean;
    lineas: { codigo: string; cajas: number; cubicaje: number }[];
  }[];
  solos?: string[];
  solosDefinidos?: boolean;
  parejas?: { a: string; b: string }[];
  parejasDefinidas?: boolean;
}

function CeldaEscribirCantidad({
  valor,
  soloLectura,
  onChange,
  onBlur,
}: {
  valor: string;
  soloLectura: boolean;
  onChange: (valor: string) => void;
  onBlur: (valor: string) => void;
}) {
  return (
    <td className={TDR}>
      {soloLectura ? (
        <span className="tabular-nums">{valor}</span>
      ) : (
        <input
          type="text"
          inputMode="decimal"
          value={valor}
          onChange={(e) => onChange(e.target.value)}
          onBlur={(e) => onBlur(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          className="w-20 rounded border border-yellow-300 bg-yellow-50 px-1 py-0.5 text-right text-xs tabular-nums focus:outline-none focus:ring-1 focus:ring-emerald-400"
        />
      )}
    </td>
  );
}

function TabMrp({
  payload,
  mrpSorted,
  flash,
  onSaved,
  conRelleno,
  soloLectura,
  cantidadDraft,
  onCantidad,
  onCantidadBlur,
  apagadas,
  alternar,
}: {
  payload: ReymaVivoPayload;
  mrpSorted: MrpDerived[];
  flash: (m: string) => void;
  onSaved: () => void;
  conRelleno: boolean;
  soloLectura: boolean;
  cantidadDraft: Record<string, string>;
  onCantidad: (codigo: string, valor: string) => void;
  onCantidadBlur: (codigo: string, valor: string) => void;
  apagadas: ReadonlySet<string>;
  alternar: (vista: VistaPastillas, columna: string, etiqueta: string) => void;
}) {
  const [bodega, setBodega] = useState<'SJ' | 'ZAC' | 'PET' | 'Z11'>('SJ');
  const [objetivo, setObjetivo] = useState(OBJETIVO_SEMANAS_REGIONAL_DEFAULT);
  const orden = useOrdenSaldos(payload);
  const vivoPorCod = useMemo(() => new Map(payload.rows.map((r) => [r.cod, r])), [payload.rows]);
  const textoDe = (cod: string) => textoCantidad(cod, cantidadDraft, vivoPorCod.get(cod));
  const promTintado = (cod: string) => textoDe(cod).trim() !== '';
  const [saltar, setSaltar] = useState(false);
  const [porFurgon, setPorFurgon] = useState(false);
  const [semanaVista, setSemanaVista] = useState<SemanaCorta | null>(null);
  useEffect(() => {
    let sigue = true;
    fetch('/api/compras-internacionales/reyma/semana')
      .then((r) => (r.ok ? r.json() : null))
      .then((j: SemanaCorta | null) => { if (sigue) setSemanaVista(j); })
      .catch(() => { if (sigue) setSemanaVista(null); });
    return () => { sigue = false; };
  }, [payload]);
  const agrupacion = useMemo(() => {
    const d = new Date();
    const hoy = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const guardada = semanaVista?.semana?.corte === juevesDeLaSemana(hoy) ? semanaVista : null;
    const cap = guardada ? Number(guardada.semana?.capacidad_m3) : payload.config.capacidadM3;
    if (!capacidadUsable(cap)) return null;
    const solos = semanaVista?.solosDefinidos
      ? (semanaVista.solos ?? [])
      : (payload.config.codFurgonCompleto ? [payload.config.codFurgonCompleto] : []);
    const parejas = semanaVista?.parejasDefinidas
      ? (semanaVista.parejas ?? [])
      : [{ ...PAREJA_INICIAL }];
    const furgones: FurgonVista[] = guardada
      ? (guardada.furgones ?? []).map((f) => ({
          no: f.numero,
          dia: f.dia,
          dedicado: f.dedicado,
          lineas: f.lineas.map((l) => ({ codigo: l.codigo, cajas: Number(l.cajas), cubicaje: Number(l.cubicaje) })),
        }))
      : agruparFurgones(
          mrpSorted.filter((row) => (row.w ?? 0) > 0 && row.m > 0).map((row) => ({
            codigo: row.cod, cajas: row.w ?? 0, cubicaje: row.m,
          })),
          {
            capacidadM3: cap,
            dias: diasMarcados(payload.modelo?.diasDespacho),
            maxPorDia: maxDeclarado(payload.modelo?.maxFurgonesDia) ?? undefined,
            codigosSolo: solos,
            parejas,
            relleno: conRelleno ? rellenoDe(mrpSorted.find((r) => r.cod === CODIGO_RELLENO)?.m) : null,
          },
        ).furgones;
    const ordenados = [...furgones].sort((a, b) => a.no - b.no);
    const totalM3 = ordenados.reduce((s, f) => s + f.lineas.reduce((a, l) => a + l.cajas * l.cubicaje, 0), 0);
    const pedidoRelleno = conRelleno
      ? (mrpSorted.find((r) => r.cod === CODIGO_RELLENO)?.w ?? 0)
      : Number.POSITIVE_INFINITY;
    const impresos = imprimirFurgones(ordenados, CODIGO_RELLENO, pedidoRelleno);
    const parciales = furgonesParciales(impresos, cap);
    return {
      furgones: ordenados,
      impresos,
      cap,
      frase: fraseDeCapacidad(totalM3, cap, parciales),
      guardada: Boolean(guardada),
      plana: vistaEnOrden(mrpSorted, ordenados),
      grupo: vistaAgrupada(mrpSorted, ordenados),
    };
  }, [mrpSorted, payload, semanaVista, conRelleno]);
  const filasProducto = useMemo((): FilaSalto<MrpDerived>[] => {
    if (!agrupacion) return mrpSorted.map((row) => ({ tipo: 'fila', row, numeros: [] }));
    if (!saltar) {
      return mrpSorted.map((row) => ({
        tipo: 'fila',
        row,
        numeros: numerosDelCodigo(agrupacion.furgones, row.cod),
      }));
    }
    return filasSaltando(mrpSorted, agrupacion.furgones);
  }, [agrupacion, mrpSorted, saltar]);
  const claveDe = useMemo(() => new Map(mrpSorted.map((r) => [r.cod, r.clave])), [mrpSorted]);
  const puesto = useMemo(() => new Map(mrpSorted.map((d, i) => [d.cod, i + 1])), [mrpSorted]);
  const regional = useMemo(
    () =>
      bodega === 'SJ'
        ? null
        : mrpRegional(filasRegionalesConPills(payload.rows, bodega, apagadas), bodega, objetivo, payload.config.capacidadM3),
    [payload, bodega, objetivo, apagadas],
  );

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold text-slate-700">Bodega:</span>
        {(['SJ', 'ZAC', 'PET', 'Z11'] as const).map((b) => (
          <button
            key={b}
            onClick={() => setBodega(b)}
            className={`rounded px-2.5 py-1 font-medium border ${
              bodega === b
                ? 'border-emerald-600 bg-emerald-600 text-white'
                : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {{ SJ: 'San José (semanal)', ZAC: 'Zacapa', PET: 'Petén', Z11: 'Zona 11' }[b]}
          </button>
        ))}
        {bodega !== 'SJ' && (
          <>
            <span className="text-slate-600 ml-2">Nivelar a</span>
            <input
              type="number"
              min={1}
              max={8}
              value={objetivo}
              onChange={(e) => setObjetivo(Math.max(1, Math.min(8, Number(e.target.value) || 3)))}
              className="w-14 rounded border border-slate-300 px-1 py-0.5 text-right"
              title='"tratemos de que el inventario máximo de todos queden en tres semanas" (Alexis)'
            />
            <span className="text-slate-600">semanas</span>
          </>
        )}
      </div>
      {bodega !== 'SJ' && !orden && (
        <div className="mb-4 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
          {mensajeSinPo()}
        </div>
      )}
      {regional && bodega !== 'SJ' && (
        <div className="bg-white rounded-lg border border-slate-200 p-4">
          <div className="mb-2 flex flex-wrap gap-2 text-[11px]">
            <span className="rounded bg-slate-100 px-2 py-1">{fmt(regional.totalCajas)} cajas a pedir</span>
            <span className="rounded bg-slate-100 px-2 py-1">
              {regional.furgonesEstimados == null
                ? `${m3(regional.totalM3)} m³ · capacidad de furgón sin definir`
                : `${m3(regional.totalM3)} m³ ≈ ${fmt(regional.furgonesEstimados)} furgones`}
            </span>
            <span className="rounded bg-amber-50 px-2 py-1 text-amber-800">
              Demanda = ventas de {{ SJ: 'San José', ZAC: 'Zacapa', PET: 'Petén', Z11: 'Zona 11' }[bodega]} (promedio móvil por
              bodega — nunca la global). Nivelación: «el que está de una semana sube a {objetivo} y el que está de dos
              sube a {objetivo}».
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="text-xs border-collapse min-w-full">
              <thead className="bg-slate-50">
                <tr>
                  <ThCol id="codigo">Código</ThCol>
                  <ThCol id="clave">Clave</ThCol>
                  <ThCol id="descripcion">Descripción</ThCol>
                  <ThCol id="regional.inv" align="right" pills={[bodega]} {...pastilla(bodega, 'regional.inv', apagadas, alternar)}>Inv. bodega</ThCol>
                  <ThCol id="regional.pxs" align="right">PxS (≤8d)</ThCol>
                  <ThCol id="regional.transito" align="right" pills={[bodega]} {...pastilla(bodega, 'regional.transito', apagadas, alternar)}>Tránsito</ThCol>
                  <ThCol id="regional.neto" align="right">Neto</ThCol>
                  <ThCol id="regional.prom" align="right">Prom. mensual</ThCol>
                  <ThCol id="escribirCantidad" align="right">Escribir Cantidad</ThCol>
                  <ThCol id="regional.ventaSem" align="right">Venta sem.</ThCol>
                  <ThCol id="regional.pedido" align="right">Pedido</ThCol>
                  <ThCol id="regional.nivel" align="right">Nivel (sem)</ThCol>
                  <ThCol id="regional.m3" align="right">m³</ThCol>
                  <ThCol id="mrp.poPct">% PO</ThCol>
                </tr>
              </thead>
              <tbody>
                {regional.rows.map((r) => (
                  <tr key={r.cod} className={`border-t border-slate-100 ${r.nivel < 2 ? 'bg-red-50' : 'hover:bg-slate-50'}`}>
                    <td className={`${TD} font-mono`}>{r.cod}</td>
                    <td className={TD}>{r.clave}</td>
                    <td className={`${TD} max-w-[240px] truncate`} title={r.desc}>{r.desc}</td>
                    <td className={TDR}>{qty(r.inv)}</td>
                    <td className={TDR}>{qty(r.psx)}</td>
                    <td className={TDR}>{qty(r.transito)}</td>
                    <td className={`${TDR} font-medium ${r.neto < 0 ? 'text-red-600' : ''}`}>{qty(r.neto)}</td>
                    <td className={`${TDR}${promTintado(r.cod) ? ' bg-red-50' : ''}`}>{qty(r.proyMensual)}</td>
                    <CeldaEscribirCantidad
                      valor={textoDe(r.cod)}
                      soloLectura={soloLectura}
                      onChange={(valor) => onCantidad(r.cod, valor)}
                      onBlur={(valor) => onCantidadBlur(r.cod, valor)}
                    />
                    <td className={TDR}>{qty(r.ventaSem)}</td>
                    <td className={`${TDR} font-semibold ${r.pedido > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                      {qty(r.pedido)}
                    </td>
                    <td className={TDR}>
                      {r.nivel === 999 ? '—' : r.nivel.toLocaleString('es-GT', { maximumFractionDigits: 2 })}
                    </td>
                    <td className={TDR}>{m3(r.m3)}</td>
                    <CeldaPo codigo={r.cod} porCodigo={orden?.porCodigo ?? null} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {bodega === 'SJ' && (
      <>
      <TiraPo orden={orden} />
      <PlanPanel payload={payload} mrpSorted={mrpSorted} flash={flash} onSaved={onSaved} soloLectura={soloLectura} />
      <div className="bg-white rounded-lg border border-slate-200 p-4">
      <div className="mb-2 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
        <span>
          Ordenado por nivel de inventario (menor cobertura = mayor prioridad). Inv. Disp. Bodega = San José + Patios −
          PxS (regla confirmada por Alexis).
        </span>
        <label className={`inline-flex items-center gap-1 ${agrupacion ? 'text-slate-700' : 'text-slate-400'}`}>
          {conRelleno ? (
            <>
              <input type="checkbox" checked={saltar} disabled={!agrupacion} onChange={(e) => setSaltar(e.target.checked)} />
              Saltar a cada furgón
            </>
          ) : (
            <>
              <input type="checkbox" checked={porFurgon} disabled={!agrupacion} onChange={(e) => setPorFurgon(e.target.checked)} />
              Agrupar por furgón
            </>
          )}
        </label>
      </div>
      <div className="overflow-x-auto">
        <table className="text-xs border-collapse min-w-full">
          <thead className="bg-slate-50">
            <tr>
              <ThCol id="mrp.puesto">#</ThCol>
              <ThCol id="mrp.furgon">Furgón</ThCol>
              <ThCol id="codigo">Código</ThCol>
              <ThCol id="clave">Clave</ThCol>
              <ThCol id="descripcion">Descripción</ThCol>
              <ThCol id="mrp.invDispBodega" align="right" pills={['SJ', 'PAT', '\u2212', 'PxS']} {...pastilla('SJ', 'mrp.invDispBodega', apagadas, alternar)}>Inv Disp Bodega</ThCol>
              <ThCol id="mrp.transito" align="right" pills={['SJ']} {...pastilla('SJ', 'mrp.transito', apagadas, alternar)}>Tránsito</ThCol>
              <th className="w-5 px-0" />
              <ThCol id="transitoNoConfirmado" align="right" pills={['SJ']} {...pastilla('SJ', 'transitoNoConfirmado', apagadas, alternar)}>Tránsito no conf.</ThCol>
              <th className="w-5 px-0" />
              <ThCol id="mrp.invNeto" align="right">Inv Neto</ThCol>
              <ThCol id="mrp.promMensual" align="right">Prom Mensual</ThCol>
              <ThCol id="escribirCantidad" align="right">Escribir Cantidad</ThCol>
              <ThCol id="mrp.ventaSem" align="right">Venta Sem.</ThCol>
              <ThCol id="mrp.pedido" align="right">Ped. Opt. Sem.</ThCol>
              <ThCol id="mrp.nivel" align="right">Nivel (sem)</ThCol>
              <ThCol id="mrp.prioridad">Prioridad</ThCol>
              <ThCol id="mrp.cajas" align="right">Cajas a Desp.</ThCol>
              <ThCol id="mrp.vol" align="right">Vol. m³</ThCol>
              <ThCol id="mrp.poPct">% PO</ThCol>
            </tr>
          </thead>
          <tbody>
            {(conRelleno
              ? filasProducto
              : (agrupacion
                ? (porFurgon ? agrupacion.grupo : agrupacion.plana)
                : mrpSorted.map((d) => ({ tipo: 'fila' as const, row: d, trozos: [] as TrozoFurgon[] })))
            ).map((item: FilaSalto<MrpDerived> | VistaFurgon<MrpDerived>, i) => {
              if (item.tipo === 'titulo') {
                return (
                  <tr key={`t-${i}`} className="border-t border-amber-200 bg-amber-50">
                    <td className="px-2 py-1.5 font-semibold text-amber-900" colSpan={20}>{item.texto}</td>
                  </tr>
                );
              }
              if (item.tipo === 'banda') {
                if (!('totalM3' in item)) {
                  return (
                    <tr key={`b-${item.no}`}>
                      <td className="border-t border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-500" colSpan={20}>
                        Empiezan en el furgón {item.no}
                      </td>
                    </tr>
                  );
                }
                return (
                  <tr key={`b-${item.no}-${i}`} className="border-t border-slate-300 bg-slate-100">
                    <td className="px-2 py-1.5 font-semibold text-slate-800" colSpan={20}>
                      Furgón {item.no}{item.dia ? ` · ${item.dia}` : ''}{item.dedicado ? ' · solo' : ''}
                      {' · '}{m3(item.totalM3)} m³ · {qty(item.totalCajas)} cajas
                    </td>
                  </tr>
                );
              }
              const d = item.row;
              const numeros = 'numeros' in item ? item.numeros : [];
              const trozos = 'trozos' in item ? item.trozos : [];
              return (
              <tr
                key={`${d.cod}-${i}`}
                className={`border-t border-slate-100 ${d.l < 2 ? 'bg-red-50' : 'hover:bg-slate-50'}`}
              >
                <td className={TDR}>{puesto.get(d.cod) ?? ''}</td>
                <td className={TD}>
                  {conRelleno ? (
                    numeros.length === 0 ? '' : (
                      <span className="inline-flex items-center gap-2">
                        <span>{textoDeFurgones(numeros)}</span>
                        <button
                          type="button"
                          className="font-medium text-emerald-700 hover:underline"
                          onClick={() => document.getElementById(`furgon-${numeros[0]}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                        >
                          Ver en los furgones
                        </button>
                      </span>
                    )
                  ) : (
                    trozos.length === 0
                      ? ''
                      : trozos.map((t) => `F${t.no} · ${qty(t.cajas)}${t.parcial ? ' · parcial' : ''}${t.dedicado ? ' · solo' : ''}`).join(' / ')
                  )}
                </td>
                <td className={`${TD} font-mono`}>{d.cod}</td>
                <td className={TD}>{d.clave}</td>
                <td className={`${TD} max-w-[240px] truncate`} title={d.descProv}>
                  {d.descProv}
                </td>
                <td className={`${TDR} ${d.f < 0 ? 'text-red-600' : ''}`}>{qty(d.f)}</td>
                <td className={TDR}>{qty(d.g)}</td>
                <CeldaInfoTransito titulo={`Tránsito confirmado · ${d.clave || d.cod}`} filas={filasTransitoConfirmado(payload.facturasPdf, d.cod, 'bodega-san-jose')} />
                <td className={TDR}>{d.gNoConfirmado ? qty(d.gNoConfirmado) : ''}</td>
                <CeldaInfoTransito titulo={`Tránsito no confirmado · ${d.clave || d.cod}`} filas={filasTransitoNoConfirmado(payload.transitoNoConfirmadoLineas ?? [], d.cod)} />
                <td className={`${TDR} font-medium ${d.h < 0 ? 'text-red-600' : ''}`}>{qty(d.h)}</td>
                <td className={`${TDR}${promTintado(d.cod) ? ' bg-red-50' : ''}`}>{qty(d.i)}</td>
                <CeldaEscribirCantidad
                  valor={textoDe(d.cod)}
                  soloLectura={soloLectura}
                  onChange={(valor) => onCantidad(d.cod, valor)}
                  onBlur={(valor) => onCantidadBlur(d.cod, valor)}
                />
                <td className={TDR}>{qty(d.j)}</td>
                <td className={`${TDR} font-semibold ${d.k > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>{qty(d.k)}</td>
                <td className={TDR}>{d.l === 999 ? '—' : d.l.toLocaleString('es-GT', { maximumFractionDigits: 2 })}</td>
                <td className={TD}>{prioridadChip(d.o)}</td>
                <td className={TDR}>{d.w === null ? '' : qty(d.w)}</td>
                <td className={TDR}>{d.x === null ? '' : m3(d.x)}</td>
                <CeldaPo codigo={d.cod} porCodigo={orden?.porCodigo ?? null} />
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      </div>
      {conRelleno && agrupacion && agrupacion.impresos.length > 0 && (
        <TablaFurgones
          impresos={agrupacion.impresos}
          cap={agrupacion.cap}
          frase={agrupacion.frase}
          guardada={agrupacion.guardada}
          claveDe={claveDe}
        />
      )}
      </>
      )}
    </>
  );
}

// ---------------------------------------------------------------- cumplimiento (C7)

/**
 * N14 — Conciliación factura PDF ↔ vendor bill de Odoo: enlaces vigentes con su
 * procedencia + cola de excepciones.
 *
 * La cola sólo trae lo que un humano tiene que resolver. Que una factura PDF no
 * tenga contraparte en Odoo NO es excepción: es el estado normal (el PDF llega
 * días antes que contabilidad).
 */
const MOTIVO_ETIQUETA: Record<Excepcion['motivo'], string> = {
  AMBIGUO: 'Ambigua',
  FECHA_DISCREPA: 'Fecha discrepa',
  LINEAS_DISCREPAN: 'Líneas discrepan',
  MONTO_DISCREPA: 'Monto discrepa',
};

function PanelConciliacion({
  mes, efectivos, persistidos, excepciones, odooSinPdf, soloLectura,
}: {
  mes: string;
  /** Sólo mira: sin «Ejecutar conciliación» ni decidir excepciones. */
  soloLectura: boolean;
  /** Salida del motor: los enlaces que YA están descontando del facturado. */
  efectivos: Enlace[];
  /** Filas de reyma_factura_match: el rastro auditable + los overrides. */
  persistidos: EnlaceFactura[];
  excepciones: Excepcion[];
  odooSinPdf: string[];
}) {
  const [msg, setMsg] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [abierto, setAbierto] = useState(false);
  const filaPersistida = new Map(persistidos.map((e) => [`${e.folioFiscal}|${e.odooFactura}`, e]));
  const rechazados = persistidos.filter((e) => e.estado === 'rechazado');
  // Enlaces que el motor está aplicando pero que todavía no tienen fila: el
  // número ya es correcto, lo que falta es dejar el rastro.
  const sinPersistir = efectivos.filter(
    (e) => !filaPersistida.has(`${e.folioFiscal}|${e.odooFactura}`),
  );

  const correr = async () => {
    setOcupado(true);
    const err = await postJson('/api/compras-internacionales/reyma/conciliacion', { accion: 'ejecutar', mes });
    setOcupado(false);
    setMsg(err ?? 'Conciliación ejecutada — recargá para ver los enlaces nuevos.');
  };
  const decidir = async (x: Excepcion, odooFactura: string, estado: 'confirmado' | 'rechazado') => {
    setOcupado(true);
    const err = await postJson('/api/compras-internacionales/reyma/conciliacion', {
      accion: 'decidir', mes, folioFiscal: x.folioFiscal, factura: x.factura, odooFactura, estado,
    });
    setOcupado(false);
    setMsg(err ?? `${x.factura} ${estado === 'confirmado' ? 'enlazada' : 'desligada'} de ${odooFactura} — recargá.`);
  };

  return (
    <div className="mb-3 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-slate-700">Conciliación PDF ↔ Odoo</b>
        <span>
          {efectivos.length} enlace{efectivos.length === 1 ? '' : 's'} aplicado{efectivos.length === 1 ? '' : 's'}
          {sinPersistir.length > 0 && (
            <span className="ml-1 rounded bg-slate-200 px-1">
              {sinPersistir.length} sin registrar
            </span>
          )}
          {rechazados.length > 0 && ` · ${rechazados.length} par${rechazados.length === 1 ? '' : 'es'} rechazado${rechazados.length === 1 ? '' : 's'} a mano`}
          {excepciones.length > 0 && (
            <span className="ml-1 rounded bg-amber-100 px-1 font-semibold text-amber-800">
              {excepciones.length} en cola
            </span>
          )}
          {odooSinPdf.length > 0 && ` · ${odooSinPdf.length} bill(s) de Odoo sin PDF`}
        </span>
        {!soloLectura && (
        <button
          type="button" onClick={correr} disabled={ocupado}
          className="rounded border border-slate-300 bg-white px-2 py-0.5 font-medium hover:bg-slate-100 disabled:opacity-50"
        >
          Ejecutar conciliación
        </button>
        )}
        <button
          type="button" onClick={() => setAbierto((v) => !v)}
          className="rounded border border-slate-300 bg-white px-2 py-0.5 hover:bg-slate-100"
        >
          {abierto ? 'Ocultar detalle' : 'Ver detalle'}
        </button>
        {msg && <span className="text-slate-700">{msg}</span>}
      </div>

      {abierto && (
        <div className="mt-2 space-y-3">
          {efectivos.length > 0 && (
            <div>
              <div className="mb-1 font-semibold text-slate-700">
                Enlaces aplicados (procedencia)
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-[11px]">
                  <thead className="text-slate-500">
                    <tr>
                      <ThCol id="conc.facturaPdf" className="text-slate-500">Factura PDF</ThCol>
                      <ThCol id="conc.bill" className="text-slate-500">Bill de Odoo</ThCol>
                      <ThCol id="conc.tier" className="text-slate-500">Tier</ThCol>
                      <ThCol id="conc.regla" className="text-slate-500">Regla</ThCol>
                      <ThCol id="conc.estado" className="text-slate-500">Estado</ThCol>
                      <ThCol id="conc.quien" className="text-slate-500">Quién / cuándo</ThCol>
                    </tr>
                  </thead>
                  <tbody>
                    {efectivos.map((e) => {
                      const fila = filaPersistida.get(`${e.folioFiscal}|${e.odooFactura}`);
                      return (
                        <tr key={`${e.folioFiscal}|${e.odooFactura}`} className="border-t border-slate-200">
                          <td className="px-2 py-1 font-mono">{e.factura}</td>
                          <td className="px-2 py-1 font-mono">{e.odooFactura}</td>
                          <td className="px-2 py-1 tabular-nums">{e.tier}</td>
                          <td className="px-2 py-1">{e.regla}</td>
                          <td className="px-2 py-1">
                            <span className={e.estado === 'confirmado'
                              ? 'rounded bg-emerald-100 px-1 font-semibold text-emerald-800'
                              : 'rounded bg-slate-200 px-1'}
                            >
                              {e.estado}
                            </span>
                          </td>
                          <td className="px-2 py-1 text-slate-500">
                            {fila
                              ? `${fila.autor} · ${fila.fecha.slice(0, 10)}`
                              : soloLectura
                                ? 'sin registrar — Compras Internacionales lo deja con «Ejecutar conciliación»'
                                : 'sin registrar — apretá «Ejecutar conciliación» para dejar el rastro'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {excepciones.length > 0 && (
            <div>
              <div className="mb-1 font-semibold text-slate-700">
                Cola de excepciones — necesitan una decisión humana
              </div>
              <div className="space-y-2">
                {excepciones.map((x) => (
                  <div key={x.folioFiscal} className="rounded border border-amber-200 bg-amber-50 px-2 py-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-amber-200 px-1 font-semibold text-amber-900">
                        {MOTIVO_ETIQUETA[x.motivo]}
                      </span>
                      <b className="font-mono">{x.factura}</b>
                      <span className="text-slate-600">{x.detalle}</span>
                    </div>
                    <table className="mt-1 min-w-full text-[11px]">
                      <thead className="text-slate-500">
                        <tr>
                          <ThCol id="conc.candidata" className="text-slate-500">Bill candidata</ThCol>
                          <ThCol id="conc.porque" className="text-slate-500">Por qué</ThCol>
                          <ThCol id="conc.totalPdf" className="text-slate-500">Total PDF</ThCol>
                          <ThCol id="conc.totalOdoo" className="text-slate-500">Total Odoo</ThCol>
                          <ThCol id="conc.fechaPdf" className="text-slate-500">Fecha PDF</ThCol>
                          <ThCol id="conc.fechaOdoo" className="text-slate-500">Fecha Odoo</ThCol>
                          <th className="px-2 py-0.5" />
                        </tr>
                      </thead>
                      <tbody>
                        {x.candidatos.map((c) => (
                          <tr key={c.odooFactura} className="border-t border-amber-200">
                            <td className="px-2 py-0.5 font-mono">{c.odooFactura}</td>
                            <td className="px-2 py-0.5">{c.regla}</td>
                            <td className="px-2 py-0.5 tabular-nums">${fmt(c.evidencia.totalPdf)}</td>
                            <td className="px-2 py-0.5 tabular-nums">${fmt(c.evidencia.totalOdoo)}</td>
                            <td className="px-2 py-0.5">{c.evidencia.fechaPdf}</td>
                            <td className="px-2 py-0.5">{c.evidencia.fechaOdoo ?? '—'}</td>
                            <td className="px-2 py-0.5">
                              {soloLectura ? <span className="text-slate-400">—</span> : (<>
                              <button
                                type="button" disabled={ocupado}
                                onClick={() => decidir(x, c.odooFactura, 'confirmado')}
                                className="mr-1 rounded border border-emerald-300 bg-white px-1.5 py-0.5 font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                              >
                                Es la misma
                              </button>
                              <button
                                type="button" disabled={ocupado}
                                onClick={() => decidir(x, c.odooFactura, 'rechazado')}
                                className="rounded border border-slate-300 bg-white px-1.5 py-0.5 hover:bg-slate-100 disabled:opacity-50"
                              >
                                No lo es
                              </button>
                              </>)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            </div>
          )}

          {odooSinPdf.length > 0 && (
            <div className="text-slate-600">
              <b className="text-slate-700">Bills de Odoo sin factura PDF:</b>{' '}
              <span className="font-mono">{odooSinPdf.join(', ')}</span> — puede ser que el PDF
              nunca llegó al grupo. No bloquea el conteo (esas bills ya suman por el lado Odoo).
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function TabCumplimiento({ payload, soloLectura }: { payload: ReymaVivoPayload; soloLectura: boolean }) {
  const orden = useOrdenSaldos(payload);
  const rowsByCod = useMemo(() => new Map(payload.rows.map((r) => [r.cod, r])), [payload.rows]);
  const datos = useMemo(() => {
    if (!orden) return null;
    const porProducto = orden.volumen.rows.map((r) => ({
      ...r,
      desc: rowsByCod.get(r.codigo)?.desc || rowsByCod.get(r.codigo)?.prodReyma
        || (r.codigo.startsWith('odoo:') ? '(producto fuera del alcance Reyma)' : ''),
      cat: rowsByCod.get(r.codigo)?.cat ?? '—',
    }));
    const cats = [...new Set(porProducto.map((p) => p.cat))].sort();
    const porCategoria = cats.map((cat) => {
      const ps = porProducto.filter((p) => p.cat === cat);
      const ped = ps.reduce((a, p) => a + p.pedido, 0);
      const fac = ps.reduce((a, p) => a + p.facturado, 0);
      const m3Pedido = ps.reduce((a, p) => a + p.m3Pedido, 0);
      const m3Facturado = ps.reduce((a, p) => a + p.m3Facturado, 0);
      return { cat, pedido: ped, facturado: fac, m3Pedido, m3Facturado, fill: ped > 0 ? fac / ped : 0 };
    });
    const pdfTotal = porProducto.reduce((a, p) => a + p.fuentePdf, 0);
    return { porProducto, porCategoria, pdfTotal };
  }, [orden, rowsByCod]);

  if (!orden || !datos) {
    return (
      <div className="bg-white rounded-lg border border-slate-200 p-4 text-sm text-slate-600">
        {mensajeSinPo()}
      </div>
    );
  }
  const { og, saldos, volumen, conciliacion } = orden;
  const saldoCajas = saldos.totales.pedido - saldos.totales.facturado;
  return (
    <div className="bg-white rounded-lg border border-slate-200 p-4">
      <h3 className="text-sm font-semibold text-slate-700 mb-1">
        Saldos y fill rate — orden global {og.poName} ({orden.mes}), tomada de Odoo
      </h3>
      <div className="mb-3 text-[11px] text-slate-500">
        Pedido = líneas de {og.poName} en Odoo (sincronizadas). Facturado = toda factura del mes:
        proveedor en Odoo, <b>factura PDF del correo</b> que Odoo todavía no tiene, y entrega directa.
        Cuando la misma factura aparece en Odoo, la versión Odoo gana. Notas de crédito restan.
        «El porcentaje de cumplimiento del fill rate que el proveedor tenga… en vivo» (Alexis).
      </div>
      {datos.pdfTotal > 0 && (
        <div className="mb-3 rounded border border-blue-200 bg-blue-50 px-3 py-2 text-[11px] text-blue-800">
          {fmt(datos.pdfTotal)} cajas del facturado provienen SOLO de facturas PDF aún no registradas en Odoo
          (marcadas <span className="rounded bg-blue-100 px-1 font-semibold">PDF</span> por producto).
          {saldos.supersededPdf.length > 0
            && ` · ${saldos.supersededPdf.length} facturas PDF ya registradas en Odoo (deduplicadas): ${saldos.supersededPdf.join(', ')}.`}
        </div>
      )}
      <PanelConciliacion
        mes={orden.mes}
        efectivos={conciliacion.enlaces}
        persistidos={payload.enlacesFactura}
        excepciones={conciliacion.excepciones}
        odooSinPdf={conciliacion.odooSinPdf}
        soloLectura={soloLectura}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-7">
        {[
          { l: 'Pedido (cajas)', v: fmt(saldos.totales.pedido), rojo: false },
          { l: 'Facturado (cajas)', v: fmt(saldos.totales.facturado), rojo: false },
          { l: 'Recibidas (cajas)', v: fmt(saldos.totales.recibidas), rojo: false },
          { l: 'Saldo (cajas)', v: fmt(saldoCajas), rojo: saldoCajas < 0 },
          { l: 'Pedido (m³)', v: `${m3(volumen.totales.m3Pedido)} m³`, rojo: false },
          { l: 'Facturado (m³)', v: `${m3(volumen.totales.m3Facturado)} m³`, rojo: false },
        ].map((k) => (
          <div key={k.l} className="rounded-lg border border-slate-200 px-3 py-2">
            <div className="text-[11px] text-slate-500">{k.l}</div>
            <div className={`text-lg font-bold tabular-nums ${k.rojo ? 'text-red-600' : 'text-slate-800'}`}>{k.v}</div>
          </div>
        ))}
        <div className="rounded-lg border border-slate-200 px-3 py-2">
          <div className="text-[11px] text-slate-500">Fill rate global</div>
          <div className="mt-1"><BarraFill fill={saldos.totales.fill} /></div>
        </div>
      </div>
      <NotaSinCubicaje codigos={volumen.totales.sinCubicaje} />
      <table className="text-xs border-collapse min-w-[480px] mb-4">
        <thead className="bg-slate-50">
          <tr>
            <ThCol id="categoria">Categoría</ThCol>
            <ThCol id="cumpl.catPedido" align="right">Pedido</ThCol>
            <ThCol id="cumpl.catFacturado" align="right">Facturado</ThCol>
            <ThCol id="cumpl.catM3Pedido" align="right">Pedido m³</ThCol>
            <ThCol id="cumpl.catM3Facturado" align="right">Facturado m³</ThCol>
            <ThCol id="cumpl.fill">Fill</ThCol>
          </tr>
        </thead>
        <tbody>
          {datos.porCategoria.map((c) => (
            <tr key={c.cat} className="border-t border-slate-100">
              <td className={TD}>{c.cat}</td>
              <td className={TDR}>{qty(c.pedido)}</td>
              <td className={TDR}>{qty(c.facturado)}</td>
              <td className={TDR}>{m3(c.m3Pedido)}</td>
              <td className={TDR}>{m3(c.m3Facturado)}</td>
              <td className={TD}><BarraFill fill={c.fill} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="overflow-x-auto">
        <table className="text-xs border-collapse min-w-full">
          <thead className="bg-slate-50">
            <tr>
              <ThCol id="codigo">Código</ThCol>
              <ThCol id="descripcion">Descripción</ThCol>
              <ThCol id="cumpl.pedido" align="right">Pedido</ThCol>
              <ThCol id="cumpl.facturado" align="right">Facturado</ThCol>
              <ThCol id="cumpl.recibidas" align="right">Recibidas</ThCol>
              <ThCol id="cumpl.saldo" align="right">Saldo</ThCol>
              <ThCol id="cumpl.m3Pedido" align="right">Pedido m³</ThCol>
              <ThCol id="cumpl.m3Facturado" align="right">Facturado m³</ThCol>
              <ThCol id="cumpl.fill">Fill</ThCol>
            </tr>
          </thead>
          <tbody>
            {[...datos.porProducto].sort((a, b) => a.fill - b.fill).map((p) => (
              <tr key={p.codigo} className="border-t border-slate-100 hover:bg-slate-50">
                <td className={`${TD} font-mono`}>{p.codigo}</td>
                <td className={`${TD} max-w-[280px] truncate`} title={p.desc}>{p.desc}</td>
                <td className={TDR}>{qty(p.pedido)}</td>
                <td className={TDR}>
                  {qty(p.facturado)}
                  {p.fuentePdf > 0 && (
                    <span
                      className="ml-1 rounded bg-blue-100 px-1 text-[10px] font-semibold text-blue-700"
                      title={`${fmt(p.fuentePdf)} cajas de facturas PDF aún no registradas en Odoo`}
                    >
                      PDF
                    </span>
                  )}
                </td>
                <td className={TDR}>{qty(p.recibidas)}</td>
                <td className={`${TDR} ${p.saldo < 0 ? 'text-red-600' : ''}`}>{qty(p.saldo)}</td>
                <td className={TDR}>{m3(p.m3Pedido)}</td>
                <td className={TDR}>{m3(p.m3Facturado)}</td>
                <td className={TD}><BarraFill fill={p.fill} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <FacturasEta payload={payload} />
      {saldos.fueraDePedido.length > 0 && (
        <div className="mt-3 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
          Facturado FUERA de {og.poName} ({saldos.fueraDePedido.length} productos):{' '}
          {saldos.fueraDePedido.map((x) => `${x.codigo} (${fmt(x.total)})`).join(' · ')} — p. ej. los excedentes
          del MRP semanal que la orden global no traía (el caso que Alexis ajusta en Odoo), o facturas de otra OC.
        </div>
      )}
    </div>
  );
}

/**
 * Lote 1 — facturas del proveedor con su ETA. Alexis: "a partir de esa factura
 * en PDF calculamos el ETA… son cuatro días hábiles" y "muchos me preguntan:
 * ¿y cuándo entra la bandeja esta 1052?".
 * La ETA manual gana sobre la calculada, y cuando difieren se muestran AMBAS —
 * la diferencia es un hallazgo para conversar, no algo que la app deba esconder.
 */
function FacturasEta({ payload }: { payload: ReymaVivoPayload }) {
  const filas = useMemo(() => {
    const porFactura = new Map<string, {
      factura: string; guia: string | null; destino: string | null;
      fecha: string | null; etaManual: string | null; cajas: number; lineas: number;
    }>();
    for (const f of payload.facturasPdf) {
      const e = porFactura.get(f.factura) ?? {
        factura: f.factura, guia: f.guia, destino: f.destino,
        fecha: f.fecha, etaManual: f.eta, cajas: 0, lineas: 0,
      };
      e.cajas += f.cantidad;
      e.lineas += 1;
      if (f.eta && !e.etaManual) e.etaManual = f.eta;
      porFactura.set(f.factura, e);
    }
    return [...porFactura.values()]
      .map((f) => ({
        ...f,
        eta: resolverEta({ fecha: f.fecha, destino: f.destino, eta: f.etaManual }, payload.etaConfig),
      }))
      .sort((a, b) => (b.fecha ?? '').localeCompare(a.fecha ?? ''));
  }, [payload.facturasPdf, payload.etaConfig]);

  if (!filas.length) return null;
  const cfg = payload.etaConfig;
  const resumenCfg = Object.entries(cfg.porDestino)
    .map(([d, n]) => `${d.replace('bodega-', '')}: ${n}`)
    .join(' · ') || `todas: ${cfg.default}`;

  return (
    <div className="mt-5">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">
        Facturas del proveedor y su ETA
      </h4>
      <div className="mb-2 text-[11px] text-slate-500">
        ETA = fecha de la factura + días hábiles del destino (sáb y dom no cuentan; feriados
        todavía no). Días hábiles configurados — <b>{resumenCfg}</b>. La ETA escrita a mano gana
        sobre la calculada; si difieren, se muestran las dos.
      </div>
      <div className="overflow-x-auto">
        <table className="text-xs border-collapse min-w-full">
          <thead className="bg-slate-50">
            <tr>
              <ThCol id="eta.factura">Factura</ThCol>
              <ThCol id="eta.guia">Guía</ThCol>
              <ThCol id="eta.destino">Destino</ThCol>
              <ThCol id="eta.fecha">Fecha factura</ThCol>
              <ThCol id="eta.eta">ETA</ThCol>
              <ThCol id="eta.cajas" align="right">Cajas</ThCol>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.factura} className="border-t border-slate-100 hover:bg-slate-50">
                <td className={`${TD} font-mono`}>{f.factura}</td>
                <td className={`${TD} text-slate-500`}>{f.guia ?? '—'}</td>
                <td className={TD}>
                  {(f.destino ?? '—').replace('bodega-', '')}
                  {f.destino === 'entrega-directa' && (
                    <span className="ml-1 rounded bg-slate-100 px-1 text-[10px] text-slate-600">directa</span>
                  )}
                </td>
                <td className={TD}>{f.fecha ?? '—'}</td>
                <td className={TD}>
                  {f.eta.fecha ? (
                    <>
                      <b>{f.eta.fecha}</b>
                      <span
                        className={`ml-1 rounded px-1 text-[10px] ${
                          f.eta.fuente === 'manual'
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                        title={f.eta.fuente === 'manual'
                          ? 'ETA declarada a mano (gana sobre la calculada)'
                          : `Calculada: ${f.fecha} + ${diasHabilesDe(f.destino, cfg)} días hábiles`}
                      >
                        {f.eta.fuente === 'manual' ? 'manual' : 'calculada'}
                      </span>
                      {f.eta.calculadaDistinta && (
                        <span
                          className="ml-1 text-amber-600"
                          title={`La calculada con la config actual daría ${f.eta.calculadaDistinta} — revisar los días hábiles de este destino`}
                        >
                          (calc. {f.eta.calculadaDistinta})
                        </span>
                      )}
                    </>
                  ) : '—'}
                </td>
                <td className={TDR}>{qty(f.cajas)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- plan panel

const DIAS_TODOS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];

/** Días del modelo, en orden de semana. Vacío si el modelo no los declaró. */
function diasMarcados(dias: string[] | null | undefined): string[] {
  if (!dias?.length) return [];
  const presentes = new Set(dias);
  return DIAS_TODOS.filter((d) => presentes.has(d));
}

function maxDeclarado(n: number | null | undefined): number | null {
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}

function proximoLunes(): string {
  const d = new Date();
  const add = ((8 - d.getDay()) % 7) || 7;
  const lunes = new Date(d.getFullYear(), d.getMonth(), d.getDate() + add);
  return `${lunes.getFullYear()}-${String(lunes.getMonth() + 1).padStart(2, '0')}-${String(lunes.getDate()).padStart(2, '0')}`;
}

function textoCapacidad(cap: number): string {
  return Number.isInteger(cap) ? fmt(cap) : m3(cap);
}

function BarraCarga({ real, impreso, cap }: { real: number; impreso: number; cap: number }) {
  const lleno = impreso >= cap - 0.001;
  const ancho = cap > 0 ? Math.min(100, (real / cap) * 100) : 0;
  return (
    <div className="h-2 w-24 overflow-hidden rounded bg-slate-200" title={lleno ? 'Lleno' : 'Hueco'}>
      <div className={`h-full ${lleno ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${ancho}%` }} />
    </div>
  );
}

function TablaFurgones({
  impresos,
  cap,
  frase,
  guardada,
  claveDe,
}: {
  impresos: FurgonImpreso[];
  cap: number;
  frase: string;
  guardada: boolean;
  claveDe: Map<string, string>;
}) {
  return (
    <section className="mt-4">
      <h2 className="text-sm font-semibold text-slate-800">Furgones</h2>
      <p className="mt-1 text-sm text-slate-700">
        {frase} {guardada ? 'Semana guardada.' : 'Vista previa.'}
      </p>
      <div className="mt-3 flex flex-col gap-3">
        {impresos.map((f) => (
          <section key={f.no} id={`furgon-${f.no}`} className="scroll-mt-6 rounded-lg border border-slate-200 bg-white">
            <h3 className="border-b border-slate-100 px-3 py-2 text-sm font-medium text-slate-800">
              Furgón {f.no}{f.dia ? ` · ${f.dia}` : ''}
            </h3>
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="text-left text-[11px] text-slate-500">
                  <th className="px-3 py-1.5 font-medium">Código</th>
                  <th className="px-3 py-1.5 font-medium">Clave</th>
                  <th className="px-3 py-1.5 text-right font-medium">Cajas en este furgón</th>
                  <th className="px-3 py-1.5 text-right font-medium">m³ en este furgón</th>
                  <th className="px-3 py-1.5 font-medium">Nota</th>
                </tr>
              </thead>
              <tbody>
                {f.piezas.map((p, i) => (
                  <tr key={`${f.no}-${p.codigo}-${p.relleno}-${i}`} className="border-t border-slate-100">
                    <td className="px-3 py-1 font-mono">{p.codigo}</td>
                    <td className="px-3 py-1">{claveDe.get(p.codigo) || p.codigo}</td>
                    <td className="px-3 py-1 text-right tabular-nums">{qty(p.cajas)}</td>
                    <td className="px-3 py-1 text-right tabular-nums">{m3(p.m3)}</td>
                    <td className="px-3 py-1 text-slate-600">{p.relleno ? 'relleno' : ''}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-200 font-medium text-slate-800">
                  <td className="px-3 py-2">Carga del furgón {f.no}</td>
                  <td className="px-3 py-2">
                    <BarraCarga real={f.m3Real} impreso={f.m3} cap={cap} />
                    {f.soloDe != null && (
                      <div className="mt-1 text-[11px] font-normal text-slate-500">furgón {f.no} de {f.soloDe}</div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{qty(f.cajas)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{m3(f.m3)} m³ de {textoCapacidad(cap)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </section>
        ))}
      </div>
    </section>
  );
}

function PlanPanel({
  payload,
  mrpSorted,
  flash,
  onSaved,
  soloLectura,
}: {
  payload: ReymaVivoPayload;
  mrpSorted: MrpDerived[];
  flash: (m: string) => void;
  onSaved: () => void;
  soloLectura: boolean;
}) {
  const dias = diasMarcados(payload.modelo?.diasDespacho);
  const maxPorDia = maxDeclarado(payload.modelo?.maxFurgonesDia);
  const [plan] = useState<PlanFurgon[] | null>(null);
  const [avisos] = useState<string[]>([]);
  const [cajasEdits, setCajasEdits] = useState<Record<string, number>>({});

  const cap = payload.config.capacidadM3;
  const efectivo = (f: PlanFurgon, li: number) =>
    cajasEdits[`${f.no}|${li}`] ?? f.lineas[li].cajas;
  const totalM3 = (f: PlanFurgon) =>
    f.lineas.reduce((a, l, i) => a + efectivo(f, i) * l.cubicaje, 0);
  const vanM3 = mrpSorted.reduce(
    (sum, d) => sum + (d.o.startsWith('CRITICO') && d.x != null && Number.isFinite(d.x) ? d.x : 0),
    0,
  );

  return (
    <div className="bg-white rounded-lg border border-slate-200 p-4 mb-4">
      <div className="mb-3 flex items-start gap-4">
        <div className="min-w-0 flex-1">
      <h3 className="text-sm font-semibold text-slate-700 mb-2 flex items-center gap-2">
        <Truck className="h-4 w-4 shrink-0" /> Plan semanal de despacho ({capacidadUsable(cap) ? `furgón de ${cap} m³` : 'capacidad de furgón sin definir'})
      </h3>
      <div className="flex flex-wrap items-center gap-3 text-xs mb-3">
        <Link
          href="/compras-internacionales/reyma-vivo/semana"
          className="rounded bg-emerald-600 px-3 py-1 font-medium text-white hover:bg-emerald-700"
        >
          Abrir la semana
        </Link>
        {plan && !soloLectura && (
          <button
            onClick={async () => {
              const payloadPlan = {
                dias: dias.map((dia) => ({
                  dia,
                  furgones: plan
                    .filter((f) => f.dia === dia)
                    .map((f) => ({
                      no: f.no,
                      lineas: f.lineas.map((l, i) => ({ codigo: l.cod, cajas: efectivo(f, i) })),
                    })),
                })),
                sinDia: plan
                  .filter((f) => f.dia === null)
                  .map((f) => ({
                    no: f.no,
                    lineas: f.lineas.map((l, i) => ({ codigo: l.cod, cajas: efectivo(f, i) })),
                  })),
              };
              const e = await postJson('/api/compras-internacionales/reyma/plan', {
                semana: proximoLunes(),
                payload: payloadPlan,
              });
              if (!e) onSaved();
              flash(e ? `Error al guardar plan: ${e}` : `Plan de la semana del ${proximoLunes()} guardado ✓`);
            }}
            className="inline-flex items-center gap-1 rounded border border-emerald-500 bg-emerald-50 px-3 py-1 font-medium text-emerald-800 hover:bg-emerald-100"
          >
            <Save className="h-3 w-3" /> Guardar plan
          </button>
        )}
        {plan && (
          <button
            onClick={() => {
              // C6: documento EXTERNO para el proveedor — "un PDF o algo… la guía
              // para no dejar al proveedor a que despache lo que quiera" (Alexis).
              // Nunca entra a Odoo; se descuenta de la orden global vía factura.
              let cuerpo =
                `<h1>PEDIDO SEMANAL DE DESPACHO — LÍNEA REYMA</h1>` +
                `<div class="meta">PLASTICENTRO S.A. · Atención: Iván / Viridiana · ` +
                `Semana del ${esc(proximoLunes())} · Capacidad por furgón: ${capacidadUsable(cap) ? `${cap} m³` : 'sin definir'} · ` +
                `Asociado al pedido mensual vigente${payload.ultimoPedido ? ` (${esc(payload.ultimoPedido.mes.slice(0, 7))})` : ''}</div>`;
              const dias = [...new Set(plan.map((f) => f.dia ?? 'SIN DÍA'))];
              for (const dia of dias) {
                cuerpo += `<h2>${esc(dia)}</h2>`;
                for (const f of plan.filter((x) => (x.dia ?? 'SIN DÍA') === dia)) {
                  const tm3 = f.lineas.reduce((a, l, i) => a + efectivo(f, i) * l.cubicaje, 0);
                  cuerpo += `<table><thead><tr><th colspan="3">Furgón ${f.no}${f.dedicado ? ' — dedicado' : ''}</th></tr>` +
                    '<tr><th>Clave proveedor</th><th>Descripción</th><th class="n">Cajas</th></tr></thead><tbody>';
                  f.lineas.forEach((l, i) => {
                    cuerpo += `<tr><td>${esc(l.clave || l.cod)}</td><td>${esc(l.desc)}</td><td class="n">${fmt(efectivo(f, i))}</td></tr>`;
                  });
                  cuerpo += `<tr class="sub"><td colspan="2">Total furgón ${f.no} — ${m3(tm3)} m³</td>` +
                    `<td class="n">${fmt(f.lineas.reduce((a, _l, i) => a + efectivo(f, i), 0))}</td></tr></tbody></table>`;
                }
              }
              cuerpo += '<div class="nota">Si algún producto no está disponible de fábrica, completar el furgón con los ' +
                'comodines autorizados: <b>VT8XN</b> (vaso térmico 8) o <b>VT10XN</b> (vaso térmico 10), y enviar el ' +
                'producto pendiente en el siguiente despacho del furgón completo.</div>';
              const err = abrirImpresion(`Pedido semanal Reyma — semana del ${proximoLunes()}`, cuerpo);
              if (err) flash(err);
            }}
            className="rounded border border-slate-400 bg-slate-50 px-3 py-1 font-medium text-slate-700 hover:bg-slate-100"
          >
            Hoja del proveedor (PDF)
          </button>
        )}
        {payload.ultimoPlan && (
          <span className="text-[11px] text-slate-500">
            Último guardado: semana del {payload.ultimoPlan.semana} por {payload.ultimoPlan.autor} (
            {new Date(payload.ultimoPlan.fecha).toLocaleDateString('es-GT')})
          </span>
        )}
      </div>
      {!plan && (
        <div className="text-[11px] text-slate-500">
          {capacidadUsable(cap)
            ? `La semana se arma en su propia página, con la capacidad de ${cap} m³ y el mismo packer.`
            : `El plan no se arma: ${payload.modelo?.nombre ?? 'este modelo'} no tiene capacidad de furgón cargada.`}
        </div>
      )}
        </div>
        <div className="shrink-0 rounded border border-slate-200 px-3 py-2 text-right">
          <div className="text-[11px] font-medium text-slate-500">Van:</div>
          <div className="text-base font-semibold tabular-nums text-slate-800">{m3(vanM3)} m³</div>
        </div>
      </div>
      {!capacidadUsable(cap) && (
        <div className="mb-2 flex items-start gap-1.5 rounded border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-800">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {payload.modelo?.nombre ?? 'Este modelo'} no tiene capacidad de furgón. El plan queda detenido hasta
          cargarla en modelo_proveedor.
        </div>
      )}
      {dias.length === 0 && (
        <div className="mb-2 flex items-start gap-1.5 rounded border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-800">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Días de despacho sin definir. Marca al menos un día para poder armar el plan.
        </div>
      )}
      {maxPorDia == null && (
        <div className="mb-2 flex items-start gap-1.5 rounded border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-800">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Máximo de furgones por día sin definir.
        </div>
      )}
      {avisos.map((a) => (
        <div key={a} className="mb-2 flex items-start gap-1.5 rounded border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-800">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {a}
        </div>
      ))}
      {plan && (
        <div className="grid gap-3 lg:grid-cols-3">
          {plan.map((f) => {
            const tm3 = totalM3(f);
            return (
              <div key={f.no} className="rounded border border-slate-200">
                <div className={`border-b px-3 py-1.5 text-xs font-semibold ${f.dia ? 'bg-slate-50 text-slate-700' : 'bg-amber-50 text-amber-800'}`}>
                  Furgón {f.no} — {f.dia ?? 'SIN DÍA (cupo excedido)'}
                  {f.dedicado ? ' · dedicado' : ''}
                </div>
                <table className="w-full text-xs border-collapse">
                  <tbody>
                    {f.lineas.map((l, i) => (
                      <tr key={`${l.cod}-${i}`} className="border-t border-slate-100">
                        <td className={`${TD} font-mono`}>{l.cod}</td>
                        <td className={`${TD} max-w-[140px] truncate`} title={l.desc}>{l.clave}</td>
                        <td className={TDR}>
                          <input
                            type="number"
                            min={0}
                            value={efectivo(f, i)}
                            onChange={(e) =>
                              setCajasEdits({ ...cajasEdits, [`${f.no}|${i}`]: Math.max(0, Number(e.target.value) || 0) })
                            }
                            className="w-16 rounded border border-yellow-300 bg-yellow-50 px-1 py-0.5 text-right tabular-nums"
                            title="Editable — 'yo puedo quitar productos y subir cantidades' (Alexis)"
                          />
                        </td>
                        <td className={TDR}>{m3(efectivo(f, i) * l.cubicaje)}</td>
                      </tr>
                    ))}
                    <tr className="border-t border-slate-300 bg-slate-50 font-semibold">
                      <td className={TD} colSpan={2}>Total</td>
                      <td className={TDR}>{qty(f.lineas.reduce((a, _l, i) => a + efectivo(f, i), 0))}</td>
                      <td className={`${TDR} ${capacidadUsable(cap) && tm3 > cap ? 'text-red-600' : ''}`}>
                        {m3(tm3)}{capacidadUsable(cap) ? ` (${xround((tm3 / cap) * 100, 1)}%)` : ''}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- pedido mensual (C5)

interface PedidoLinea {
  codigo: string;
  clave: string;
  desc: string;
  cat: string;
  cajas: number;
  precio: number;
  cub: number;
}

function mesSiguiente(): string {
  const d = new Date();
  const n = new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 1));
  return `${n.getUTCFullYear()}-${String(n.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

const MESES_ES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO',
  'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];

function lineasDesdeOptimo(computed: Computed): PedidoLinea[] {
  return computed.der
    .filter(({ d }) => d.u > 0)
    .map(({ row: r, d }) => ({
      codigo: r.cod,
      clave: r.clave,
      desc: r.desc || r.prodReyma,
      cat: r.cat,
      cajas: d.u,
      precio: r.precio,
      cub: r.cub,
    }))
    .sort((a, b) => (a.cat === b.cat ? a.codigo.localeCompare(b.codigo) : a.cat.localeCompare(b.cat)));
}

/** Cajas (and the price copied with them) from the saved payload. Catalog fields stay on the product. */
function lineasDesdeGuardado(payload: unknown, rows: VivoRow[]): PedidoLinea[] {
  const porCodigo = new Map(rows.map((r) => [r.cod, r]));
  const crudo = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? (payload as { lineas?: unknown }).lineas
    : null;
  if (!Array.isArray(crudo)) return [];
  const out: PedidoLinea[] = [];
  for (const item of crudo) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as { codigo?: unknown; cajas?: unknown; precio?: unknown };
    if (typeof rec.codigo !== 'string' || rec.codigo === '') continue;
    const row = porCodigo.get(rec.codigo);
    const cajas = Number(rec.cajas);
    const precio = Number(rec.precio);
    out.push({
      codigo: rec.codigo,
      clave: row?.clave ?? '',
      desc: row ? (row.desc || row.prodReyma) : '',
      cat: row?.cat ?? '',
      cajas: Number.isFinite(cajas) ? cajas : 0,
      precio: Number.isFinite(precio) ? precio : (row?.precio ?? 0),
      cub: row?.cub ?? 0,
    });
  }
  return out;
}

function payloadPedido(ls: PedidoLinea[]) {
  return { lineas: ls.map((l) => ({ codigo: l.codigo, cajas: l.cajas, precio: l.precio })) };
}

function TabPedido({
  modelo,
  payload,
  computed,
  flash,
  onSaved,
  soloLectura,
}: {
  modelo: string;
  payload: ReymaVivoPayload;
  computed: Computed;
  flash: (m: string) => void;
  onSaved: () => void;
  soloLectura: boolean;
}) {
  const [mes, setMes] = useState<string>(mesSiguiente());
  const [lineas, setLineas] = useState<PedidoLinea[] | null>(null);
  const rowsRef = useRef(payload.rows);
  rowsRef.current = payload.rows;
  const computedRef = useRef(computed);
  computedRef.current = computed;
  const trabajos = useRef<Array<{
    mes: string;
    lineas: PedidoLinea[];
    esperan: Array<(error: string | null) => void>;
  }>>([]);
  const escribiendo = useRef(false);
  // A click that changes the lines invalidates a load still in flight, so the
  // response cannot put Pedido óptimo back on top of what is now on screen.
  const carga = useRef(0);
  // Reyma writes each on-screen Cajas change immediately. The queue keeps inserts in order
  // and folds keystrokes for the same month into the latest snapshot.
  const escribirPedido = useCallback((mesActual: string, ls: PedidoLinea[]): Promise<string | null> => {
    const copia = ls.map((l) => ({ ...l }));
    return new Promise((resolve) => {
      const cola = trabajos.current;
      const ultimo = cola[cola.length - 1];
      if (ultimo && ultimo.mes === mesActual) {
        ultimo.lineas = copia;
        ultimo.esperan.push(resolve);
      } else {
        cola.push({ mes: mesActual, lineas: copia, esperan: [resolve] });
      }
      void drenar();
    });

    async function drenar() {
      if (escribiendo.current) return;
      escribiendo.current = true;
      try {
        while (trabajos.current.length > 0) {
          const job = trabajos.current.shift();
          if (!job) break;
          const error = await postJson('/api/compras-internacionales/reyma/pedido', {
            mes: job.mes,
            payload: payloadPedido(job.lineas),
          });
          for (const done of job.esperan) done(error);
        }
      } finally {
        escribiendo.current = false;
        if (trabajos.current.length > 0) void drenar();
      }
    }
  }, []);

  const persistirReyma = useCallback((mesActual: string, ls: PedidoLinea[]) => {
    if (modelo !== 'reyma' || soloLectura) return;
    void escribirPedido(mesActual, ls).then((error) => {
      if (error) flash(`Error: ${error}`);
    });
  }, [modelo, soloLectura, escribirPedido, flash]);

  useEffect(() => {
    if (modelo !== 'reyma') return;
    if (!/^\d{4}-\d{2}-01$/.test(mes)) return;
    const id = ++carga.current;
    let cancel = false;
    setLineas(null);
    (async () => {
      try {
        const r = await fetch(`/api/compras-internacionales/reyma/pedido?mes=${encodeURIComponent(mes)}`);
        const body = (await r.json().catch(() => ({}))) as {
          error?: string;
          pedido?: { payload: unknown } | null;
        };
        if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
        if (cancel || id !== carga.current) return;
        if (body.pedido) {
          setLineas(lineasDesdeGuardado(body.pedido.payload, rowsRef.current));
          return;
        }
        const ls = lineasDesdeOptimo(computedRef.current);
        if (cancel || id !== carga.current) return;
        setLineas(ls);
        if (!soloLectura) {
          const error = await escribirPedido(mes, ls);
          if (!cancel && id === carga.current && error) flash(`Error: ${error}`);
        }
      } catch (e) {
        if (!cancel && id === carga.current) {
          flash(e instanceof Error ? e.message : 'No se pudo leer el pedido guardado');
        }
      }
    })();
    return () => { cancel = true };
  }, [mes, modelo, soloLectura, escribirPedido, flash]);

  const generar = () => {
    carga.current += 1;
    const ls = lineasDesdeOptimo(computed);
    setLineas(ls);
    persistirReyma(mes, ls);
  };

  const totales = useMemo(() => {
    if (!lineas) return null;
    const cajas = lineas.reduce((a, l) => a + l.cajas, 0);
    const usd = lineas.reduce((a, l) => a + l.cajas * l.precio, 0);
    const vol = lineas.reduce((a, l) => a + l.cajas * l.cub, 0);
    const capPedido = payload.config.capacidadM3;
    return {
      cajas,
      usd,
      vol,
      furgones: capacidadUsable(capPedido) ? Math.ceil(vol / capPedido) : null,
    };
  }, [lineas, payload.config.capacidadM3]);

  const imprimir = () => {
    if (!lineas || !totales) return;
    const [y, m] = mes.split('-');
    const nombreMes = `${MESES_ES[Number(m) - 1]} ${y}`;
    let cuerpo =
      `<h1>ORDEN DE COMPRA — PLASTICOS ADHERIBLES DEL BAJÍO S.A. DE C.V. (GRUPO REYMA)</h1>` +
      `<div class="meta">PLASTICENTRO SOCIEDAD ANÓNIMA · Atención: Iván / Viridiana · ` +
      `Pedido de ${esc(nombreMes)} · Condición: EXW — Hidalgo, México · Moneda: USD · ` +
      `Generado desde el modelo en vivo el ${new Date().toLocaleDateString('es-GT')}</div>`;
    const cats = [...new Set(lineas.map((l) => l.cat))];
    let num = 0;
    cuerpo += '<table><thead><tr><th>#</th><th>Clave proveedor</th><th>Descripción</th>' +
      '<th class="n">Cajas</th><th class="n">Precio unit USD</th><th class="n">Total USD</th></tr></thead><tbody>';
    for (const cat of cats) {
      const ls = lineas.filter((l) => l.cat === cat);
      cuerpo += `<tr class="sub"><td colspan="6">${esc(cat)}</td></tr>`;
      for (const l of ls) {
        num += 1;
        cuerpo += `<tr><td>${num}</td><td>${esc(l.clave || l.codigo)}</td><td>${esc(l.desc)}</td>` +
          `<td class="n">${fmt(l.cajas)}</td><td class="n">${fmt(l.precio, 2)}</td>` +
          `<td class="n">${fmt(l.cajas * l.precio, 2)}</td></tr>`;
      }
      cuerpo += `<tr class="sub"><td colspan="3">SUBTOTAL ${esc(cat)}</td>` +
        `<td class="n">${fmt(ls.reduce((a, l) => a + l.cajas, 0))}</td><td></td>` +
        `<td class="n">${fmt(ls.reduce((a, l) => a + l.cajas * l.precio, 0), 2)}</td></tr>`;
    }
    const furgonTxt = totales.furgones == null
      ? `${m3(totales.vol)} m³, capacidad de furgón sin definir`
      : `${fmt(totales.furgones)} furgones estimados (${m3(totales.vol)} m³)`;
    cuerpo += `<tr class="sub"><td colspan="3">TOTAL GENERAL — ${furgonTxt}</td>` +
      `<td class="n">${fmt(totales.cajas)}</td><td></td><td class="n">${fmt(totales.usd, 2)}</td></tr>`;
    cuerpo += '</tbody></table>';
    const err = abrirImpresion(`Pedido Reyma ${nombreMes}`, cuerpo);
    if (err) flash(err);
  };

  return (
    <div className="bg-white rounded-lg border border-slate-200 p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold text-slate-700">Pedido mensual (orden global)</span>
        <span className="text-slate-600">Mes:</span>
        <input
          type="month"
          value={mes.slice(0, 7)}
          onChange={(e) => setMes(`${e.target.value}-01`)}
          className="rounded border border-slate-300 px-1 py-0.5"
        />
        <button onClick={generar} className="rounded bg-emerald-600 px-3 py-1 font-medium text-white hover:bg-emerald-700">
          Generar desde el Modelo
        </button>
        {lineas && (
          <>
            {!soloLectura && (
            <button
              onClick={async () => {
                const e = modelo === 'reyma'
                  ? await escribirPedido(mes, lineas)
                  : await postJson('/api/compras-internacionales/reyma/pedido', {
                    mes,
                    payload: payloadPedido(lineas),
                  });
                if (!e) onSaved();
                flash(e ? `Error: ${e}` : `Pedido de ${mes.slice(0, 7)} guardado ✓`);
              }}
              className="inline-flex items-center gap-1 rounded border border-emerald-500 bg-emerald-50 px-3 py-1 font-medium text-emerald-800 hover:bg-emerald-100"
            >
              <Save className="h-3 w-3" /> Guardar pedido
            </button>
            )}
            <button onClick={imprimir} className="rounded border border-slate-400 bg-slate-50 px-3 py-1 font-medium text-slate-700 hover:bg-slate-100">
              Imprimir / PDF
            </button>
          </>
        )}
        {payload.ultimoPedido && (
          <span className="text-[11px] text-slate-500">
            Último guardado: {payload.ultimoPedido.mes.slice(0, 7)} por {payload.ultimoPedido.autor} (
            {new Date(payload.ultimoPedido.fecha).toLocaleDateString('es-GT')})
          </span>
        )}
      </div>
      {!lineas && (
        <div className="text-[11px] text-slate-500">
          Genera la orden global desde el pedido óptimo del Modelo (productos con pedido &gt; 0). Las cajas quedan
          editables antes de guardar/imprimir — «que sean editables y pueda yo tal vez solo cambiar un valor X»
          (Alexis). Los precios se toman del precio vigente (editable en la pestaña Modelo).
        </div>
      )}
      {lineas && totales && (
        <>
          <div className="mb-2 flex flex-wrap gap-2 text-[11px]">
            <span className="rounded bg-slate-100 px-2 py-1">{fmt(totales.cajas)} cajas</span>
            <span className="rounded bg-slate-100 px-2 py-1">USD {fmt(totales.usd, 2)}</span>
            <span className="rounded bg-slate-100 px-2 py-1">
              {totales.furgones == null
                ? `${m3(totales.vol)} m³ · capacidad de furgón sin definir`
                : `${m3(totales.vol)} m³ ≈ ${fmt(totales.furgones)} furgones`}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="text-xs border-collapse min-w-full">
              <thead className="bg-slate-50">
                <tr>
                  <ThCol id="codigo">Código</ThCol>
                  <ThCol id="clave">Clave</ThCol>
                  <ThCol id="descripcion">Descripción</ThCol>
                  <ThCol id="categoria">Categoría</ThCol>
                  <ThCol id="pedido.cajas" align="right">Cajas</ThCol>
                  <ThCol id="pedido.precio" align="right">Precio USD</ThCol>
                  <ThCol id="pedido.total" align="right">Total USD</ThCol>
                  <ThCol id="pedido.m3" align="right">m³</ThCol>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lineas.map((l, i) => (
                  <tr key={l.codigo} className="border-t border-slate-100">
                    <td className={`${TD} font-mono`}>{l.codigo}</td>
                    <td className={TD}>{l.clave}</td>
                    <td className={`${TD} max-w-[280px] truncate`} title={l.desc}>{l.desc}</td>
                    <td className={TD}>{l.cat}</td>
                    <td className={TDR}>
                      <input
                        type="number"
                        min={0}
                        value={l.cajas}
                        onChange={(e) => {
                          const v = Math.max(0, Number(e.target.value) || 0);
                          const next = lineas.map((x, j) => (j === i ? { ...x, cajas: v } : x));
                          carga.current += 1;
                          setLineas(next);
                          persistirReyma(mes, next);
                        }}
                        className="w-20 rounded border border-yellow-300 bg-yellow-50 px-1 py-0.5 text-right tabular-nums"
                      />
                    </td>
                    <td className={TDR}>{fmt(l.precio, 2)}</td>
                    <td className={TDR}>{fmt(l.cajas * l.precio, 2)}</td>
                    <td className={TDR}>{m3(l.cajas * l.cub)}</td>
                    <td className={TD}>
                      <button
                        onClick={() => {
                          const next = lineas.filter((_x, j) => j !== i);
                          carga.current += 1;
                          setLineas(next);
                          persistirReyma(mes, next);
                        }}
                        className="text-slate-400 hover:text-red-600"
                        title="Quitar producto del pedido («yo pueda quitar productos»)"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- NC tab

function TabNc({
  payload,
  flash,
  onSaved,
  soloLectura,
}: {
  payload: ReymaVivoPayload;
  flash: (m: string) => void;
  onSaved: () => void;
  soloLectura: boolean;
}) {
  const [tarifa, setTarifa] = useState<number>(payload.ncConfig.tarifaUsd);
  const [hasta, setHasta] = useState<string>(payload.ncConfig.vigenteHasta ?? '');
  const [nota, setNota] = useState<string>('');
  const [mes, setMes] = useState<string>(() => new Date().toISOString().slice(0, 7));

  const rowsByCod = useMemo(() => new Map(payload.rows.map((r) => [r.cod, r])), [payload.rows]);
  const duroport = useMemo(() => {
    const ncSet = new Set(payload.config.ncCodigos);
    const acc = new Map<string, { cajas: number; desc: string; facturas: Set<string> }>();
    for (const f of payload.facturas) {
      if (!f.fecha || !f.fecha.startsWith(mes)) continue;
      const row = rowsByCod.get(f.codigo);
      if (!row || !ncSet.has(f.codigo)) continue;
      const sign = f.tipo === 'nota_credito' ? -1 : 1;
      const cur = acc.get(f.codigo) ?? { cajas: 0, desc: row.desc || row.prodReyma, facturas: new Set<string>() };
      cur.cajas += sign * f.cantidad;
      cur.facturas.add(f.factura);
      acc.set(f.codigo, cur);
    }
    return [...acc.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [payload.facturas, payload.config.ncCodigos, rowsByCod, mes]);
  const totalCajas = duroport.reduce((a, [, v]) => a + v.cajas, 0);

  const desviaciones = useMemo(() => {
    const out: Array<{ factura: string; fecha: string | null; codigo: string; precio: number; base: number; rel: number }> = [];
    for (const f of payload.facturas) {
      if (f.tipo !== 'factura') continue;
      const base = rowsByCod.get(f.codigo)?.precio ?? 0;
      if (base > 0) {
        const rel = (f.precioUnit - base) / base;
        if (Math.abs(rel) > 0.01) out.push({ factura: f.factura, fecha: f.fecha, codigo: f.codigo, precio: f.precioUnit, base, rel });
      }
    }
    return out.sort((a, b) => Math.abs(b.rel) - Math.abs(a.rel)).slice(0, 40);
  }, [payload.facturas, rowsByCod]);

  return (
    <>
      <div className="bg-white rounded-lg border border-slate-200 p-4 mb-4">
        <h3 className="text-sm font-semibold text-slate-700 mb-2">
          Nota de crédito Vasos de Duroport — control vivo (facturado × tarifa)
        </h3>
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
          {!soloLectura && (<>
          <span className="text-slate-600">Tarifa USD/caja:</span>
          <input
            type="number" step="0.01" min={0} value={tarifa}
            onChange={(e) => setTarifa(Number(e.target.value) || 0)}
            className="w-20 rounded border border-yellow-300 bg-yellow-50 px-1 py-0.5 text-right tabular-nums"
          />
          <span className="text-slate-600">Promo vigente hasta:</span>
          <input
            type="date" value={hasta} onChange={(e) => setHasta(e.target.value)}
            className="rounded border border-yellow-300 bg-yellow-50 px-1 py-0.5"
            title="'le ingresamos la fecha en que se termina y se terminó' (Alexis)"
          />
          <input
            type="text" placeholder="nota (opcional)" value={nota} onChange={(e) => setNota(e.target.value)}
            className="w-56 rounded border border-slate-300 px-2 py-0.5"
          />
          <button
            onClick={async () => {
              const e = await postJson('/api/compras-internacionales/reyma/nc-config', {
                tarifaUsd: tarifa, vigenteHasta: hasta || null, nota: nota || undefined,
              });
              if (!e) onSaved();
              flash(e ? `Error: ${e}` : 'Configuración NC guardada ✓');
            }}
            className="inline-flex items-center gap-1 rounded border border-emerald-500 bg-emerald-50 px-3 py-1 font-medium text-emerald-800 hover:bg-emerald-100"
          >
            <Save className="h-3 w-3" /> Guardar
          </button>
          </>)}
          <span className="text-[11px] text-slate-500">
            Vigente: {payload.ncConfig.tarifaUsd} USD/caja
            {payload.ncConfig.vigenteHasta ? ` hasta ${payload.ncConfig.vigenteHasta}` : ' (sin fecha de fin anunciada)'} ·{' '}
            {payload.ncConfig.autor}
          </span>
        </div>
        <div className="mb-2 flex items-center gap-2 text-xs">
          <span className="text-slate-600">Mes (por fecha de factura — el corte es por despacho):</span>
          <input type="month" value={mes} onChange={(e) => setMes(e.target.value)} className="rounded border border-slate-300 px-1 py-0.5" />
        </div>
        <table className="text-xs border-collapse min-w-[560px]">
          <thead className="bg-slate-50">
            <tr>
              <ThCol id="codigo">Código</ThCol>
              <ThCol id="descripcion">Descripción</ThCol>
              <ThCol id="nc.cajas" align="right">Cajas facturadas</ThCol>
              <ThCol id="nc.usd" align="right">NC USD</ThCol>
              <ThCol id="nc.facturas">Facturas</ThCol>
            </tr>
          </thead>
          <tbody>
            {duroport.map(([cod, v]) => (
              <tr key={cod} className="border-t border-slate-100">
                <td className={`${TD} font-mono`}>{cod}</td>
                <td className={`${TD} max-w-[280px] truncate`} title={v.desc}>{v.desc}</td>
                <td className={TDR}>{qty(v.cajas)}</td>
                <td className={`${TDR} font-medium`}>{fmt(xround(v.cajas * tarifa, 2), 2)}</td>
                <td className={`${TD} text-[10px] text-slate-500`}>{v.facturas.size}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-slate-300 bg-slate-100 font-bold">
              <td className={TD} colSpan={2}>TOTAL {mes}</td>
              <td className={TDR}>{qty(totalCajas)}</td>
              <td className={TDR}>{fmt(xround(totalCajas * tarifa, 2), 2)}</td>
              <td />
            </tr>
          </tbody>
        </table>
        <div className="mt-2 text-[11px] text-slate-500">
          Contraprueba contra la NC del proveedor al cierre de mes. La OC en Odoo ya va a precio neto (factura −
          tarifa); este control no toca contabilidad.
        </div>
      </div>

      <div className="bg-white rounded-lg border border-slate-200 p-4">
        <h3 className="text-sm font-semibold text-slate-700 mb-2">
          Verificación de precios — factura vs precio vigente ({desviaciones.length} desviaciones &gt;1%)
        </h3>
        <div className="mb-2 text-[11px] text-slate-500">
          «Si no hay nada anunciado, eso no se paga» — anunciado ⇒ se actualiza el precio vigente del producto.
          Algunas facturas traen precios prorrateados/convertidos; revisar antes de reclamar.
        </div>
        <div className="overflow-x-auto">
          <table className="text-xs border-collapse min-w-[560px]">
            <thead className="bg-slate-50">
              <tr>
                <ThCol id="precio.factura">Factura</ThCol>
                <ThCol id="precio.fecha">Fecha</ThCol>
                <ThCol id="codigo">Código</ThCol>
                <ThCol id="precio.unitario" align="right">Precio factura</ThCol>
                <ThCol id="precio.vigente" align="right">Precio vigente</ThCol>
                <ThCol id="precio.delta" align="right">Δ</ThCol>
              </tr>
            </thead>
            <tbody>
              {desviaciones.map((d, i) => (
                <tr key={`${d.factura}-${d.codigo}-${i}`} className="border-t border-slate-100">
                  <td className={`${TD} font-mono text-[10px]`}>{d.factura}</td>
                  <td className={TD}>{d.fecha}</td>
                  <td className={`${TD} font-mono`}>{d.codigo}</td>
                  <td className={TDR}>{d.precio.toLocaleString('es-GT', { maximumFractionDigits: 4 })}</td>
                  <td className={TDR}>{d.base.toLocaleString('es-GT', { maximumFractionDigits: 2 })}</td>
                  <td className={`${TDR} font-semibold ${d.rel > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                    {(d.rel * 100).toLocaleString('es-GT', { maximumFractionDigits: 1 })}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

const MES_LABELS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

/** Código stays at the left edge; Clave starts where Código ends (`--codigo-w`). */
const PEGADO_CODIGO_TH = 'sticky left-0 z-20 bg-slate-50 text-slate-600';
const PEGADO_CLAVE_TH =
  'sticky left-[var(--codigo-w)] z-20 bg-slate-50 text-slate-600 border-r border-slate-300';
const PEGADO_CODIGO_TD = 'sticky left-0 z-10 bg-white group-hover:bg-slate-50';
const PEGADO_CLAVE_TD =
  'sticky left-[var(--codigo-w)] z-10 bg-white group-hover:bg-slate-50 border-r border-slate-300';

function TabVentas({ payload, computed }: { payload: ReymaVivoPayload; computed: Computed }) {
  const tableRef = useRef<HTMLTableElement>(null);
  const [codigoAncho, setCodigoAncho] = useState(0);

  useLayoutEffect(() => {
    const celda = tableRef.current?.rows[0]?.cells[0];
    if (!celda) return;
    const medir = () => {
      const w = Math.round(celda.getBoundingClientRect().width * 100) / 100;
      setCodigoAncho((prev) => (prev === w ? prev : w));
    };
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(celda);
    return () => ro.disconnect();
  }, [payload.ventas.length]);

  return (
    <div className="bg-white rounded-lg border border-slate-200 p-4">
      <div className="mb-2 text-[11px] text-slate-500">
        Fuente: entregado (qty_delivered) de Odoo desde oct-2024; historial SAE (sales.history) antes. 2024 ene–sep
        proviene del SAE. El mes en curso es parcial.
      </div>
      <div className="overflow-x-auto">
        <table
          ref={tableRef}
          className="text-xs min-w-full border-separate border-spacing-0 [&_tbody_td]:border-b [&_tbody_td]:border-b-slate-100 [&_thead_tr:last-child_th]:border-b [&_thead_tr:last-child_th]:border-b-slate-200"
          style={{ '--codigo-w': `${codigoAncho}px` } as CSSProperties}
        >
          <thead className="bg-slate-50">
            <tr>
              <ThCol id="codigo" className={PEGADO_CODIGO_TH}>Código</ThCol>
              <ThCol id="clave" className={PEGADO_CLAVE_TH}>Clave</ThCol>
              {[2024, 2025, 2026].map((y) => (
                <ThCol
                  key={y}
                  id="ventas.anio"
                  align="center"
                  colSpan={y === 2026 ? (payload.ventas[0]?.v2026.length ?? 0) : 12}
                  className={
                    y === 2024
                      ? 'text-emerald-700'
                      : 'text-emerald-700 border-l border-slate-200'
                  }
                >
                  {y}
                </ThCol>
              ))}
              <ThCol id="ventas.factor" align="right" className="text-slate-600 border-l border-slate-200">Factor</ThCol>
              <ThCol id="ventas.pronAct" align="right">Pron. mes act.</ThCol>
              <ThCol id="ventas.pronSig" align="right">Pron. mes sig.</ThCol>
            </tr>
            <tr>
              <th className={`${PEGADO_CODIGO_TH} px-2 py-1.5`} />
              <th className={`${PEGADO_CLAVE_TH} px-2 py-1.5`} />
              {MES_LABELS.map((m) => (
                <ThCol key={`a${m}`} id="ventas.mes" align="right">{m}</ThCol>
              ))}
              {MES_LABELS.map((m) => (
                <ThCol key={`b${m}`} id="ventas.mes" align="right">{m}</ThCol>
              ))}
              {MES_LABELS.slice(0, payload.ventas[0]?.v2026.length ?? 0).map((m) => (
                <ThCol key={`c${m}`} id="ventas.mes" align="right">{m}</ThCol>
              ))}
              <th colSpan={3} />
            </tr>
          </thead>
          <tbody>
            {payload.ventas.map((v) => {
              const d = ventasDerived(v);
              return (
                <tr key={v.cod} className="group hover:bg-slate-50">
                  <td className={`${TD} font-mono ${PEGADO_CODIGO_TD}`}>{v.cod}</td>
                  <td className={`${TD} ${PEGADO_CLAVE_TD}`} title={v.desc}>{v.clave}</td>
                  {v.v2024.map((x, i) => (
                    <td key={`a${i}`} className={TDR}>{x ? qty(x) : ''}</td>
                  ))}
                  {v.v2025.map((x, i) => (
                    <td key={`b${i}`} className={TDR}>{x ? qty(x) : ''}</td>
                  ))}
                  {v.v2026.map((x, i) => (
                    <td key={`c${i}`} className={TDR}>{x ? qty(x) : ''}</td>
                  ))}
                  <td className={`${TDR} border-l border-slate-200`}>
                    {d.ao.toLocaleString('es-GT', { maximumFractionDigits: 3 })}
                  </td>
                  <td className={`${TDR} text-emerald-700`}>{fmt(d.ap, 1)}</td>
                  <td className={`${TDR} text-emerald-700`}>{fmt(d.aq, 1)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-2 text-[11px] text-slate-500">
        {computed.der.length} productos · pronósticos = mes año anterior × factor de crecimiento (fórmula del libro).
      </div>
    </div>
  );
}

function TabDatos({
  payload,
  flash,
  onSaved,
  soloLectura,
}: {
  payload: ReymaVivoPayload;
  flash: (m: string) => void;
  onSaved: () => void;
  soloLectura: boolean;
}) {
  const directas = payload.transitoDetalle.filter((t) => t.esEntregaDirecta);
  const [etaEdits, setEtaEdits] = useState<Record<string, { eta: string; nota: string }>>({});
  return (
    <>
      <div className="bg-white rounded-lg border border-slate-200 p-4 mb-4">
        <h3 className="text-sm font-semibold text-slate-700 mb-1">
          Tránsito de Odoo — facturado no recibido ({payload.transitoDetalle.length} líneas,{' '}
          {directas.length} de entrega directa). La columna Tránsito del modelo no usa esta lista.
        </h3>
        <div className="mb-2 text-[11px] text-slate-500">
          <strong>ETA Alexis</strong> es la fecha anotada a mano; <strong>ETA App</strong> es la
          calculada (fecha impresa de la factura + los días hábiles de esa bodega). Se muestran las
          dos porque una calculada se ve igual que una real: un espacio vacío en la de Alexis es una
          fecha que nadie confirmó, no una fecha que falte.{' '}
          {!soloLectura && (
          <a href="/compras-internacionales/facturas" className="font-medium text-emerald-700 hover:underline">
            Cargar una factura →
          </a>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="text-xs border-collapse min-w-full">
            <thead className="bg-slate-50">
              <tr>
                <ThCol id="datos.po">PO</ThCol>
                <ThCol id="codigo">Código</ThCol>
                <ThCol id="datos.cajas" align="right">Cajas</ThCol>
                <ThCol id="datos.destino">Destino</ThCol>
                <ThCol id="datos.etaAlexis">ETA Alexis</ThCol>
                <ThCol id="datos.etaApp">ETA App</ThCol>
                <ThCol id="datos.nota">Nota</ThCol>
                <ThCol id="datos.tipo">Tipo</ThCol>
              </tr>
            </thead>
            <tbody>
              {payload.transitoDetalle.map((t, i) => {
                const edit = etaEdits[t.poName] ?? { eta: t.eta ?? '', nota: t.nota ?? '' };
                return (
                <tr key={`${t.poName}-${t.codigo}-${i}`} className="border-t border-slate-100">
                  <td className={`${TD} font-mono text-[10px] max-w-[280px] truncate`} title={t.poName}>
                    {t.poName}
                  </td>
                  <td className={`${TD} font-mono`}>{t.codigo}</td>
                  <td className={TDR}>{qty(t.cantidad)}</td>
                  <td className={TD}>{t.destino ?? '—'}</td>
                  {/* Dos columnas, no una (decisión 2026-08-25). Un ETA
                      calculado se ve idéntico a uno real, así que con una sola
                      columna no hay manera de saber cuál se está mirando — y
                      hoy 20 de 26 facturas están mostrando fórmula. Una celda
                      vacía en «ETA Alexis» es una pregunta que se ve. */}
                  <td className={TD}>
                    {soloLectura ? (
                      <span title={t.notaAutor ? `Anotado por ${t.notaAutor}` : undefined}>{t.eta ?? '—'}</span>
                    ) : (
                    <span className="inline-flex items-center gap-1">
                      <input
                        type="date"
                        value={edit.eta}
                        onChange={(e) => setEtaEdits({ ...etaEdits, [t.poName]: { ...edit, eta: e.target.value } })}
                        className="rounded border border-yellow-300 bg-yellow-50 px-1 py-0.5 text-[11px]"
                        title={t.notaAutor ? `Anotado por ${t.notaAutor}` : 'ETA no vive en Odoo — se anota aquí (fila 5 del libro)'}
                      />
                      <button
                        onClick={async () => {
                          const e = await postJson('/api/compras-internacionales/reyma/furgon-nota', {
                            poName: t.poName,
                            eta: edit.eta || null,
                            nota: edit.nota || undefined,
                          });
                          if (!e) onSaved();
                          flash(e ? `Error: ${e}` : `ETA de ${t.poName.split(' ')[0]} guardada ✓`);
                        }}
                        className="text-emerald-600 hover:text-emerald-800"
                        title="Guardar ETA/nota"
                      >
                        <Save className="h-3.5 w-3.5" />
                      </button>
                    </span>
                    )}
                  </td>
                  <td
                    className={`${TD} ${
                      t.etaCalculada && t.eta && t.etaCalculada !== t.eta
                        ? 'text-amber-700'
                        : 'text-slate-400'
                    }`}
                    title={
                      t.etaCalculada
                        ? 'Fecha impresa de la factura + los días hábiles configurados para esa bodega'
                        : 'Esta fila no sale de una factura PDF: no hay fecha impresa de la que calcular'
                    }
                  >
                    {t.etaCalculada ?? '—'}
                  </td>
                  <td className={TD}>
                    {soloLectura ? (
                      <span className="text-[11px]">{t.nota ?? (t.fechaPlaneada ? `PO plan: ${t.fechaPlaneada}` : '—')}</span>
                    ) : (
                    <input
                      type="text"
                      value={edit.nota}
                      placeholder={t.fechaPlaneada ? `PO plan: ${t.fechaPlaneada}` : ''}
                      onChange={(e) => setEtaEdits({ ...etaEdits, [t.poName]: { ...edit, nota: e.target.value } })}
                      className="w-36 rounded border border-slate-200 px-1 py-0.5 text-[11px]"
                    />
                    )}
                  </td>
                  <td className={TD}>
                    {t.esEntregaDirecta ? (
                      <span className="rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-semibold text-orange-700">
                        ENTREGA DIRECTA
                      </span>
                    ) : (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                        A BODEGA
                      </span>
                    )}
                  </td>
                </tr>
                );
              })}
              {payload.transitoDetalle.length === 0 && (
                <tr>
                  <td className={TD} colSpan={8}>
                    Sin tránsito facturado pendiente de recibir.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white rounded-lg border border-slate-200 p-4">
        <h3 className="text-sm font-semibold text-slate-700 mb-2">
          Sincronización {payload.sync.id.slice(0, 8)} — conteos {JSON.stringify(payload.sync.counts)}
        </h3>
        <div className="space-y-1.5">
          {payload.issues.map((f, i) => (
            <div
              key={i}
              className={`flex items-start gap-2 rounded border px-3 py-1.5 text-[11px] ${
                f.severity === 'info'
                  ? 'border-slate-200 bg-slate-50 text-slate-700'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              {f.severity === 'info' ? (
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              )}
              <div>
                <span className="font-mono text-[10px] opacity-70">[{f.entity ?? '—'}]</span> {f.message}
              </div>
            </div>
          ))}
          {payload.issues.length === 0 && (
            <div className="text-[11px] text-slate-500">Sin observaciones en esta corrida.</div>
          )}
        </div>
      </div>
    </>
  );
}
