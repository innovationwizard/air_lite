'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { WORKBOOK_CONSTANTS, computeMrp, type MrpDerived, type VentasRow } from '../../reyma/engine';
import { computeSaldos } from '../saldos';
import { conciliar } from '../conciliacion';
import { DESTINOS, nombreDestino } from '@/lib/reyma/destinos';
import { fraccionMes, juevesDeLaSemana } from '../semana';
import type { ReymaVivoPayload } from '../types';

interface Linea {
  id: string;
  codigo: string;
  cajas_propuestas: number;
  cajas: number;
  cubicaje: number;
}
interface Furgon {
  id: string;
  numero: number;
  dia: string | null;
  dedicado: boolean;
  destino: string;
  cliente: string | null;
  estado: string;
  folio_fiscal: string | null;
  lineas: Linea[];
}
interface Semana {
  id: string;
  corte: string;
  estado: string;
  capacidad_m3: number;
  dias: string[];
  max_por_dia: number;
}
interface Meta {
  id: string;
  codigo: string | null;
  nombre: string;
  mes: string;
  meta_cajas: number;
  descuento_tipo: 'porcentaje' | 'por_caja';
  descuento_valor: number;
}
interface Carga {
  semana: Semana | null;
  furgones: Furgon[];
  facturasSinFurgon: { folio: string; factura: string; guia: string | null; destino: string | null; fecha: string; cajas: number }[];
  metas: Meta[];
  overrides: { codigo: string; semanas: number }[];
  sugerencias: Record<string, boolean>;
}

const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];

function hoyIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function enviar(path: string, method: string, body?: unknown): Promise<string | null> {
  const r = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (r.ok) return null;
  const j = await r.json().catch(() => ({}));
  return j.error ?? `HTTP ${r.status}`;
}

