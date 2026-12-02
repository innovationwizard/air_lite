import { NextResponse } from 'next/server';
import { badRequest, withWriteAuth } from '../../../../lib';
import { createServiceRoleClient } from '@/lib/supabase/server';
import { enlazarFactura } from '../../../store';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await withWriteAuth(request);
  if (auth instanceof Response) return auth;
  const { id } = await ctx.params;
  const folio = typeof auth.body.folio_fiscal === 'string' ? auth.body.folio_fiscal.trim() : '';
  if (!folio) return badRequest('folio_fiscal requerido');
  const db = createServiceRoleClient();
  const { data: pdf } = await db.from('reyma_facturas_pdf').select('destino').eq('folio_fiscal', folio).limit(1).maybeSingle();
  if (!pdf) return NextResponse.json({ error: 'Esa factura no está cargada' }, { status: 404 });
  const r = await enlazarFactura(db, id, folio, pdf.destino);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true });
}
