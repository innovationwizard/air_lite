import { NextResponse } from 'next/server';
import { autor, badRequest, withWriteAuth } from '../../lib';
import { createServiceRoleClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const ctx = await withWriteAuth(request);
  if (ctx instanceof Response) return ctx;
  const nombre = typeof ctx.body.nombre === 'string' ? ctx.body.nombre.trim() : '';
  const mes = typeof ctx.body.mes === 'string' ? ctx.body.mes : '';
  const meta = Number(ctx.body.meta_cajas);
  const tipo = ctx.body.descuento_tipo;
  const valor = Number(ctx.body.descuento_valor);
  if (!nombre) return badRequest('nombre requerido');
  if (!/^\d{4}-\d{2}$/.test(mes)) return badRequest('mes debe ser YYYY-MM');
  if (!Number.isFinite(meta) || meta < 0) return badRequest('meta_cajas inválida');
  if (tipo !== 'porcentaje' && tipo !== 'por_caja') return badRequest('descuento_tipo inválido');
  if (!Number.isFinite(valor)) return badRequest('descuento_valor inválido');
  const codigo = typeof ctx.body.codigo === 'string' && ctx.body.codigo.trim() ? ctx.body.codigo.trim() : null;
  const { error } = await createServiceRoleClient().from('reyma_meta_volumen').upsert({
    nombre,
    codigo,
    mes: `${mes}-01`,
    meta_cajas: meta,
    descuento_tipo: tipo,
    descuento_valor: valor,
    autor: autor(ctx.user),
  }, { onConflict: 'nombre,mes' });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
