/**
 * Lectura y escritura de la semana. La propuesta la arma `proponerSemana`;
 * acá sólo se guarda y se cambia de estado.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  aplicarCorte,
  moverLinea,
  rearmarDesde,
  rellenoDe,
  lineasConPareja,
  socioDe,
  validarParejas,
  CODIGO_RELLENO,
  PAREJA_INICIAL,
  type FurgonCorte,
  type LineaCorte,
  type ParejaCajas,
} from '@/app/(authenticated)/compras-internacionales/reyma-vivo/agruparFurgones';
import type { PlanFurgon } from '@/app/(authenticated)/compras-internacionales/reyma-vivo/planificacion';
import { cabeEnFurgon, DESTINO_DIRECTA, rechazoDeEnlace } from '@/app/(authenticated)/compras-internacionales/reyma-vivo/semana';

export interface SemanaRow {
  id: string;
  corte: string;
  estado: 'abierta' | 'enviada' | 'cerrada';
  capacidad_m3: number;
  dias: string[];
  max_por_dia: number;
  autor: string;
  created_at: string;
  enviada_at: string | null;
  cerrada_at: string | null;
}

export interface LineaRow {
  id: string;
  furgon_id: string;
  codigo: string;
  cajas_propuestas: number;
  cajas: number;
  cubicaje: number;
}

export interface FurgonRow {
  id: string;
  semana_id: string;
  numero: number;
  dia: string | null;
  dedicado: boolean;
  destino: string;
  cliente: string | null;
  estado: string;
  folio_fiscal: string | null;
  recibido_el: string | null;
  nota: string | null;
  lineas: LineaRow[];
}

export type StoreResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

function fail(status: number, error: string): StoreResult<never> {
  return { ok: false, status, error };
}

function tablaAusente(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === '42P01' || error.code === 'PGRST205'
    || (error.message ?? '').includes('reyma_semana')
    || (error.message ?? '').includes('reyma_furgon')
    || (error.message ?? '').includes('reyma_lista_solo')
    || (error.message ?? '').includes('reyma_lista_pareja');
}

interface FurgonEscritura {
  no: number;
  dia: string | null;
  dedicado: boolean;
  lineas: { codigo: string; cajas: number; cubicaje: number }[];
}

function falloEscritura(error: { code?: string; message?: string }): StoreResult<never> {
  const code = error.code ?? '';
  const message = (error.message ?? '').replace(/^ERROR:\s*/, '');
  if (code === 'PGRST202' || message.includes('reyma_guardar_propuesta') || message.includes('reyma_rearmar_desde')) {
    return fail(503, 'Falta guardar la semana en una sola escritura. Corré la migración.');
  }
  if (code === 'P0001') return fail(409, message);
  if (code === 'P0002') return fail(404, message);
  return fail(500, message || 'No se pudo guardar la semana');
}

export async function leerUltimaSemana(
  db: SupabaseClient,
): Promise<StoreResult<{ semana: SemanaRow | null; furgones: FurgonRow[] }>> {
  const { data: semanas, error } = await db
    .from('reyma_semana')
    .select('id, corte, estado, capacidad_m3, dias, max_por_dia, autor, created_at, enviada_at, cerrada_at')
    .order('corte', { ascending: false })
    .limit(1);
  if (error) {
    if (tablaAusente(error)) return { ok: true, data: { semana: null, furgones: [] } };
    return fail(500, error.message);
  }
  const semana = (semanas?.[0] as SemanaRow | undefined) ?? null;
  if (!semana) return { ok: true, data: { semana: null, furgones: [] } };
  const furgones = await leerFurgones(db, semana.id);
  if (!furgones.ok) return furgones;
  return { ok: true, data: { semana, furgones: furgones.data } };
}

