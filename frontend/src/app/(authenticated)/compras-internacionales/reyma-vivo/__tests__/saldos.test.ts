import { computePdfTransito, computeSaldos, conVolumen, mergeFacturado } from '../saldos';
import type { FacturaLinea, FacturaPdfLinea, OrdenGlobal } from '../types';

const og: OrdenGlobal = {
  mes: '2026-08-01',
  poName: 'PO-P-3003',
  autor: 'Alexis',
  fecha: '2026-08-12T00:00:00Z',
  lineas: [
    { codigo: '77201046', cajas: 9603, recibidas: 817, precioUnit: 20.23 },
    { codigo: '77201019', cajas: 1173, recibidas: 329, precioUnit: 19.58 },
    { codigo: '77201000', cajas: 1222, recibidas: 0, precioUnit: 10.0 },
  ],
};

const pdf = (factura: string, codigo: string, cantidad: number, fecha = '2026-08-07'): FacturaPdfLinea => ({
  folioFiscal: `uuid-${factura}-${codigo}`, factura, guia: 'G-216-2026', destino: 'bodega-san-jose',
  fecha, eta: null, codigo, clave: 'X', cantidad, precioUnit: 22,
});

const odoo = (factura: string, codigo: string, cantidad: number, opts: Partial<FacturaLinea> = {}): FacturaLinea => ({
  factura, fecha: '2026-08-10', referencia: null, tipo: 'factura', codigo, cantidad, precioUnit: 20, ...opts,
});

describe('mergeFacturado', () => {
  it('sums PDF facturas when Odoo has nothing (the R2 gap)', () => {
    const { porCodigo, supersededPdf } = mergeFacturado(
      [], [pdf('F171849', '77201046', 666), pdf('F171850', '77201046', 151)], '2026-08');
    expect(porCodigo.get('77201046')).toEqual({ codigo: '77201046', odoo: 0, pdf: 817, total: 817 });
    expect(supersededPdf).toEqual([]);
  });

  it('dedupes using the persisted link (N14: the ref is NOT parsed any more)', () => {
    const { porCodigo, supersededPdf } = mergeFacturado(
      // El `ref` dice la descripción de la OC, como en producción — antes esto
      // no dedupeaba y la mercadería se contaba dos veces.
      [odoo('BILL/2026/08/0031', '77201046', 666, { referencia: 'PEDIDO AGOSTO 2026' })],
      [pdf('F171849', '77201046', 666), pdf('F171850', '77201046', 151)],
      '2026-08',
      [{ factura: 'F171849', odooFactura: 'BILL/2026/08/0031' }]);
    expect(supersededPdf).toEqual(['F171849']);
    // 666 from Odoo + 151 from the non-superseded PDF; never 666 twice
    expect(porCodigo.get('77201046')?.total).toBe(817);
    expect(porCodigo.get('77201046')?.odoo).toBe(666);
    expect(porCodigo.get('77201046')?.pdf).toBe(151);
  });

  it('sin enlace no dedupea: el `ref` con el número ya NO cuenta (regla eliminada)', () => {
    const { supersededPdf, porCodigo } = mergeFacturado(
      [odoo('BILL/1', '77201046', 666, { referencia: 'FACT 171849 ORDEN AGOSTO' })],
      [pdf('F171849', '77201046', 666)],
      '2026-08');
    expect(supersededPdf).toEqual([]);
    expect(porCodigo.get('77201046')?.total).toBe(1332); // se ve el doble conteo, no se esconde
  });

  it('un enlace a una bill de OTRO mes no supersede (si no, desaparecería de los dos lados)', () => {
    const { supersededPdf, porCodigo } = mergeFacturado(
      [odoo('BILL/JUL', '77201046', 666, { fecha: '2026-07-31' })],
      [pdf('F171849', '77201046', 666)],
      '2026-08',
      [{ factura: 'F171849', odooFactura: 'BILL/JUL' }]);
    expect(supersededPdf).toEqual([]);
    expect(porCodigo.get('77201046')?.total).toBe(666);
  });

  it('notas de crédito subtract; other months are excluded', () => {
    const { porCodigo } = mergeFacturado(
      [odoo('B1', '77201019', 100), odoo('NC1', '77201019', 30, { tipo: 'nota_credito' }),
       odoo('B2', '77201019', 999, { fecha: '2026-07-15' })],
      [pdf('F9', '77201019', 50, '2026-07-30')],
      '2026-08');
    expect(porCodigo.get('77201019')?.total).toBe(70);
  });
});

