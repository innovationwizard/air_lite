import { NextResponse } from 'next/server';
import { parejasDeLista } from '@/app/(authenticated)/compras-internacionales/reyma-vivo/agruparFurgones';
import { badRequest, withWriteAuth } from '../../lib';
import { createServiceRoleClient } from '@/lib/supabase/server';
import { cortarEnSemana } from '../store';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const ctx = await withWriteAuth(request);
  if (ctx instanceof Response) return ctx;
  const semanaId = typeof ctx.body.semana_id === 'string' ? ctx.body.semana_id : '';
  const codigo = typeof ctx.body.codigo === 'string' ? ctx.body.codigo : '';
  const numero = Number(ctx.body.numero);
  const cajas = Number(ctx.body.cajas);
  if (!semanaId || !codigo) return badRequest('semana_id y codigo requeridos');
  if (!Number.isInteger(numero) || numero < 1) return badRequest('numero de furgón inválido');
  if (!Number.isFinite(cajas) || cajas < 0) return badRequest('Las cajas no pueden ser negativas');
  const r = await cortarEnSemana(createServiceRoleClient(), semanaId, numero, codigo, cajas, parejasDeLista(ctx.body.parejas));
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true });
}
