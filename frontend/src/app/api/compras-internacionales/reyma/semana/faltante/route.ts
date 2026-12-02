import { NextResponse } from 'next/server';
import { badRequest, withWriteAuth } from '../../lib';
import { createServiceRoleClient } from '@/lib/supabase/server';
import { pasarFaltante } from '../store';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const ctx = await withWriteAuth(request);
  if (ctx instanceof Response) return ctx;
  const semanaId = typeof ctx.body.semana_id === 'string' ? ctx.body.semana_id : '';
  const codigo = typeof ctx.body.codigo === 'string' ? ctx.body.codigo : '';
  const cajas = Number(ctx.body.cajas);
  const cubicaje = Number(ctx.body.cubicaje);
  if (!semanaId || !codigo) return badRequest('semana_id y codigo requeridos');
  if (!Number.isFinite(cajas) || cajas <= 0 || !Number.isFinite(cubicaje) || cubicaje <= 0) {
    return badRequest('cajas y cubicaje tienen que ser números mayores que cero');
  }
  const r = await pasarFaltante(createServiceRoleClient(), semanaId, codigo, cajas, cubicaje);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true });
}
