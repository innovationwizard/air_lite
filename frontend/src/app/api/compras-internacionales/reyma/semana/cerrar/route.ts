import { NextResponse } from 'next/server';
import { badRequest, withWriteAuth } from '../../lib';
import { createServiceRoleClient } from '@/lib/supabase/server';
import { cerrarSemana } from '../store';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const ctx = await withWriteAuth(request);
  if (ctx instanceof Response) return ctx;
  const id = typeof ctx.body.semana_id === 'string' ? ctx.body.semana_id : '';
  if (!id) return badRequest('semana_id requerido');
  const r = await cerrarSemana(createServiceRoleClient(), id, ctx.body.forzar === true);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true });
}