async function leerFurgones(db: SupabaseClient, semanaId: string): Promise<StoreResult<FurgonRow[]>> {
  const { data, error } = await db
    .from('reyma_furgon')
    .select('id, semana_id, numero, dia, dedicado, destino, cliente, estado, folio_fiscal, recibido_el, nota, reyma_furgon_linea(id, furgon_id, codigo, cajas_propuestas, cajas, cubicaje)')
    .eq('semana_id', semanaId)
    .order('numero', { ascending: true });
  if (error) return fail(500, error.message);
  const furgones: FurgonRow[] = (data ?? []).map((f) => {
    const raw = f as FurgonRow & { reyma_furgon_linea?: LineaRow[] };
    const { reyma_furgon_linea: lineas, ...rest } = raw;
    return { ...rest, lineas: lineas ?? [] };
  });
  return { ok: true, data: furgones };
}

export async function guardarPropuesta(
  db: SupabaseClient,
  input: {
    corte: string;
    capacidad: number;
    dias: string[];
    maxPorDia: number;
    autor: string;
    furgones: PlanFurgon[];
    cubicaje: Map<string, number>;
  },
): Promise<StoreResult<{ semanaId: string }>> {
  const escritos: FurgonEscritura[] = input.furgones.map((f) => ({
    no: f.no,
    dia: f.dia,
    dedicado: f.dedicado,
    lineas: f.lineas.map((l) => ({
      codigo: l.cod,
      cajas: l.cajas,
      cubicaje: input.cubicaje.get(l.cod) ?? l.cubicaje,
    })),
  }));
  const { data, error } = await db.rpc('reyma_guardar_propuesta', {
    p_corte: input.corte,
    p_capacidad: input.capacidad,
    p_dias: input.dias,
    p_max_por_dia: input.maxPorDia,
    p_autor: input.autor,
    p_furgones: escritos,
  });
  if (error) return falloEscritura(error);
  if (typeof data !== 'string' || data === '') return fail(500, 'No se obtuvo la semana');
  return { ok: true, data: { semanaId: data } };
}

export async function actualizarCapacidad(
  db: SupabaseClient,
  semanaId: string,
  capacidad: number,
): Promise<StoreResult<null>> {
  const semana = await exigirSemana(db, semanaId);
  if (!semana.ok) return semana;
  if (semana.data.estado === 'cerrada') return fail(409, 'La semana está cerrada');
  const { error } = await db.from('reyma_semana').update({ capacidad_m3: capacidad }).eq('id', semanaId);
  if (error) return fail(500, error.message);
  return { ok: true, data: null };
}

async function exigirSemana(db: SupabaseClient, id: string): Promise<StoreResult<SemanaRow>> {
  const { data, error } = await db.from('reyma_semana').select('*').eq('id', id).maybeSingle();
  if (error) return fail(500, error.message);
  if (!data) return fail(404, 'No está esa semana');
  return { ok: true, data: data as SemanaRow };
}

