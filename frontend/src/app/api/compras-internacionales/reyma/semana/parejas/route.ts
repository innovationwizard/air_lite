import { NextResponse } from 'next/server';
import { parejasDeLista } from '@/app/(authenticated)/compras-internacionales/reyma-vivo/agruparFurgones';
import { autor, badRequest, withWriteAuth } from '../../lib';
import { createServiceRoleClient } from '@/lib/supabase/server';
import { guardarParejas } from '../store';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const ctx = await withWriteAuth(request);
  if (ctx instanceof Response) return ctx;
  const parejas = parejasDeLista(ctx.body.parejas);
  if (!parejas) return badRequest('parejas tiene que ser una lista');
  const r = await guardarParejas(createServiceRoleClient(), parejas, autor(ctx.user));
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true, parejas });
}