describe('computeSaldos', () => {
  it('computes saldo, fill, fuentePdf and totals against the PO baseline', () => {
    const res = computeSaldos(og, [odoo('B1', '77201019', 200)], [pdf('F171849', '77201046', 666)]);
    const vt10 = res.rows.find((r) => r.codigo === '77201046')!;
    expect(vt10.pedido).toBe(9603);
    expect(vt10.facturado).toBe(666);
    expect(vt10.fuentePdf).toBe(666);
    expect(vt10.saldo).toBe(8937);
    expect(vt10.recibidas).toBe(817);
    const sinFactura = res.rows.find((r) => r.codigo === '77201000')!;
    expect(sinFactura.facturado).toBe(0);
    expect(sinFactura.fill).toBe(0);
    expect(res.totales.pedido).toBe(11998);
    expect(res.totales.facturado).toBe(866);
    expect(res.totales.fill).toBeCloseTo(866 / 11998);
  });

  it('facturado outside the PO is surfaced, never dropped', () => {
    const res = computeSaldos(og, [], [pdf('F171905', '77209999', 42)]);
    expect(res.fueraDePedido).toEqual([{ codigo: '77209999', odoo: 0, pdf: 42, total: 42 }]);
  });

  it('entregas directas count toward the orden global', () => {
    const directa = { ...pdf('F171905', '77201046', 319), destino: 'entrega-directa' };
    const res = computeSaldos(og, [], [pdf('F171849', '77201046', 666), directa]);
    const vt10 = res.rows.find((r) => r.codigo === '77201046')!;
    expect(vt10.facturado).toBe(985);
    expect(vt10.fill).toBeCloseTo(985 / 9603);
  });

  it('una entrega directa de un código fuera de la PO queda en fuera de pedido', () => {
    const directa = { ...pdf('F171905', '77209999', 319), destino: 'entrega-directa' };
    const res = computeSaldos(og, [], [directa]);
    expect(res.fueraDePedido).toEqual([{ codigo: '77209999', odoo: 0, pdf: 319, total: 319 }]);
    expect(res.totales.facturado).toBe(0);
  });

  it('fill passes 100% when invoices exceed the line', () => {
    const res = computeSaldos(og, [odoo('B1', '77201000', 1400)], []);
    const row = res.rows.find((r) => r.codigo === '77201000')!;
    expect(row.facturado).toBe(1400);
    expect(row.saldo).toBe(1222 - 1400);
    expect(row.fill).toBeCloseTo(1400 / 1222);
    expect(res.totales.fill).toBeGreaterThan(0);
  });

  it('computePdfTransito: the CS1XN case — facturado in PDF, partially received', () => {
    // G-218 shipped 15 (received) + G-225 shipped 30 (ETA 17-ago, on the water).
    const t = computePdfTransito('PO-P-3003', '2026-08',
      [{ po_name: 'PO-P-3003', codigo: '77201045', recibidas: 15 }],
      [],
      [pdf('F171850', '77201045', 15),
       { ...pdf('F172108', '77201045', 30, '2026-08-12'), destino: 'bodega-peten', eta: '2026-08-17' }]);
    expect(t.get('77201045')).toEqual({
      cantidad: 30, eta: '2026-08-17',
      // Sin `etaManual`/`etaCalculada` en la entrada, las dos columnas quedan
      // vacías: la fecha efectiva existe pero su procedencia no se inventa.
      etaManual: null, etaCalculada: null,
      destinos: ['bodega-peten', 'bodega-san-jose'],
    });
  });

  it('computePdfTransito: separa las dos procedencias del ETA (2026-08-25)', () => {
    // Dos facturas del mismo código: una con ETA que dijo Alexis, otra sin él.
    // Cada columna responde «lo más pronto según ESA fuente», y el hueco en la
    // de Alexis se ve — que es todo el punto de partirla en dos.
    const t = computePdfTransito('PO-P-3003', '2026-08', [], [],
      [{ ...pdf('F172784', '77201055', 100, '2026-08-21'), eta: '2026-08-25',
         etaManual: '2026-08-25', etaCalculada: '2026-08-27' },
       { ...pdf('F172551', '77201055', 50, '2026-08-18'), eta: '2026-08-24',
         etaManual: null, etaCalculada: '2026-08-24' }]);
    expect(t.get('77201055')).toEqual({
      cantidad: 150,
      eta: '2026-08-24',            // efectiva: la más pronta de las dos
      etaManual: '2026-08-25',      // la única que Alexis dijo
      etaCalculada: '2026-08-24',   // la más pronta de la fórmula
      destinos: ['bodega-san-jose'],
    });
  });

  it('computePdfTransito: un código sin NINGÚN ETA manual deja esa columna vacía', () => {
    // El estado real de 20 de 26 facturas hoy: la app muestra fórmula y la
    // columna de Alexis queda en blanco. No se rellena con la calculada.
    const t = computePdfTransito('PO-P-3003', '2026-08', [], [],
      [{ ...pdf('F172857', '77201046', 666, '2026-08-23'), eta: '2026-08-27',
         etaManual: null, etaCalculada: '2026-08-27' }]);
    expect(t.get('77201046')!.etaManual).toBeNull();
    expect(t.get('77201046')!.etaCalculada).toBe('2026-08-27');
  });

  it('computePdfTransito: no double-count once Odoo carries the same PO tránsito; directas never count', () => {
    const t = computePdfTransito('PO-P-3003', '2026-08',
      [{ po_name: 'PO-P-3003', codigo: '77201046', recibidas: 817 }],
      [{ po_name: 'PO-P-3003', codigo: '77201046', cantidad_pendiente: 1303 }], // Odoo caught up
      [pdf('F171849', '77201046', 2120),
       { ...pdf('F171905', '77201046', 319), destino: 'entrega-directa' }]);
    expect(t.get('77201046')).toBeUndefined(); // 2120 − 817 − 1303 = 0 → nothing extra
  });

  it('an Odoo bill whose referencia mentions Z11 still counts', () => {
    const res = computeSaldos(og,
      [odoo('B1', '77201046', 100, { referencia: 'PO-PZ11-0484 ENTREGA DIRECTA' }),
       odoo('B2', '77201046', 50)],
      []);
    expect(res.rows.find((r) => r.codigo === '77201046')!.facturado).toBe(150);
  });
});