export async function actualizarFurgon(
  db: SupabaseClient,
  furgonId: string,
  patch: {
    dia?: string | null;
    destino?: string;
    cliente?: string | null;
    nota?: string | null;
    lineas?: { codigo: string; cajas: number }[];
    parejas?: ParejaCajas[];
  },
): Promise<StoreResult<null>> {
  const { data: f, error } = await db.from('reyma_furgon').select('id, estado, folio_fiscal, destino').eq('id', furgonId).maybeSingle();
  if (error) return fail(500, error.message);
  if (!f) return fail(404, 'No está ese furgón');
  if (f.folio_fiscal || f.estado === 'facturado' || f.estado === 'recibido') {
    return fail(409, 'Ese furgón ya tiene factura');
  }
  const destino = patch.destino ?? f.destino;
  const cliente = patch.cliente === undefined ? undefined : patch.cliente;
  if (destino === DESTINO_DIRECTA && !(cliente && cliente.trim())) {
    const { data: actual } = await db.from('reyma_furgon').select('cliente').eq('id', furgonId).single();
    if (!(actual?.cliente && String(actual.cliente).trim()) && !(cliente && cliente.trim())) {
      return fail(400, 'La entrega directa lleva el nombre del cliente');
    }
  }
  const cambio: Record<string, unknown> = {};
  if (patch.dia !== undefined) cambio.dia = patch.dia;
  if (patch.destino !== undefined) cambio.destino = patch.destino;
  if (patch.cliente !== undefined) cambio.cliente = patch.cliente?.trim() || null;
  if (patch.nota !== undefined) cambio.nota = patch.nota;
  let editoCajas = false;
  if (patch.lineas) {
    const { data: actuales, error: leErr } = await db.from('reyma_furgon_linea').select('codigo').eq('furgon_id', furgonId);
    if (leErr) return fail(500, leErr.message);
    const presentes = new Set((actuales ?? []).map((l) => String(l.codigo)));
    const lista = patch.parejas !== undefined ? { ok: true as const, data: patch.parejas } : await parejasEfectivas(db);
    if (!lista.ok) return lista;
    const igualadas = lineasConPareja(patch.lineas, presentes, lista.data);
    if (!igualadas.ok) return fail(400, igualadas.error);
    for (const l of igualadas.lineas) {
      const { data: prev } = await db.from('reyma_furgon_linea').select('cajas_propuestas').eq('furgon_id', furgonId).eq('codigo', l.codigo).maybeSingle();
      if (!prev) return fail(404, `El furgón no tiene ${l.codigo}`);
      if (Number(prev.cajas_propuestas) !== l.cajas) editoCajas = true;
      const { error: upErr } = await db.from('reyma_furgon_linea').update({ cajas: l.cajas }).eq('furgon_id', furgonId).eq('codigo', l.codigo);
      if (upErr) return fail(500, upErr.message);
    }
  }
  if (editoCajas) cambio.estado = 'editado';
  if (Object.keys(cambio).length > 0) {
    const { error: upErr } = await db.from('reyma_furgon').update(cambio).eq('id', furgonId);
    if (upErr) return fail(500, upErr.message);
  }
  return { ok: true, data: null };
}

export async function enviarSemana(db: SupabaseClient, semanaId: string): Promise<StoreResult<null>> {
  const semana = await exigirSemana(db, semanaId);
  if (!semana.ok) return semana;
  if (semana.data.estado === 'cerrada') return fail(409, 'La semana está cerrada');
  const ahora = new Date().toISOString();
  const { error } = await db.from('reyma_semana').update({ estado: 'enviada', enviada_at: semana.data.enviada_at ?? ahora }).eq('id', semanaId);
  if (error) return fail(500, error.message);
  const { error: fErr } = await db.from('reyma_furgon').update({ estado: 'enviado' }).eq('semana_id', semanaId).in('estado', ['propuesto', 'editado']);
  if (fErr) return fail(500, fErr.message);
  return { ok: true, data: null };
}

export async function cerrarSemana(db: SupabaseClient, semanaId: string, forzar: boolean): Promise<StoreResult<null>> {
  const semana = await exigirSemana(db, semanaId);
  if (!semana.ok) return semana;
  const furgones = await leerFurgones(db, semanaId);
  if (!furgones.ok) return furgones;
  const abiertos = furgones.data.filter((f) => f.estado !== 'facturado' && f.estado !== 'recibido');
  if (abiertos.length > 0 && !forzar) {
    return fail(409, 'Quedan furgones sin factura. Confirmá si los dejás atrás.');
  }
  const { error } = await db.from('reyma_semana').update({ estado: 'cerrada', cerrada_at: new Date().toISOString() }).eq('id', semanaId);
  if (error) return fail(500, error.message);
  return { ok: true, data: null };
}

export async function enlazarFactura(
  db: SupabaseClient,
  furgonId: string,
  folio: string,
  destinoFactura: string | null,
): Promise<StoreResult<null>> {
  const { data: f, error } = await db.from('reyma_furgon').select('id, folio_fiscal, destino, estado').eq('id', furgonId).maybeSingle();
  if (error) return fail(500, error.message);
  if (!f) return fail(404, 'No está ese furgón');
  const { data: otro } = await db.from('reyma_furgon').select('id').eq('folio_fiscal', folio).maybeSingle();
  const rechazo = rechazoDeEnlace(
    { folio: f.folio_fiscal },
    { folio, furgonId: otro && otro.id !== furgonId ? otro.id : null },
  );
  if (rechazo) return fail(409, rechazo);
  if (f.estado !== 'enviado' && f.estado !== 'editado') {
    return fail(409, 'Mandá la semana antes de colgarle una factura');
  }
  if (destinoFactura && destinoFactura !== f.destino) {
    return fail(409, `El furgón va a ${f.destino} y la factura está marcada ${destinoFactura}.`);
  }
  const { error: upErr } = await db.from('reyma_furgon').update({
    folio_fiscal: folio,
    estado: 'facturado',
  }).eq('id', furgonId);
  if (upErr) return fail(500, upErr.message);
  return { ok: true, data: null };
}

