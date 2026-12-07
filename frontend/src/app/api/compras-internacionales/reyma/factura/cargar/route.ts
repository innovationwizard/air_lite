import { NextResponse } from 'next/server';
import { autor, badRequest, withReadAuth, withWriteAuth } from '../../lib';
import { DESTINOS, nombreDestino } from '@/lib/reyma/destinos';

export const dynamic = 'force-dynamic';

/**
 * POST /api/compras-internacionales/reyma/factura/cargar — paso 2 de la carga (A12).
 * Body: { ticket: uuid, destino: string, eta?: 'YYYY-MM-DD' | null }
 *
 * Alexis confirma los DOS campos que el documento no puede declarar y esto
 * escribe en `reyma_facturas_pdf`. Las líneas se releen del staging, nunca del
 * cliente: el navegador manda un ticket y dos decisiones, no mercadería.
 *
 * GET — las facturas cargadas recientemente, con la serie de furgones G-nnn y
 * sus huecos. Es el chequeo que hoy sólo hace Jorge y que Alexis está en mejor
 * posición de hacer: él sabe si mandó 7 u 8.
 */

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Ventana de cordura del ETA. NO es una regla de negocio: es un filtro de
 * dedazo. Un selector de fecha en un teléfono produce años equivocados con
 * facilidad, y un ETA en 2126 envenena la vista de tránsito para siempre.
 * El pasado se permite a propósito (decisión D5): un furgón puede haber
 * llegado antes de que Alexis alcance a mandar la factura — pasó con G-235 —
 * y una fecha en pasado ya significa «ya llegó», sin inventar un estado nuevo.
 * Lo único que se descarta es lo imposible: antes de que la factura existiera.
 */
const ETA_MAX_DIAS = 120;

