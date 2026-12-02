import { NextResponse } from 'next/server';
import { autor, badRequest, withWriteAuth } from '../../lib';
import { createServiceRoleClient } from '@/lib/supabase/server';
import { guardarSolos } from '../store';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const ctx = await withWriteAuth(request);
  if (ctx instanceof Response) return ctx;
  if (!Array.isArray(ctx.body.codigos)) return badRequest('codigos tiene que ser una lista');
  const codigos = ctx.body.codigos.filter((c): c is string => typeof c === 'string');
  const r = await guardarSolos(createServiceRoleClient(), codigos, autor(ctx.user));
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true, codigos });
}