export async function marcarRecibido(db: SupabaseClient, furgonId: string, fecha: string): Promise<StoreResult<null>> {
  const { data: f, error } = await db.from('reyma_furgon').select('id, estado, destino, folio_fiscal').eq('id', furgonId).maybeSingle();
  if (error) return fail(500, error.message);
  if (!f) return fail(404, 'No está ese furgón');
  if (f.destino === DESTINO_DIRECTA) return fail(409, 'La entrega directa no entra a patio');
  if (f.estado !== 'facturado' && f.estado !== 'recibido') return fail(409, 'Primero tiene que tener factura');
  const { error: upErr } = await db.from('reyma_furgon').update({ estado: 'recibido', recibido_el: fecha }).eq('id', furgonId);
  if (upErr) return fail(500, upErr.message);
  if (f.folio_fiscal) {
    const { error: facErr } = await db.from('reyma_facturas_pdf').update({ recibida: true }).eq('folio_fiscal', f.folio_fiscal);
    if (facErr) return fail(500, facErr.message);
  }
  return { ok: true, data: null };
}

export async function pasarFaltante(
  db: SupabaseClient,
  semanaId: string,
  codigo: string,
  cajas: number,
  cubicaje: number,
): Promise<StoreResult<null>> {
  const semana = await exigirSemana(db, semanaId);
  if (!semana.ok) return semana;
  const furgones = await leerFurgones(db, semanaId);
  if (!furgones.ok) return furgones;
  const abiertos = furgones.data.filter((f) => !f.folio_fiscal && (f.estado === 'enviado' || f.estado === 'editado' || f.estado === 'propuesto'));
  const ultimo = abiertos[abiertos.length - 1];
  if (!ultimo) return fail(409, 'No queda un furgón sin factura');
  const lista = await parejasEfectivas(db);
  if (!lista.ok) return lista;
  const socio = socioDe(lista.data, codigo);
  const cubSocio = socio
    ? Number(furgones.data.flatMap((f) => f.lineas).find((l) => l.codigo === socio)?.cubicaje)
    : 0;
  if (socio && !(cubSocio > 0)) {
    return fail(400, `${codigo} viaja en pareja con ${socio} y ese código no está en la semana`);
  }
  const extra = cajas * cubicaje + (socio ? cajas * cubSocio : 0);
  const m3Actual = ultimo.lineas.reduce((s, l) => s + Number(l.cajas) * Number(l.cubicaje), 0);
  if (!cabeEnFurgon(m3Actual, extra, Number(semana.data.capacidad_m3))) {
    return fail(409, socio
      ? 'La pareja no cabe junta en el último furgón. Subí la capacidad o dejalas fuera.'
      : 'No cabe en el último furgón. Subí la capacidad o dejalas fuera.');
  }
  const subir = socio ? [{ codigo, cajas, cubicaje }, { codigo: socio, cajas, cubicaje: cubSocio }] : [{ codigo, cajas, cubicaje }];
  for (const item of subir) {
    const ya = ultimo.lineas.find((l) => l.codigo === item.codigo);
    if (ya) {
      const { error } = await db.from('reyma_furgon_linea').update({ cajas: Number(ya.cajas) + item.cajas }).eq('id', ya.id);
      if (error) return fail(500, error.message);
    } else {
      const { error } = await db.from('reyma_furgon_linea').insert({
        furgon_id: ultimo.id,
        codigo: item.codigo,
        cajas_propuestas: 0,
        cajas: item.cajas,
        cubicaje: item.cubicaje,
      });
      if (error) return fail(500, error.message);
    }
  }
  if (ultimo.estado === 'enviado' || ultimo.estado === 'propuesto') {
    await db.from('reyma_furgon').update({ estado: 'editado' }).eq('id', ultimo.id);
  }
  return { ok: true, data: null };
}