function diasEntre(desde: string, hasta: string): number {
  const a = Date.parse(`${desde}T00:00:00Z`);
  const b = Date.parse(`${hasta}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

export async function POST(request: Request) {
  const ctx = await withWriteAuth(request);
  if (ctx instanceof Response) return ctx;
  const { user, body, service, reads } = ctx;

  const ticket = typeof body.ticket === 'string' ? body.ticket.trim() : '';
  if (!ticket) return badRequest('ticket requerido');

  const destino = typeof body.destino === 'string' ? body.destino.trim() : '';
  if (!DESTINOS.some((d) => d.id === destino)) {
    return badRequest(`destino inválido; se esperaba uno de: ${DESTINOS.map((d) => d.id).join(', ')}`);
  }

  const etaRaw = body.eta;
  if (etaRaw !== undefined && etaRaw !== null && !(typeof etaRaw === 'string' && ISO.test(etaRaw))) {
    return badRequest('eta debe ser YYYY-MM-DD o null');
  }
  const eta = (etaRaw as string | null | undefined) || null;

  // ── Releer el veredicto del servidor ───────────────────────────────────────
  const { data: staging, error: errStaging } = await reads
    .from('reyma_factura_staging')
    .select('id, estado, guia, factura, folio_fiscal, archivo, parse')
    .eq('id', ticket)
    .maybeSingle();
  if (errStaging) {
    console.error('[reyma/factura/cargar] staging:', errStaging);
    return NextResponse.json({ error: errStaging.message }, { status: 500 });
  }
  if (!staging) return NextResponse.json({ error: 'Esa subida ya no existe' }, { status: 404 });
  if (staging.estado === 'cargada') {
    return NextResponse.json({ error: 'Esa factura ya se cargó' }, { status: 409 });
  }

  interface RetenidaClaveSinMapa {
    tipo: string;
    identificador: string;
    descripcion: string;
    cantidad: number;
    unidad: string;
    bultos: number | null;
    importe: number | null;
    precio_unitario: number | null;
    motivo: string;
    archivo: string;
    folio_fiscal: string;
    factura: string;
    fecha: string;
    observ_destino: string;
  }
  const parse = (staging.parse ?? {}) as {
    cuadra?: boolean;
    errores?: string[];
    retenidas?: RetenidaClaveSinMapa[];
    filas?: Record<string, unknown>[];
    cabecera?: { destino_in_band?: string | null; fecha?: string | null } | null;
  };

  // ── Las mismas puertas que en el preview, otra vez del lado del servidor ───
  // El botón deshabilitado en la pantalla es cortesía; esto es la regla.
  if (parse.cuadra !== true) {
    return NextResponse.json(
      { error: 'La factura no cuadra contra su total impreso — no se carga.' },
      { status: 422 },
    );
  }
  if (parse.errores && parse.errores.length > 0) {
    return NextResponse.json({ error: parse.errores.join(' · ') }, { status: 422 });
  }
  const filas = Array.isArray(parse.filas) ? parse.filas : [];
  // 2026-09-09: una factura puede no tener NINGUNA línea con clave conocida
  // (REYMA metió un producto nuevo en un pedido chico) — eso ya no es un
  // callejón sin salida: se pone TODO en cuarentena en vez de rechazar la
  // factura completa. Sólo es un error real si no hay absolutamente nada que
  // hacer con el documento.
  const pendientesElegibles = (parse.retenidas ?? []).filter((r) => r.tipo === 'clave_sin_mapa');
  if (filas.length === 0 && pendientesElegibles.length === 0) {
    return NextResponse.json({ error: 'La factura no tiene líneas cargables.' }, { status: 422 });
  }

  // N10 — el documento manda cuando lo dice. Es la regla con consecuencia de
  // dinero: marcar Zacapa como San José hace que esas cajas descuenten
  // PO-P-3003 sin pertenecerle (N13).
  const inBand = parse.cabecera?.destino_in_band ?? null;
  if (inBand && inBand !== destino) {
    return NextResponse.json(
      {
        error: `La factura dice que va a ${nombreDestino(inBand)}, `
             + `y se está marcando ${nombreDestino(destino)}.`,
        destinoInBand: inBand,
      },
      { status: 409 },
    );
  }

  const fechaFactura = typeof parse.cabecera?.fecha === 'string' ? parse.cabecera.fecha : null;
  const fechaIso = fechaFactura && /^\d{2}\/\d{2}\/\d{4}$/.test(fechaFactura)
    ? `${fechaFactura.slice(6, 10)}-${fechaFactura.slice(3, 5)}-${fechaFactura.slice(0, 2)}`
    : (filas[0]?.fecha as string | undefined) ?? null;

  if (eta && fechaIso) {
    const d = diasEntre(fechaIso, eta);
    if (d < 0) {
      return badRequest(`El ETA (${eta}) es anterior a la fecha de la factura (${fechaIso}).`);
    }
    if (d > ETA_MAX_DIAS) {
      return badRequest(`El ETA (${eta}) cae ${d} días después de la factura. ¿Está bien el año?`);
    }
  }

  const furgonId = typeof body.furgonId === 'string' ? body.furgonId.trim() : '';
  if (furgonId) {
    const { data: furgon } = await reads.from('reyma_furgon').select('id, folio_fiscal, destino, estado').eq('id', furgonId).maybeSingle();
    if (!furgon) return NextResponse.json({ error: 'No está ese furgón' }, { status: 404 });
    if (furgon.folio_fiscal) return NextResponse.json({ error: 'Ese furgón ya tiene factura' }, { status: 409 });
    if (furgon.destino !== destino) {
      return NextResponse.json({
        error: `El furgón va a ${furgon.destino} y esta factura se está marcando ${destino}.`,
      }, { status: 409 });
    }
  }

  // ── Escribir ───────────────────────────────────────────────────────────────
  // El destino y el ETA son de Alexis; el resto viene del documento tal como el
  // servicio lo leyó. `autor` se estampa acá porque acá está la sesión.
  const procedencia = `${autor(user)} — carga en app desde ${staging.archivo}`;
  const aEscribir: Record<string, unknown>[] = filas.map((f) => ({
    ...f,
    destino,
    eta,
    // El preview deja en `autor` la nota de conversión de la bolsa poliseda
    // («KGM → 101 BLTS × 15 rollos/bulto = 1,515»). Se conserva: es la prueba
    // de cómo se obtuvo la cantidad comprable.
    autor: `${procedencia}${notaDeConversion(String(f.autor ?? ''))}`.slice(0, 500),
  }));

  if (aEscribir.length > 0) {
    const { error: errUpsert } = await service
      .from('reyma_facturas_pdf')
      .upsert(aEscribir, { onConflict: 'folio_fiscal,codigo' });
    if (errUpsert) {
      console.error('[reyma/factura/cargar] upsert:', errUpsert);
      return NextResponse.json({ error: errUpsert.message }, { status: 500 });
    }
  }

  // Claves sin mapa (2026-09-09): la línea NO se pierde — queda en cuarentena
  // para que Alexis la resuelva en /compras-internacionales/facturas/pendientes, cuando
  // pueda, no en este momento. `staging.estado` se marca 'cargada' RECIÉN
  // DESPUÉS de que esto escriba: si falla, la puerta de arriba («ya se
  // cargó») no bloquea un reintento — el upsert de `filas` de arriba ya es
  // idempotente (onConflict), y este insert también lo es (UNIQUE en la
  // tabla), así que reintentar el mismo ticket es seguro.
  if (pendientesElegibles.length > 0) {
    const aPendiente = pendientesElegibles.map((r) => ({
      clave: r.identificador,
      descripcion: r.descripcion,
      guia: staging.guia,
      factura: r.factura,
      folio_fiscal: r.folio_fiscal,
      archivo: r.archivo,
      fecha: r.fecha,
      observ_destino: r.observ_destino,
      destino,
      eta,
      cantidad_cfdi: r.cantidad,
      unidad: r.unidad,
      bultos: r.bultos,
      importe: r.importe,
      precio_unitario: r.precio_unitario,
      motivo: r.motivo,
      autor: procedencia.slice(0, 500),
    }));
    const { error: errPendiente } = await service
      .from('reyma_factura_pendiente')
      .upsert(aPendiente, { onConflict: 'folio_fiscal,clave', ignoreDuplicates: true });
    if (errPendiente) {
      console.error('[reyma/factura/cargar] reyma_factura_pendiente:', errPendiente);
      return NextResponse.json({
        error: `Las líneas conocidas se cargaron, pero no se pudo poner en cola `
             + `el/los identificador(es) sin SKU: ${errPendiente.message}. Reintentá la carga.`,
      }, { status: 500 });
    }
  }

  await service
    .from('reyma_factura_staging')
    .update({ estado: 'cargada', cargada_at: new Date().toISOString() })
    .eq('id', ticket);

  if (furgonId && staging.folio_fiscal) {
    const { enlazarFactura } = await import('../../semana/store');
    const enlace = await enlazarFactura(service, furgonId, staging.folio_fiscal, destino);
    if (!enlace.ok) {
      return NextResponse.json({
        error: `La factura se cargó, pero no se pudo colgar del furgón: ${enlace.error}`,
        guia: staging.guia,
        factura: staging.factura,
      }, { status: enlace.status });
    }
  }

  const cajas = aEscribir.reduce((s, f) => s + Number(f.cantidad ?? 0), 0);
  return NextResponse.json({
    ok: true,
    guia: staging.guia,
    factura: staging.factura,
    lineas: aEscribir.length,
    cajas,
    destino,
    eta,
    retenidas: Array.isArray(parse.retenidas) ? parse.retenidas.length : 0,
    pendientes: pendientesElegibles.length,
  });
}

/** Conserva el `[KGM → … BLTS × … ]` que el preview dejó en `autor`. */
function notaDeConversion(autorPreview: string): string {
  const i = autorPreview.indexOf(' [');
  return i === -1 ? '' : autorPreview.slice(i);
}

/**
 * GET — la serie de furgones cargados, con sus huecos. Alexis sabe cuántas
 * facturas mandó; el correlativo `G-nnn` es lo que delata una que se perdió
 * (pasó con G-226 y con G-230).
 */
export async function GET(request: Request) {
  const auth = await withReadAuth();
  if (auth instanceof Response) return auth;

  const guia = new URL(request.url).searchParams.get('guia')?.trim() ?? '';
  if (guia) return verFactura(guia);

  const { createServerSupabaseClient } = await import('@/lib/supabase/server');
  const service = await createServerSupabaseClient();
  const { fetchAll } = await import('@/lib/supabase/paginado');

  let data: { guia: string; factura: string; destino: string | null; fecha: string; eta: string | null; cantidad: number; created_at: string }[];
  try {
    data = await fetchAll(() =>
      service.from('reyma_facturas_pdf')
        .select('id, guia, factura, destino, fecha, eta, cantidad, created_at'),
      'id');
  } catch (error) {
    const message = error instanceof Error ? error.message : 'No se pudieron leer las facturas';
    console.error('[reyma/factura/cargar] GET:', error);
    return NextResponse.json({ error: message }, { status: 500 });
  }

  const porGuia = new Map<string, {
    guia: string; factura: string; destino: string | null; fecha: string;
    eta: string | null; lineas: number; cajas: number; cargadaEl: string;
  }>();
  for (const f of data) {
    if (!f.guia) continue;
    const g = porGuia.get(f.guia);
    if (g) {
      g.lineas += 1;
      g.cajas += Number(f.cantidad ?? 0);
      if (f.created_at > g.cargadaEl) g.cargadaEl = f.created_at;
    } else {
      porGuia.set(f.guia, {
        guia: f.guia, factura: f.factura, destino: f.destino, fecha: f.fecha,
        eta: f.eta, lineas: 1, cajas: Number(f.cantidad ?? 0), cargadaEl: f.created_at,
      });
    }
  }

  const facturas = [...porGuia.values()].sort((a, b) => b.guia.localeCompare(a.guia));

  const numeros = facturas
    .map((f) => Number(/^G-(\d+)-/.exec(f.guia)?.[1] ?? NaN))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);
  const huecos: string[] = [];
  for (let n = numeros[0]; n <= numeros[numeros.length - 1]; n += 1) {
    if (!numeros.includes(n)) huecos.push(`G-${n}`);
  }

  return NextResponse.json({
    facturas,
    total: facturas.length,
    serie: numeros.length > 0
      ? { desde: `G-${numeros[0]}`, hasta: `G-${numeros[numeros.length - 1]}`, huecos }
      : null,
  });
}

/** Lo que la app guardó de una factura, y una URL corta al PDF original. */
async function verFactura(guia: string) {
  const { createServiceRoleClient } = await import('@/lib/supabase/server');
  const service = createServiceRoleClient();
  const { data, error } = await service
    .from('reyma_facturas_pdf')
    .select('codigo, clave, cantidad, precio_unit, destino, fecha, eta, factura, folio_fiscal, guia')
    .eq('guia', guia);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const lineas = data ?? [];
  if (lineas.length === 0) return NextResponse.json({ error: 'No está esa factura' }, { status: 404 });

  const { data: staging } = await service
    .from('reyma_factura_staging')
    .select('storage_path, created_at')
    .eq('guia', guia)
    .order('created_at', { ascending: false })
    .limit(1);
  const path = staging?.[0]?.storage_path ?? null;
  let pdfUrl: string | null = null;
  if (path) {
    const firmada = await service.storage.from('reyma-facturas').createSignedUrl(path, 600);
    pdfUrl = firmada.data?.signedUrl ?? null;
  }

  const primera = lineas[0];
  return NextResponse.json({
    guia,
    factura: primera.factura,
    folio: primera.folio_fiscal,
    fecha: primera.fecha,
    destino: primera.destino,
    eta: primera.eta,
    lineas: lineas.map((l) => ({
      codigo: l.codigo,
      clave: l.clave,
      cantidad: Number(l.cantidad),
      precioUnit: l.precio_unit == null ? null : Number(l.precio_unit),
    })),
    pdfUrl,
  });
}
