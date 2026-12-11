import { NextResponse } from 'next/server';
import { createServiceRoleClient } from '@/lib/supabase/server';
import { autor, badRequest, insertRow, withReadAuth, withWriteAuth } from '../lib';

export const dynamic = 'force-dynamic';

const MES = /^\d{4}-\d{2}-01$/;

/**
 * GET /api/compras-internacionales/reyma/pedido?mes=YYYY-MM-01
 * Latest saved order for that month. Append-only: the newest row wins.
 * `pedido: null` means the month has no row, so the tab may fill Cajas from Pedido óptimo.
 */
export async function GET(request: Request) {
  const auth = await withReadAuth();
  if (auth instanceof Response) return auth;
  const mes = new URL(request.url).searchParams.get('mes');
  if (!(typeof mes === 'string' && MES.test(mes))) {
    return badRequest('mes debe ser YYYY-MM-01 (primer día del mes pedido)');
  }
  const service = createServiceRoleClient();
  const { data, error } = await service
    .from('reyma_pedido_mensual')
    .select('id, mes, payload, autor, created_at')
    .eq('mes', mes)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(1);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const row = data?.[0];
  if (!row) return NextResponse.json({ pedido: null });
  return NextResponse.json({
    pedido: { mes: row.mes, autor: row.autor, fecha: row.created_at, payload: row.payload },
  });
}

/**
 * POST /api/compras-internacionales/reyma/pedido — pedido mensual (orden global) generado
 * desde el Modelo y editado por Alexis (C5: "sacar la orden global para el
 * siguiente mes… que sean editables"). Append-only history per month.
 * Body: { mes: string(YYYY-MM-01), payload: { lineas: [...] } }
 */
export async function POST(request: Request) {
  const ctx = await withWriteAuth(request);
  if (ctx instanceof Response) return ctx;
  const { user, body, service } = ctx;

  const mes = body.mes;
  if (!(typeof mes === 'string' && MES.test(mes))) {
    return badRequest('mes debe ser YYYY-MM-01 (primer día del mes pedido)');
  }
  const payload = body.payload;
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return badRequest('payload debe ser un objeto');
  }
  if (JSON.stringify(payload).length > 300_000) {
    return badRequest('payload demasiado grande');
  }
  return insertRow(service, 'reyma_pedido_mensual', { mes, payload, autor: autor(user) });
}