export interface LineaNoConfirmada {
  codigo: string;
  corte: string;
  numero: number;
  cajas: number;
  destino: string;
}

export async function noConfirmadoPorDestino(
  db: SupabaseClient,
): Promise<{ porDestino: Map<string, Map<string, number>>; lineas: LineaNoConfirmada[] }> {
  const porDestino = new Map<string, Map<string, number>>();
  const lineas: LineaNoConfirmada[] = [];
  const { data, error } = await db
    .from('reyma_furgon')
    .select('numero, destino, estado, folio_fiscal, reyma_semana!inner(estado, corte), reyma_furgon_linea(codigo, cajas)')
    .in('estado', ['enviado', 'editado'])
    .is('folio_fiscal', null);
  if (error || !data) return { porDestino, lineas };
  for (const row of data) {
    const sem = row.reyma_semana as { estado?: string; corte?: string } | { estado?: string; corte?: string }[] | null;
    const semana = Array.isArray(sem) ? sem[0] : sem;
    if (semana?.estado !== 'enviada') continue;
    if (row.destino === DESTINO_DIRECTA) continue;
    const mapa = porDestino.get(row.destino) ?? new Map<string, number>();
    for (const l of (row.reyma_furgon_linea ?? []) as { codigo: string; cajas: number }[]) {
      const cajas = Number(l.cajas);
      mapa.set(l.codigo, (mapa.get(l.codigo) ?? 0) + cajas);
      lineas.push({
        codigo: l.codigo,
        corte: String(semana.corte ?? '').slice(0, 10),
        numero: Number(row.numero),
        cajas,
        destino: row.destino,
      });
    }
    porDestino.set(row.destino, mapa);
  }
  return { porDestino, lineas };
}

export async function leerSolos(
  db: SupabaseClient,
): Promise<StoreResult<{ definidos: boolean; codigos: string[] }>> {
  const { data, error } = await db.from('reyma_lista_solo').select('codigos').eq('id', 1).maybeSingle();
  if (error) {
    if (tablaAusente(error)) return { ok: true, data: { definidos: false, codigos: [] } };
    return fail(500, error.message);
  }
  if (!data) return { ok: true, data: { definidos: false, codigos: [] } };
  const codigos = Array.isArray(data.codigos) ? data.codigos.filter((c): c is string => typeof c === 'string' && c.trim() !== '') : [];
  return { ok: true, data: { definidos: true, codigos } };
}

export async function leerParejas(
  db: SupabaseClient,
): Promise<StoreResult<{ definidos: boolean; parejas: ParejaCajas[] }>> {
  const { data, error } = await db.from('reyma_lista_pareja').select('parejas').eq('id', 1).maybeSingle();
  if (error) {
    if (tablaAusente(error)) return { ok: true, data: { definidos: false, parejas: [] } };
    return fail(500, error.message);
  }
  if (!data) return { ok: true, data: { definidos: false, parejas: [] } };
  const crudas = Array.isArray(data.parejas) ? data.parejas : [];
  const parejas: ParejaCajas[] = [];
  for (const item of crudas) {
    if (!item || typeof item !== 'object') continue;
    const o = item as { a?: unknown; b?: unknown };
    if (typeof o.a === 'string' && typeof o.b === 'string') parejas.push({ a: o.a, b: o.b });
  }
  return { ok: true, data: { definidos: true, parejas } };
}

async function parejasEfectivas(db: SupabaseClient): Promise<StoreResult<ParejaCajas[]>> {
  const leidas = await leerParejas(db);
  if (!leidas.ok) return leidas;
  if (!leidas.data.definidos) return { ok: true, data: [{ ...PAREJA_INICIAL }] };
  return { ok: true, data: leidas.data.parejas };
}

