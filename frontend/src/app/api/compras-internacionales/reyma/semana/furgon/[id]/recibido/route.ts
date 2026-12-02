import { NextResponse } from 'next/server';
import { badRequest, withWriteAuth } from '../../../../lib';
import { createServiceRoleClient } from '@/lib/supabase/server';
import { marcarRecibido } from '../../../store';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await withWriteAuth(request);
  if (auth instanceof Response) return auth;
  const { id } = await ctx.params;
  const fecha = typeof auth.body.fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(auth.body.fecha)
    ? auth.body.fecha
    : new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return badRequest('fecha inválida');
  const r = await marcarRecibido(createServiceRoleClient(), id, fecha);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true });
}
