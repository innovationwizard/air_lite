import { NextResponse } from 'next/server';
import { WORKBOOK_CONSTANTS, type MrpDerived } from '@/app/(authenticated)/compras-internacionales/reyma/engine';
import { parejasDeLista } from '@/app/(authenticated)/compras-internacionales/reyma-vivo/agruparFurgones';
import { proponerSemana, esJueves } from '@/app/(authenticated)/compras-internacionales/reyma-vivo/semana';
import type { PlanOpts } from '@/app/(authenticated)/compras-internacionales/reyma-vivo/planificacion';
import { autor, badRequest, withReadAuth, withWriteAuth } from '../lib';
import { createServiceRoleClient } from '@/lib/supabase/server';
import {
  actualizarCapacidad,
  guardarPropuesta,
  guardarParejas,
  guardarSolos,
  leerParejas,
  leerSolos,
  leerUltimaSemana,
  type StoreResult,
} from './store';

export const dynamic = 'force-dynamic';

function respuesta<T>(r: StoreResult<T>): NextResponse {
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r.data);
}

export async function GET() {
  const auth = await withReadAuth();
  if (auth instanceof Response) return auth;
  const db = createServiceRoleClient();
  const semana = await leerUltimaSemana(db);
  if (!semana.ok) return respuesta(semana);

  const [{ data: metas }, { data: overrides }, { data: pdfs }] = await Promise.all([
    db.from('reyma_meta_volumen').select('id, codigo, nombre, mes, meta_cajas, descuento_tipo, descuento_valor').order('mes', { ascending: false }),
    db.from('reyma_cobertura_override').select('codigo, semanas, autor, created_at'),
    db.from('reyma_facturas_pdf').select('folio_fiscal, factura, guia, destino, fecha, eta, codigo, cantidad').order('fecha', { ascending: false }).limit(4000),
  ]);

  const ligados = new Set(semana.data.furgones.map((f) => f.folio_fiscal).filter(Boolean));
  const corte = semana.data.semana?.corte ?? null;
  const sinFurgon = new Map<string, { folio: string; factura: string; guia: string | null; destino: string | null; fecha: string; eta: string | null; cajas: number }>();
  for (const p of pdfs ?? []) {
    if (!corte || ligados.has(p.folio_fiscal) || p.fecha < corte) continue;
    const cur = sinFurgon.get(p.folio_fiscal) ?? {
      folio: p.folio_fiscal, factura: p.factura, guia: p.guia, destino: p.destino,
      fecha: p.fecha, eta: p.eta, cajas: 0,
    };
    cur.cajas += Number(p.cantidad ?? 0);
    sinFurgon.set(p.folio_fiscal, cur);
  }

  const sugerencias = await sugerirRecibidos(db, semana.data.furgones);
  const solos = await leerSolos(db);
  const parejas = await leerParejas(db);

  return NextResponse.json({
    semana: semana.data.semana,
    furgones: semana.data.furgones,
    facturasSinFurgon: [...sinFurgon.values()],
    metas: metas ?? [],
    overrides: overrides ?? [],
    sugerencias,
    solos: solos.ok ? solos.data.codigos : [],
    solosDefinidos: solos.ok ? solos.data.definidos : false,
    parejas: parejas.ok ? parejas.data.parejas : [],
    parejasDefinidas: parejas.ok ? parejas.data.definidos : false,
  });
}

async function sugerirRecibidos(
  db: ReturnType<typeof createServiceRoleClient>,
  furgones: { id: string; estado: string; folio_fiscal: string | null; destino: string; lineas: { codigo: string; cajas: number }[] }[],
): Promise<Record<string, boolean>> {
  const candidatos = furgones.filter((f) => f.estado === 'facturado' && f.folio_fiscal && f.destino !== 'entrega-directa');
  const out: Record<string, boolean> = {};
  if (candidatos.length === 0) return out;
  const folios = candidatos.map((f) => f.folio_fiscal) as string[];
  const { data: pdfs } = await db.from('reyma_facturas_pdf').select('folio_fiscal, fecha').in('folio_fiscal', folios);
  const fechaPorFolio = new Map<string, string>();
  for (const p of pdfs ?? []) {
    const prev = fechaPorFolio.get(p.folio_fiscal);
    if (!prev || p.fecha < prev) fechaPorFolio.set(p.folio_fiscal, p.fecha);
  }
  const { data: runs } = await db.from('sync_runs').select('id, started_at').eq('kind', 'reyma').eq('status', 'success').order('started_at', { ascending: false }).limit(40);
  const lista = runs ?? [];
  if (lista.length === 0) return out;
  const ahoraId = lista[0].id as string;
  const codigos = [...new Set(candidatos.flatMap((f) => f.lineas.map((l) => l.codigo)))];
  const { data: stockAhora } = await db.from('reyma_stock').select('codigo, cantidad').eq('sync_id', ahoraId).eq('bodega', 'PAT').in('codigo', codigos);
  const ahora: Record<string, number> = {};
  for (const s of stockAhora ?? []) ahora[s.codigo] = Number(s.cantidad);
  for (const f of candidatos) {
    const fecha = fechaPorFolio.get(f.folio_fiscal!);
    const previo = fecha ? lista.find((r) => String(r.started_at).slice(0, 10) <= fecha && r.id !== ahoraId) : undefined;
    if (!previo) { out[f.id] = false; continue; }
    const { data: stockAntes } = await db.from('reyma_stock').select('codigo, cantidad').eq('sync_id', previo.id).eq('bodega', 'PAT').in('codigo', f.lineas.map((l) => l.codigo));
    const antes: Record<string, number> = {};
    for (const s of stockAntes ?? []) antes[s.codigo] = Number(s.cantidad);
    const { patioAlcanza } = await import('@/app/(authenticated)/compras-internacionales/reyma-vivo/semana');
    out[f.id] = patioAlcanza(f.lineas.map((l) => ({ codigo: l.codigo, cajas: Number(l.cajas) })), antes, ahora);
  }
  return out;
}