export async function guardarParejas(
  db: SupabaseClient,
  parejas: ParejaCajas[],
  autorNombre: string,
): Promise<StoreResult<null>> {
  const limpias = validarParejas(parejas);
  if (!limpias.ok) return fail(400, limpias.error);
  const { error } = await db.from('reyma_lista_pareja').upsert({
    id: 1,
    parejas: limpias.parejas,
    autor: autorNombre,
    updated_at: new Date().toISOString(),
  });
  if (error) {
    if (tablaAusente(error)) return fail(503, 'Falta la tabla de parejas. Corré la migración.');
    return fail(500, error.message);
  }
  return { ok: true, data: null };
}

export async function guardarSolos(
  db: SupabaseClient,
  codigos: string[],
  autorNombre: string,
): Promise<StoreResult<null>> {
  const limpios = [...new Set(codigos.map((c) => c.trim()).filter(Boolean))];
  const { error } = await db.from('reyma_lista_solo').upsert({
    id: 1,
    codigos: limpios,
    autor: autorNombre,
    updated_at: new Date().toISOString(),
  });
  if (error) {
    if (tablaAusente(error)) return fail(503, 'Falta la tabla de códigos que viajan solos. Corré la migración.');
    return fail(500, error.message);
  }
  return { ok: true, data: null };
}

function aCorte(furgones: FurgonRow[]): FurgonCorte[] {
  return furgones.map((f) => ({
    numero: f.numero,
    dia: f.dia,
    dedicado: f.dedicado,
    lineas: f.lineas.map((l): LineaCorte => ({
      codigo: l.codigo,
      cajas: Number(l.cajas),
      cajasPropuestas: Number(l.cajas_propuestas),
      cubicaje: Number(l.cubicaje),
    })),
  }));
}

async function persistirLineas(
  db: SupabaseClient,
  anterior: FurgonRow,
  lineas: LineaCorte[],
): Promise<StoreResult<null>> {
  if (anterior.folio_fiscal) return fail(409, 'Ese furgón ya tiene factura');
  const quedan = new Set(lineas.map((l) => l.codigo));
  for (const l of anterior.lineas) {
    if (!quedan.has(l.codigo)) {
      const { error } = await db.from('reyma_furgon_linea').delete().eq('id', l.id);
      if (error) return fail(500, error.message);
    }
  }
  for (const l of lineas) {
    const previa = anterior.lineas.find((x) => x.codigo === l.codigo);
    if (!previa) {
      const { error } = await db.from('reyma_furgon_linea').insert({
        furgon_id: anterior.id,
        codigo: l.codigo,
        cajas_propuestas: l.cajasPropuestas,
        cajas: l.cajas,
        cubicaje: l.cubicaje,
      });
      if (error) return fail(500, error.message);
    } else if (Number(previa.cajas) !== l.cajas || Number(previa.cajas_propuestas) !== l.cajasPropuestas) {
      const { error } = await db.from('reyma_furgon_linea').update({
        cajas: l.cajas,
        cajas_propuestas: l.cajasPropuestas,
      }).eq('id', previa.id);
      if (error) return fail(500, error.message);
    }
  }
  if (anterior.estado === 'propuesto' || anterior.estado === 'enviado') {
    const { error } = await db.from('reyma_furgon').update({ estado: 'editado' }).eq('id', anterior.id);
    if (error) return fail(500, error.message);
  }
  return { ok: true, data: null };
}

export async function cortarEnSemana(
  db: SupabaseClient,
  semanaId: string,
  numero: number,
  codigo: string,
  cajas: number,
  parejas?: ParejaCajas[],
): Promise<StoreResult<null>> {
  const semana = await exigirSemana(db, semanaId);
  if (!semana.ok) return semana;
  if (semana.data.estado === 'cerrada') return fail(409, 'La semana está cerrada');
  const furgones = await leerFurgones(db, semanaId);
  if (!furgones.ok) return furgones;
  const lista = parejas !== undefined ? { ok: true as const, data: parejas } : await parejasEfectivas(db);
  if (!lista.ok) return lista;
  const corte = aplicarCorte(aCorte(furgones.data), numero, codigo, cajas, lista.data);
  if (!corte.ok) return fail(400, corte.error);
  for (const nuevo of corte.furgones) {
    const anterior = furgones.data.find((f) => f.numero === nuevo.numero);
    if (!anterior) continue;
    const igual = anterior.lineas.length === nuevo.lineas.length
      && anterior.lineas.every((l, i) => l.codigo === nuevo.lineas[i].codigo && Number(l.cajas) === nuevo.lineas[i].cajas);
    if (igual) continue;
    const escrito = await persistirLineas(db, anterior, nuevo.lineas);
    if (!escrito.ok) return escrito;
  }
  return { ok: true, data: null };
}

