import { NextResponse } from 'next/server';
import { parejasDeLista } from '@/app/(authenticated)/compras-internacionales/reyma-vivo/agruparFurgones';
import { badRequest, withWriteAuth } from '../../lib';
import { createServiceRoleClient } from '@/lib/supabase/server';
import { rearmarEnSemana } from '../store';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const ctx = await withWriteAuth(request);
  if (ctx instanceof Response) return ctx;
  const semanaId = typeof ctx.body.semana_id === 'string' ? ctx.body.semana_id : '';
  const desde = Number(ctx.body.numero);
  if (!semanaId) return badRequest('semana_id requerido');
  if (!Number.isInteger(desde) || desde < 1) return badRequest('numero de furgón inválido');
  const crudas = Array.isArray(ctx.body.lineas) ? ctx.body.lineas : [];
  const ordenadas: { codigo: string; cajas: number; cubicaje: number; cobertura: number }[] = [];
  for (const raw of crudas) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const codigo = typeof r.codigo === 'string' ? r.codigo : '';
    const cajas = Number(r.cajas);
    const cubicaje = Number(r.m3);
    const cobertura = Number(r.cobertura);
    if (!codigo || !Number.isFinite(cajas) || !Number.isFinite(cubicaje) || !Number.isFinite(cobertura)) continue;
    ordenadas.push({ codigo, cajas, cubicaje, cobertura });
  }
  ordenadas.sort((a, b) => a.cobertura - b.cobertura);
  const codigosSolo = Array.isArray(ctx.body.codigos_solo)
    ? ctx.body.codigos_solo.filter((c): c is string => typeof c === 'string')
    : [];
  const r = await rearmarEnSemana(createServiceRoleClient(), {
    semanaId,
    desde,
    orden: ordenadas,
    codigosSolo,
    parejas: parejasDeLista(ctx.body.parejas),
  });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true, avisos: r.data.avisos, sugerido: r.data.sugerido });
}