export function SemanaClient({ soloLectura }: { soloLectura: boolean }) {
  const [carga, setCarga] = useState<Carga | null>(null);
  const [vivo, setVivo] = useState<ReymaVivoPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [capacidad, setCapacidad] = useState('');
  const [dias, setDias] = useState<string[]>([]);
  const [maxDia, setMaxDia] = useState('');
  const hoy = hoyIso();
  const corte = juevesDeLaSemana(hoy);

  const cargar = useCallback(async () => {
    const [semR, vivoR] = await Promise.all([
      fetch('/api/compras-internacionales/reyma/semana'),
      fetch('/api/compras-internacionales/reyma?modelo=reyma'),
    ]);
    if (!semR.ok) {
      const j = await semR.json().catch(() => ({}));
      setError(j.error ?? 'No se pudo leer la semana');
      return;
    }
    const sem = (await semR.json()) as Carga;
    setCarga(sem);
    if (sem.semana) {
      setCapacidad(String(sem.semana.capacidad_m3));
      setDias(sem.semana.dias ?? []);
      setMaxDia(String(sem.semana.max_por_dia));
    }
    if (vivoR.ok) {
      const v = (await vivoR.json()) as ReymaVivoPayload;
      setVivo(v);
      if (!sem.semana) {
        if (v.config.capacidadM3 != null) setCapacidad(String(v.config.capacidadM3));
        setDias(v.modelo?.diasDespacho ?? []);
        if (v.modelo?.maxFurgonesDia != null) setMaxDia(String(v.modelo.maxFurgonesDia));
      }
    }
  }, []);

  useEffect(() => { void cargar(); }, [cargar]);

  const mrp = useMemo(() => {
    if (!vivo) return [] as MrpDerived[];
    const ventasByCod = new Map<string, VentasRow>(vivo.ventas.map((v) => [v.cod, v]));
    const modeloByCod = new Map(vivo.rows.map((r) => [r.cod, r]));
    const capMotor = vivo.config.capacidadM3;
    const data = {
      mrp: {
        titulo: '', leyenda: '',
        capacidadM3: capMotor ?? 1,
        codFurgonCompleto: capMotor ? vivo.config.codFurgonCompleto : '\u0000',
        rows: vivo.rows.map((r) => ({ cod: r.cod, furgon: null, inZ2Range: true, inDespacho: true })),
        furgonDias: [],
      },
    };
    return computeMrp(data as never, modeloByCod, ventasByCod, {}).rows;
  }, [vivo]);

  const desc = useMemo(() => new Map((vivo?.rows ?? []).map((r) => [r.cod, r.desc || r.prodReyma])), [vivo]);
  const clave = useMemo(() => new Map((vivo?.rows ?? []).map((r) => [r.cod, r.clave])), [vivo]);

  const saldos = useMemo(() => {
    if (!vivo?.ordenGlobal) return null;
    const mes = vivo.ordenGlobal.mes.slice(0, 7);
    const enlaces = conciliar(
      vivo.facturas,
      vivo.facturasPdf,
      mes,
      vivo.enlacesFactura.map((e) => ({
        folioFiscal: e.folioFiscal, odooFactura: e.odooFactura, estado: e.estado,
        tier: e.tier, regla: e.regla, autor: e.autor, fecha: e.fecha,
      })),
    );
    return computeSaldos(
      vivo.ordenGlobal,
      vivo.facturas,
      vivo.facturasPdf,
      enlaces.enlaces.map((e) => ({ factura: e.factura, odooFactura: e.odooFactura })),
    );
  }, [vivo]);

  const frac = fraccionMes(hoy);
  const facturadoPorFolio = useMemo(() => {
    const map = new Map<string, Map<string, number>>();
    for (const f of vivo?.facturasPdf ?? []) {
      const porCod = map.get(f.folioFiscal) ?? new Map<string, number>();
      porCod.set(f.codigo, (porCod.get(f.codigo) ?? 0) + f.cantidad);
      map.set(f.folioFiscal, porCod);
    }
    return map;
  }, [vivo]);

  const armar = async () => {
    setError(null);
    const cap = Number(capacidad);
    const max = Number(maxDia);
    const lineas = mrp
      .filter((r) => r.l < r.semanasObjetivo && (r.w ?? 0) > 0 && r.m > 0)
      .map((r) => ({
        codigo: r.cod, clave: r.clave, desc: r.descProv,
        cajas: r.w, m3: r.m, cobertura: r.l, semanas: r.semanasObjetivo,
      }));
    const err = await enviar('/api/compras-internacionales/reyma/semana', 'POST', {
      corte,
      capacidad_m3: cap,
      dias,
      max_por_dia: max,
      cod_furgon_completo: vivo?.config.codFurgonCompleto ?? '',
      lineas,
    });
    setAviso(err);
    if (!err) await cargar();
  };

  const guardarLinea = async (f: Furgon, codigo: string, cajas: number) => {
    const err = await enviar(`/api/compras-internacionales/reyma/semana/furgon/${f.id}`, 'PATCH', {
      lineas: [{ codigo, cajas }],
    });
    setAviso(err);
    if (!err) await cargar();
  };

  const hoja = () => {
    const furgones = carga?.furgones ?? [];
    const w = window.open('', '_blank', 'width=900,height=700');
    if (!w) { setAviso('Ventana de impresión bloqueada'); return; }
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    let cuerpo = `<h1>PEDIDO SEMANAL DE DESPACHO — LÍNEA REYMA</h1>`
      + `<div class="meta">Semana del ${esc(carga?.semana?.corte ?? corte)} · Capacidad por furgón: ${esc(capacidad)} m³</div>`;
    for (const f of furgones) {
      const m3 = f.lineas.reduce((s, l) => s + Number(l.cajas) * Number(l.cubicaje), 0);
      cuerpo += `<h2>Furgón ${f.numero}${f.dia ? ` · ${esc(f.dia)}` : ''} · ${esc(nombreDestino(f.destino))}${f.cliente ? ` · ${esc(f.cliente)}` : ''}</h2>`;
      cuerpo += '<table><thead><tr><th>Clave</th><th>Descripción</th><th class="n">Cajas</th></tr></thead><tbody>';
      for (const l of f.lineas) {
        cuerpo += `<tr><td>${esc(clave.get(l.codigo) || l.codigo)}</td><td>${esc(desc.get(l.codigo) || l.codigo)}</td><td class="n">${l.cajas}</td></tr>`;
      }
      cuerpo += `<tr class="sub"><td colspan="2">${m3.toFixed(2)} m³</td><td class="n">${f.lineas.reduce((s, l) => s + Number(l.cajas), 0)}</td></tr></tbody></table>`;
    }
    w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"/><title>Semana Reyma</title>`
      + '<style>body{font-family:Arial,sans-serif;font-size:12px;margin:24px}table{border-collapse:collapse;width:100%;margin:6px 0}'
      + 'th,td{border:1px solid #999;padding:3px 6px}td.n,th.n{text-align:right}tr.sub td{font-weight:bold;background:#f0f0f0}</style>'
      + `</head><body>${cuerpo}<script>window.onload=function(){window.print()}<` + '/script></body></html>');
    w.document.close();
  };

  const semana = carga?.semana ?? null;
  const furgones = carga?.furgones ?? [];
  const cajasEnviadas = furgones.reduce((s, f) => s + f.lineas.reduce((a, l) => a + Number(l.cajas), 0), 0);
  const cajasFacturadas = furgones.reduce((s, f) => {
    if (!f.folio_fiscal) return s;
    const porCod = facturadoPorFolio.get(f.folio_fiscal);
    if (!porCod) return s;
    let n = 0;
    porCod.forEach((c) => { n += c; });
    return s + n;
  }, 0);

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-lg font-semibold text-slate-900">Semana Reyma</h1>
        <Link href="/compras-internacionales/facturas" className="text-sm font-medium text-emerald-700 hover:underline">
          Cargar facturas
        </Link>
      </div>
      <p className="mb-4 text-sm text-slate-600">
        Corte {corte}
        {semana ? ` · semana guardada del ${semana.corte} (${semana.estado})` : ' · todavía no hay semana guardada'}
        {' · '}la zona de la línea es {WORKBOOK_CONSTANTS.mrpSafetyWeeks} semanas, salvo el código que vos cambies.
      </p>

      {(error || aviso) && (
        <div className="mb-3 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{error || aviso}</div>
      )}

      <section className="mb-4 grid gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-3">
        <label className="text-xs text-slate-600">
          Capacidad del furgón (m³)
          <input
            value={capacidad}
            disabled={soloLectura}
            onChange={(e) => setCapacidad(e.target.value)}
            onBlur={() => {
              if (!semana || soloLectura) return;
              void enviar('/api/compras-internacionales/reyma/semana', 'PATCH', {
                semana_id: semana.id, capacidad_m3: Number(capacidad),
              }).then((err) => { setAviso(err); if (!err) void cargar(); });
            }}
            className="mt-1 block w-full rounded border border-slate-300 px-2 py-1 text-sm"
          />
        </label>
        <label className="text-xs text-slate-600">
          Máximo de furgones por día
          <input value={maxDia} disabled={soloLectura} onChange={(e) => setMaxDia(e.target.value)}
            className="mt-1 block w-full rounded border border-slate-300 px-2 py-1 text-sm" />
        </label>
        <div className="text-xs text-slate-600">
          Días
          <div className="mt-1 flex flex-wrap gap-2">
            {DIAS.map((d) => (
              <label key={d} className="inline-flex items-center gap-1">
                <input type="checkbox" checked={dias.includes(d)} disabled={soloLectura}
                  onChange={(e) => setDias(e.target.checked ? DIAS.filter((x) => dias.includes(x) || x === d) : dias.filter((x) => x !== d))} />
                {d}
              </label>
            ))}
          </div>
        </div>
      </section>

      {saldos && (
        <section className="mb-4 rounded-lg border border-slate-200 bg-white p-4 text-sm">
          <div className="font-medium text-slate-800">Orden del mes {vivo?.ordenGlobal?.poName}</div>
          <div className="mt-1 text-slate-600">
            Pedido {saldos.totales.pedido.toLocaleString('es-GT')} cajas · facturado {saldos.totales.facturado.toLocaleString('es-GT')}
            {' · '}saldo {(saldos.totales.pedido - saldos.totales.facturado).toLocaleString('es-GT')}
            {' · '}fill {(saldos.totales.fill * 100).toLocaleString('es-GT', { maximumFractionDigits: 1 })}%
            {' · '}día {frac.dia} de {frac.dias}
          </div>
        </section>
      )}

      {semana && (
        <section className="mb-4 text-sm text-slate-700">
          Cajas en los furgones {cajasEnviadas.toLocaleString('es-GT')}
          {' · '}cajas en las facturas colgadas {cajasFacturadas.toLocaleString('es-GT')}
        </section>
      )}

      {!soloLectura && (
        <div className="mb-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => void armar()} className="rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white">
            Armar semana
          </button>
          <button type="button" onClick={hoja} disabled={!semana} className="rounded border border-slate-300 px-3 py-1.5 text-sm">
            Hoja para Reyma
          </button>
          {semana && semana.estado === 'abierta' && (
            <button type="button" onClick={() => void enviar('/api/compras-internacionales/reyma/semana/enviar', 'POST', { semana_id: semana.id }).then(async (err) => { setAviso(err); if (!err) await cargar(); })}
              className="rounded border border-slate-300 px-3 py-1.5 text-sm">
              Marcar enviada
            </button>
          )}
          {semana && semana.estado !== 'cerrada' && (
            <button type="button" onClick={() => void enviar('/api/compras-internacionales/reyma/semana/cerrar', 'POST', { semana_id: semana.id, forzar: false }).then(async (err) => {
              if (err) {
                if (window.confirm(`${err} ¿Cerrarla igual?`)) {
                  const err2 = await enviar('/api/compras-internacionales/reyma/semana/cerrar', 'POST', { semana_id: semana.id, forzar: true });
                  setAviso(err2);
                  if (!err2) await cargar();
                }
              } else await cargar();
            })} className="rounded border border-slate-300 px-3 py-1.5 text-sm">
              Cerrar semana
            </button>
          )}
        </div>
      )}

      <div className="space-y-3">
        {furgones.map((f) => {
          const m3 = f.lineas.reduce((s, l) => s + Number(l.cajas) * Number(l.cubicaje), 0);
          const capN = Number(capacidad);
          const porFactura = f.folio_fiscal ? facturadoPorFolio.get(f.folio_fiscal) : undefined;
          return (
            <article key={f.id} className="rounded-lg border border-slate-200 bg-white p-4">
              <header className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                <span className="font-semibold">Furgón {f.numero}</span>
                <span className="text-slate-500">{f.dia ?? 'sin día'} · {f.estado}{f.dedicado ? ' · solo' : ''}</span>
                <span className={Number.isFinite(capN) && m3 > capN + 1e-9 ? 'font-medium text-amber-700' : 'text-slate-600'}>
                  {m3.toLocaleString('es-GT', { maximumFractionDigits: 2 })} m³
                </span>
                {carga?.sugerencias?.[f.id] && f.estado === 'facturado' && !soloLectura && (
                  <button type="button" className="rounded bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800"
                    onClick={() => void enviar(`/api/compras-internacionales/reyma/semana/furgon/${f.id}/recibido`, 'POST', { fecha: hoy }).then(async (err) => { setAviso(err); if (!err) await cargar(); })}>
                    El patio ya cubre estas cajas — marcar recibido
                  </button>
                )}
              </header>
              <div className="mb-2 flex flex-wrap gap-2 text-xs">
                <select
                  disabled={soloLectura || !!f.folio_fiscal}
                  value={f.destino}
                  onChange={(e) => void enviar(`/api/compras-internacionales/reyma/semana/furgon/${f.id}`, 'PATCH', { destino: e.target.value, cliente: f.cliente }).then(async (err) => { setAviso(err); if (!err) await cargar(); })}
                  className="rounded border border-slate-300 px-2 py-1"
                >
                  {DESTINOS.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
                </select>
                {f.destino === 'entrega-directa' && (
                  <input
                    defaultValue={f.cliente ?? ''}
                    disabled={soloLectura || !!f.folio_fiscal}
                    placeholder="Cliente"
                    onBlur={(e) => void enviar(`/api/compras-internacionales/reyma/semana/furgon/${f.id}`, 'PATCH', { destino: f.destino, cliente: e.target.value }).then(async (err) => { setAviso(err); if (!err) await cargar(); })}
                    className="rounded border border-slate-300 px-2 py-1"
                  />
                )}
                {f.folio_fiscal && <span className="text-slate-500">Factura enlazada</span>}
              </div>
              <table className="w-full text-xs">
                <tbody>
                  {f.lineas.map((l) => {
                    const enFactura = porFactura?.get(l.codigo);
                    const falta = enFactura != null && enFactura < Number(l.cajas) ? Number(l.cajas) - enFactura : 0;
                    return (
                      <tr key={l.id} className="border-t border-slate-100">
                        <td className="py-1 pr-2 font-mono">{clave.get(l.codigo) || l.codigo}</td>
                        <td className="py-1 pr-2">{desc.get(l.codigo) || l.codigo}</td>
                        <td className="py-1 text-right">
                          <input
                            key={`${l.id}-${l.cajas}`}
                            defaultValue={String(l.cajas)}
                            disabled={soloLectura || !!f.folio_fiscal}
                            onBlur={(e) => {
                              const n = Number(e.target.value);
                              if (Number.isFinite(n) && n !== Number(l.cajas)) void guardarLinea(f, l.codigo, n);
                            }}
                            className="w-20 rounded border border-slate-300 px-1 py-0.5 text-right"
                          />
                        </td>
                        <td className="py-1 pl-2 text-slate-500">
                          {l.cajas !== l.cajas_propuestas ? `propuesto ${l.cajas_propuestas}` : ''}
                          {enFactura != null ? ` · factura ${enFactura}` : ''}
                          {falta > 0 && semana && !soloLectura && (
                            <button type="button" className="ml-2 text-emerald-700 underline"
                              onClick={() => void enviar('/api/compras-internacionales/reyma/semana/faltante', 'POST', {
                                semana_id: semana.id, codigo: l.codigo, cajas: falta, cubicaje: l.cubicaje,
                              }).then(async (err) => { setAviso(err); if (!err) await cargar(); })}>
                              Pasar el faltante al último furgón
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </article>
          );
        })}
      </div>

      {(carga?.facturasSinFurgon.length ?? 0) > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-sm font-semibold text-slate-800">Facturas sin furgón</h2>
          <ul className="space-y-2 text-sm">
            {carga!.facturasSinFurgon.map((fac) => (
              <li key={fac.folio} className="flex flex-wrap items-center gap-2">
                <span>{fac.guia ?? fac.factura} · {nombreDestino(fac.destino)} · {fac.cajas.toLocaleString('es-GT')} cajas</span>
                {!soloLectura && (
                  <select defaultValue="" onChange={(e) => {
                    if (!e.target.value) return;
                    void enviar(`/api/compras-internacionales/reyma/semana/furgon/${e.target.value}/factura`, 'POST', { folio_fiscal: fac.folio })
                      .then(async (err) => { setAviso(err); if (!err) await cargar(); });
                  }} className="rounded border border-slate-300 px-2 py-1 text-xs">
                    <option value="">Asignar a un furgón</option>
                    {furgones.filter((f) => !f.folio_fiscal).map((f) => (
                      <option key={f.id} value={f.id}>Furgón {f.numero} · {nombreDestino(f.destino)}</option>
                    ))}
                  </select>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <Metas metas={carga?.metas ?? []} facturas={vivo?.facturasPdf ?? []} soloLectura={soloLectura} onCambio={cargar} onAviso={setAviso} />
      <Cobertura overrides={carga?.overrides ?? []} soloLectura={soloLectura} onCambio={cargar} onAviso={setAviso} />
    </div>
  );
}

function Metas({
  metas, facturas, soloLectura, onCambio, onAviso,
}: {
  metas: Meta[];
  facturas: { codigo: string; cantidad: number; fecha: string; destino: string | null }[];
  soloLectura: boolean;
  onCambio: () => Promise<void>;
  onAviso: (s: string | null) => void;
}) {
  const [nombre, setNombre] = useState('');
  const [codigo, setCodigo] = useState('');
  const [mes, setMes] = useState(hoyIso().slice(0, 7));
  const [meta, setMeta] = useState('');
  const [tipo, setTipo] = useState<'porcentaje' | 'por_caja'>('porcentaje');
  const [valor, setValor] = useState('');
  return (
    <section className="mt-8 rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="mb-2 text-sm font-semibold text-slate-800">Metas de volumen</h2>
      <p className="mb-3 text-xs text-slate-500">Las cajas facturadas del mes, hayan entrado a bodega o no. La entrega directa cuenta.</p>
      <ul className="mb-3 space-y-1 text-sm">
        {metas.map((m) => {
          const ym = m.mes.slice(0, 7);
          const cajas = facturas
            .filter((f) => f.fecha.startsWith(ym) && (m.codigo == null || f.codigo === m.codigo))
            .reduce((s, f) => s + f.cantidad, 0);
          const cumplida = cajas >= Number(m.meta_cajas);
          const descuento = !cumplida ? null
            : m.descuento_tipo === 'porcentaje' ? `${m.descuento_valor}%`
            : `${m.descuento_valor} × ${cajas.toLocaleString('es-GT')} cajas`;
          return (
            <li key={m.id}>
              {m.nombre} {ym}: {cajas.toLocaleString('es-GT')} / {Number(m.meta_cajas).toLocaleString('es-GT')}
              {descuento ? ` · descuento ${descuento}` : ''}
            </li>
          );
        })}
      </ul>
      {!soloLectura && (
        <form className="flex flex-wrap gap-2 text-xs" onSubmit={(e) => {
          e.preventDefault();
          void enviar('/api/compras-internacionales/reyma/semana/meta', 'POST', {
            nombre, codigo, mes, meta_cajas: Number(meta), descuento_tipo: tipo, descuento_valor: Number(valor),
          }).then(async (err) => { onAviso(err); if (!err) await onCambio(); });
        }}>
          <input required placeholder="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} className="rounded border px-2 py-1" />
          <input placeholder="Código" value={codigo} onChange={(e) => setCodigo(e.target.value)} className="rounded border px-2 py-1" />
          <input required type="month" value={mes} onChange={(e) => setMes(e.target.value)} className="rounded border px-2 py-1" />
          <input required placeholder="Meta cajas" value={meta} onChange={(e) => setMeta(e.target.value)} className="w-24 rounded border px-2 py-1" />
          <select value={tipo} onChange={(e) => setTipo(e.target.value as 'porcentaje' | 'por_caja')} className="rounded border px-2 py-1">
            <option value="porcentaje">Porcentaje</option>
            <option value="por_caja">Por caja</option>
          </select>
          <input required placeholder="Descuento" value={valor} onChange={(e) => setValor(e.target.value)} className="w-24 rounded border px-2 py-1" />
          <button className="rounded bg-slate-800 px-2 py-1 text-white">Guardar meta</button>
        </form>
      )}
    </section>
  );
}

function Cobertura({
  overrides, soloLectura, onCambio, onAviso,
}: {
  overrides: { codigo: string; semanas: number }[];
  soloLectura: boolean;
  onCambio: () => Promise<void>;
  onAviso: (s: string | null) => void;
}) {
  const [codigo, setCodigo] = useState('');
  const [semanas, setSemanas] = useState('');
  return (
    <section className="mt-4 rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="mb-2 text-sm font-semibold text-slate-800">Cobertura por código</h2>
      <p className="mb-3 text-xs text-slate-500">
        La línea sigue en {WORKBOOK_CONSTANTS.mrpSafetyWeeks} semanas. Acá sólo cambia el código que vos guardás.
      </p>
      <ul className="mb-3 text-sm">
        {overrides.map((o) => (
          <li key={o.codigo}>{o.codigo}: {o.semanas} semanas</li>
        ))}
      </ul>
      {!soloLectura && (
        <form className="flex flex-wrap gap-2 text-xs" onSubmit={(e) => {
          e.preventDefault();
          void enviar('/api/compras-internacionales/reyma/semana/cobertura', 'POST', {
            codigo, semanas: Number(semanas),
          }).then(async (err) => { onAviso(err); if (!err) { setCodigo(''); setSemanas(''); await onCambio(); } });
        }}>
          <input required placeholder="Código" value={codigo} onChange={(e) => setCodigo(e.target.value)} className="rounded border px-2 py-1" />
          <input required placeholder="Semanas" value={semanas} onChange={(e) => setSemanas(e.target.value)} className="w-24 rounded border px-2 py-1" />
          <button className="rounded bg-slate-800 px-2 py-1 text-white">Guardar</button>
        </form>
      )}
    </section>
  );
}
