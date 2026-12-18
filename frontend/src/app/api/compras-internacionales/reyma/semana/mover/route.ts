import { NextResponse } from 'next/server';
import { parejasDeLista } from '@/app/(authenticated)/compras-internacionales/reyma-vivo/agruparFurgones';
import { badRequest, withWriteAuth } from '../../lib';
import { createServiceRoleClient } from '@/lib/supabase/server';
import { moverEnSemana } from '../store';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const ctx = await withWriteAuth(request);
  if (ctx instanceof Response) return ctx;
  const semanaId = typeof ctx.body.semana_id === 'string' ? ctx.body.semana_id : '';
  const codigo = typeof ctx.body.codigo === 'string' ? ctx.body.codigo : '';
  const desde = Number(ctx.body.desde);
  const hacia = ctx.body.hacia === null ? null : Number(ctx.body.hacia);
  if (!semanaId || !codigo) return badRequest('semana_id y codigo requeridos');
  if (!Number.isInteger(desde) || desde < 1) return badRequest('furgón de origen inválido');
  if (hacia !== null && (!Number.isInteger(hacia) || hacia < 1)) return badRequest('furgón de destino inválido');
  const r = await moverEnSemana(createServiceRoleClient(), semanaId, desde, codigo, hacia, parejasDeLista(ctx.body.parejas));
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true });
}
