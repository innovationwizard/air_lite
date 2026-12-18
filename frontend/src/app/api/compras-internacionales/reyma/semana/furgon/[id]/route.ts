import { NextResponse } from 'next/server';
import { parejasDeLista } from '@/app/(authenticated)/compras-internacionales/reyma-vivo/agruparFurgones';
import { badRequest, withWriteAuth } from '../../../lib';
import { createServiceRoleClient } from '@/lib/supabase/server';
import { actualizarFurgon } from '../../store';
import { DESTINOS } from '@/lib/reyma/destinos';

export const dynamic = 'force-dynamic';

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await withWriteAuth(request);
  if (auth instanceof Response) return auth;
  const { id } = await ctx.params;
  const body = auth.body;
  const destino = typeof body.destino === 'string' ? body.destino : undefined;
  if (destino && !DESTINOS.some((d) => d.id === destino)) return badRequest('destino inválido');
  const lineas = Array.isArray(body.lineas)
    ? body.lineas.flatMap((l) => {
        if (!l || typeof l !== 'object') return [];
        const row = l as { codigo?: unknown; cajas?: unknown };
        if (typeof row.codigo !== 'string' || !Number.isFinite(Number(row.cajas))) return [];
        return [{ codigo: row.codigo, cajas: Number(row.cajas) }];
      })
    : undefined;
  const r = await actualizarFurgon(createServiceRoleClient(), id, {
    dia: body.dia === null || typeof body.dia === 'string' ? body.dia as string | null : undefined,
    destino,
    cliente: body.cliente === null || typeof body.cliente === 'string' ? body.cliente as string | null : undefined,
    nota: typeof body.nota === 'string' ? body.nota : undefined,
    lineas,
    parejas: parejasDeLista(body.parejas),
  });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true });
}