export async function POST(request: Request) {
  const ctx = await withWriteAuth(request);
  if (ctx instanceof Response) return ctx;
  const { user, body } = ctx;
  const corte = typeof body.corte === 'string' ? body.corte : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(corte) || !esJueves(corte)) {
    return badRequest('El corte tiene que ser un jueves (YYYY-MM-DD)');
  }
  const capacidad = Number(body.capacidad_m3);
  if (!Number.isFinite(capacidad) || capacidad <= 0) return badRequest('Indicá la capacidad del furgón');
  const dias = Array.isArray(body.dias) ? body.dias.filter((d): d is string => typeof d === 'string' && d.trim() !== '') : [];
  const maxPorDia = Number(body.max_por_dia);
  if (dias.length === 0 || !Number.isFinite(maxPorDia) || maxPorDia < 1) {
    return badRequest('Faltan los días de despacho o el máximo por día');
  }
  const crudas = Array.isArray(body.lineas) ? body.lineas : [];
  const filas: MrpDerived[] = [];
  for (const raw of crudas) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const cod = typeof r.codigo === 'string' ? r.codigo : '';
    const cajas = Number(r.cajas);
    const m3 = Number(r.m3);
    const cobertura = Number(r.cobertura);
    const semanas = Number(r.semanas);
    if (!cod || !Number.isFinite(cajas) || !Number.isFinite(m3) || !Number.isFinite(cobertura) || !Number.isFinite(semanas)) continue;
    filas.push({
      cod,
      clave: typeof r.clave === 'string' ? r.clave : cod,
      descProv: typeof r.desc === 'string' ? r.desc : cod,
      w: cajas,
      m: m3,
      l: cobertura,
      semanasObjetivo: semanas,
      furgon: null, a: 0, cat: '', f: 0, g: 0, gNoConfirmado: 0, h: 0, i: 0, j: 0, k: cajas, n: 0,
      o: '', sj: 0, z11: 0, pet: 0, zac: 0, pat: 0, x: null, y: null, aa: null, ab: null,
    });
  }
  const codCompleto = typeof body.cod_furgon_completo === 'string' ? body.cod_furgon_completo : '';
  const codigosSolo = Array.isArray(body.codigos_solo)
    ? body.codigos_solo.filter((c): c is string => typeof c === 'string')
    : undefined;
  const parejas = parejasDeLista(body.parejas);
  const opts: PlanOpts & { codigosSolo?: string[]; parejas?: typeof parejas } = {
    capacidadM3: capacidad, codFurgonCompleto: codCompleto, dias, maxPorDia, codigosSolo, parejas,
  };
  const propuesta = proponerSemana(filas, opts);
  if (propuesta.furgones.length === 0) {
    return badRequest(propuesta.avisos[0] ?? 'No hay cajas que llenen un furgón');
  }
  const avisos = [...propuesta.avisos];
  const cubicaje = new Map(filas.map((f) => [f.cod, f.m]));
  const db = createServiceRoleClient();
  if (codigosSolo) {
    const lista = await guardarSolos(db, codigosSolo, autor(user));
    if (!lista.ok && lista.status !== 503) return respuesta(lista);
    if (!lista.ok) avisos.push(lista.error);
  }
  if (parejas) {
    const lista = await guardarParejas(db, parejas, autor(user));
    if (!lista.ok && lista.status !== 503) return respuesta(lista);
    if (!lista.ok) avisos.push(lista.error);
  }
  const guardado = await guardarPropuesta(db, {
    corte, capacidad, dias, maxPorDia, autor: autor(user), furgones: propuesta.furgones, cubicaje,
  });
  if (!guardado.ok) return respuesta(guardado);
  return NextResponse.json({ ok: true, id: guardado.data.semanaId, avisos, banda: WORKBOOK_CONSTANTS.critMax });
}

export async function PATCH(request: Request) {
  const ctx = await withWriteAuth(request);
  if (ctx instanceof Response) return ctx;
  const id = typeof ctx.body.semana_id === 'string' ? ctx.body.semana_id : '';
  const capacidad = Number(ctx.body.capacidad_m3);
  if (!id) return badRequest('semana_id requerido');
  if (!Number.isFinite(capacidad) || capacidad <= 0) return badRequest('Indicá la capacidad del furgón');
  return respuesta(await actualizarCapacidad(createServiceRoleClient(), id, capacidad));
}
