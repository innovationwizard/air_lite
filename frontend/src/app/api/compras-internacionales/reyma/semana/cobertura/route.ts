import { NextResponse } from 'next/server';
import { autor, badRequest, withWriteAuth } from '../../lib';
import { createServiceRoleClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/** Alexis fija la zona de un código. El motor no la cambia solo. */
export async function POST(request: Request) {
  const ctx = await withWriteAuth(request);
  if (ctx instanceof Response) return ctx;
  const codigo = typeof ctx.body.codigo === 'string' ? ctx.body.codigo.trim() : '';
  const semanas = Number(ctx.body.semanas);
  if (!codigo) return badRequest('codigo requerido');
  if (!Number.isFinite(semanas) || semanas <= 0) return badRequest('semanas tiene que ser mayor que cero');
  const db = createServiceRoleClient();
  if (ctx.body.quitar === true) {
    const { error } = await db.from('reyma_cobertura_override').delete().eq('codigo', codigo);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }
  const { error } = await db.from('reyma_cobertura_override').upsert({
    codigo,
    semanas,
    autor: autor(ctx.user),
    created_at: new Date().toISOString(),
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