describe('conVolumen', () => {
  it('multiplies each PO line by its cubicaje', () => {
    const saldos = computeSaldos(og, [odoo('B1', '77201019', 200)], []);
    const vol = conVolumen(saldos, new Map([
      ['77201046', 0.15],
      ['77201019', 0.05],
      ['77201000', 0.2],
    ]));
    const vp = vol.rows.find((r) => r.codigo === '77201019')!;
    expect(vp.m3Pedido).toBeCloseTo(1173 * 0.05);
    expect(vp.m3Facturado).toBeCloseTo(200 * 0.05);
    expect(vol.totales.m3Pedido).toBeCloseTo(9603 * 0.15 + 1173 * 0.05 + 1222 * 0.2);
    expect(vol.totales.m3Facturado).toBeCloseTo(200 * 0.05);
    expect(vol.totales.sinCubicaje).toEqual([]);
  });

  it('a missing or non-positive cubicaje contributes zero and is listed', () => {
    const saldos = computeSaldos(og, [odoo('B1', '77201019', 10)], []);
    const vol = conVolumen(saldos, new Map([['77201019', 0]]));
    expect(vol.rows.find((r) => r.codigo === '77201046')!.m3Pedido).toBe(0);
    expect(vol.rows.find((r) => r.codigo === '77201019')!.m3Facturado).toBe(0);
    expect(vol.totales.sinCubicaje).toEqual(['77201046', '77201019', '77201000']);
  });

  it('a line with no boxes and no cube is not reported', () => {
    const vacia: OrdenGlobal = { ...og, lineas: [{ codigo: '77201000', cajas: 0, recibidas: 0, precioUnit: 1 }] };
    const vol = conVolumen(computeSaldos(vacia, [], []), new Map());
    expect(vol.totales.sinCubicaje).toEqual([]);
    expect(vol.totales.m3Pedido).toBe(0);
  });
});