export async function moverEnSemana(
  db: SupabaseClient,
  semanaId: string,
  desde: number,
  codigo: string,
  hacia: number | null,
  parejas?: ParejaCajas[],
): Promise<StoreResult<null>> {
  const semana = await exigirSemana(db, semanaId);
  if (!semana.ok) return semana;
  if (semana.data.estado === 'cerrada') return fail(409, 'La semana está cerrada');
  const furgones = await leerFurgones(db, semanaId);
  if (!furgones.ok) return furgones;
  const lista = parejas !== undefined ? { ok: true as const, data: parejas } : await parejasEfectivas(db);
  if (!lista.ok) return lista;
  const movido = moverLinea(aCorte(furgones.data), desde, codigo, hacia, lista.data);
  if (!movido.ok) return fail(400, movido.error);
  for (const nuevo of movido.furgones) {
    const anterior = furgones.data.find((f) => f.numero === nuevo.numero);
    if (!anterior) continue;
    const igual = anterior.lineas.length === nuevo.lineas.length
      && anterior.lineas.every((l, i) => l.codigo === nuevo.lineas[i].codigo && Number(l.cajas) === nuevo.lineas[i].cajas);
    if (igual) continue;
    if (anterior.folio_fiscal) return fail(409, 'Ese furgón ya tiene factura');
    const escrito = await persistirLineas(db, anterior, nuevo.lineas);
    if (!escrito.ok) return escrito;
  }
  return { ok: true, data: null };
}

export async function rearmarEnSemana(
  db: SupabaseClient,
  input: {
    semanaId: string;
    desde: number;
    orden: { codigo: string; cajas: number; cubicaje: number }[];
    codigosSolo: string[];
    parejas?: ParejaCajas[];
  },
): Promise<StoreResult<{ avisos: string[]; sugerido: number }>> {
  const semana = await exigirSemana(db, input.semanaId);
  if (!semana.ok) return semana;
  if (semana.data.estado === 'cerrada') return fail(409, 'La semana está cerrada');
  const furgones = await leerFurgones(db, input.semanaId);
  if (!furgones.ok) return furgones;
  const cola = furgones.data.filter((f) => f.numero >= input.desde);
  if (cola.some((f) => f.folio_fiscal)) return fail(409, 'Hay un furgón con factura de aquí en adelante');
  const congelados = aCorte(furgones.data.filter((f) => f.numero < input.desde));
  const lista = input.parejas !== undefined ? { ok: true as const, data: input.parejas } : await parejasEfectivas(db);
  if (!lista.ok) return lista;
  const packed = rearmarDesde(input.orden, congelados, {
    capacidadM3: Number(semana.data.capacidad_m3),
    dias: semana.data.dias,
    maxPorDia: semana.data.max_por_dia,
    codigosSolo: input.codigosSolo,
    parejas: lista.data,
    relleno: rellenoDe(input.orden.find((l) => l.codigo === CODIGO_RELLENO)?.cubicaje),
  });
  const escritos: FurgonEscritura[] = packed.furgones.map((f) => ({
    no: f.no,
    dia: f.dia,
    dedicado: f.dedicado,
    lineas: f.lineas.map((l) => ({
      codigo: l.codigo,
      cajas: l.cajas,
      cubicaje: l.cubicaje,
    })),
  }));
  const { error } = await db.rpc('reyma_rearmar_desde', {
    p_semana_id: input.semanaId,
    p_desde: input.desde,
    p_furgones: escritos,
  });
  if (error) return falloEscritura(error);
  return { ok: true, data: { avisos: packed.avisos, sugerido: packed.sugerido } };
}
