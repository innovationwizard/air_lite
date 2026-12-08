/**
 * Acceptance gate (plan §6): the TypeScript engine must reproduce every derived
 * cell of Alexis' frozen July workbook. The oracle is the cached-values fixture
 * written by docs/inventarios/extract_reyma_replica.py — 2,752 cells, keyed
 * (sheet, key, field). Zero unexplained mismatches ship.
 */
import { parityMap, xround, xfloorSig, estadoMatches, sumarTransitoConfirmado, sumarTransitoPorBodega, guiasRecibidasPorPatio, computeMrp, modeloDerived, type ModeloRow, type ReymaData } from '../engine';
import rawData from '../data.json';
import rawFixture from './fixtures/parity_reyma_20260804.json';

interface FixtureRow {
  sheet: string;
  key: string;
  field: string;
  cached: number | string | null;
}

const fixture = rawFixture as unknown as {
  sourceSha256: string;
  cells: Array<[string, string, string, number | string | null]>;
};

const data = rawData as unknown as ReymaData;

describe('Reyma replica engine — parity vs frozen workbook fixture', () => {
  const sha = fixture.sourceSha256;
  const rows: FixtureRow[] = fixture.cells.map(([sheet, key, field, cached]) => ({
    sheet,
    key,
    field,
    cached,
  }));

  it('fixture provenance matches data.json provenance (same source workbook)', () => {
    expect(sha).toBe(data.provenance.sourceSha256);
  });

  it('fixture covers the full enumerated parity surface', () => {
    expect(rows.length).toBe(2752);
  });

  it('reproduces every derived cell within tolerance (0 unexplained mismatches)', () => {
    const computed = parityMap(data);
    const mismatches: string[] = [];
    let compared = 0;
    for (const row of rows) {
      const k = `${row.sheet} ${row.key} ${row.field}`;
      if (!computed.has(k)) {
        mismatches.push(`MISSING computed value for ${k}`);
        continue;
      }
      compared++;
      const got = computed.get(k) ?? null;
      const want = row.cached;
      if (typeof want === 'number') {
        const g = typeof got === 'number' ? got : NaN;
        const tol = Math.max(1e-9, 1e-12 * Math.abs(want));
        if (!(Math.abs(g - want) <= tol)) {
          mismatches.push(`${k}: computed=${String(got)} cached=${want}`);
        }
      } else {
        const g = got === null ? '' : String(got);
        const w = want === null ? '' : String(want);
        if (g !== w) mismatches.push(`${k}: computed=${JSON.stringify(got)} cached=${JSON.stringify(want)}`);
      }
    }
    expect(mismatches.slice(0, 25)).toEqual([]);
    expect(mismatches.length).toBe(0);
    expect(compared).toBe(rows.length);
  });
});

describe('Excel semantics helpers', () => {
  it('xround rounds half away from zero on the 15-digit decimal view', () => {
    expect(xround(18.515249999999998, 4)).toBe(18.5153); // ROUND(0.08775*211, 4)
    expect(xround(2.5)).toBe(3);
    expect(xround(-2.5)).toBe(-3);
    expect(xround(-0.47, 2)).toBe(-0.47);
    expect(xround(140.00000000000003)).toBe(140);
  });

  it('xfloorSig floors to a multiple of the significance', () => {
    expect(xfloorSig(2664, 629)).toBe(2516); // VT10 full-furgón floor
    expect(xfloorSig(628, 629)).toBe(0);
  });

  it('estadoMatches mirrors the measured SUMIF wildcards (accents + suffixes)', () => {
    expect(estadoMatches('EN TRÁNSITO', 'transito')).toBe(true);
    expect(estadoMatches('EN TRÁNSITO PETÉN', 'transito')).toBe(true);
    expect(estadoMatches('RECIBIDO ZACAPA', 'recibido')).toBe(true);
    expect(estadoMatches('ENTREGA DIRECTA', 'entrega')).toBe(true);
    expect(estadoMatches('EN TRÁNSITO CONFIRMADO', 'transito')).toBe(true);
    expect(estadoMatches('RECIBIDO', 'transito')).toBe(false);
    expect(estadoMatches(null, 'recibido')).toBe(false);
  });

  it('confirmed transit keeps this month and the previous one, and drops a guía already received', () => {
    const hoy = new Date('2026-12-07T18:00:00Z');
    const t = sumarTransitoConfirmado([
      { codigo: '77201046', fecha: '2026-11-30', destino: 'bodega-san-jose', cantidad: 666 },
      { codigo: '77201046', fecha: '2026-11-30', destino: 'bodega-san-jose', cantidad: 320 },
      { codigo: '77201046', fecha: '2026-12-02', destino: 'bodega-peten', cantidad: 75 },
      { codigo: '77201046', fecha: '2026-12-03', destino: 'bodega-san-jose', cantidad: 666 },
      { codigo: '77201046', fecha: '2026-11-04', destino: 'bodega-san-jose', cantidad: 4905, recibida: true },
      { codigo: '77201046', fecha: '2026-11-02', destino: 'entrega-directa', cantidad: 575 },
      { codigo: '77201046', fecha: '2026-10-29', destino: 'bodega-san-jose', cantidad: 100 },
    ], hoy);
    expect(t.get('77201046')).toBe(1727);
    const porBodega = sumarTransitoPorBodega([
      { codigo: '77201046', fecha: '2026-11-30', destino: 'bodega-san-jose', cantidad: 666 },
      { codigo: '77201046', fecha: '2026-11-30', destino: 'bodega-san-jose', cantidad: 320 },
      { codigo: '77201046', fecha: '2026-12-02', destino: 'bodega-peten', cantidad: 75 },
      { codigo: '77201046', fecha: '2026-12-03', destino: 'bodega-san-jose', cantidad: 666 },
      { codigo: '77201046', fecha: '2026-12-02', destino: 'bodega-zacapa', cantidad: 40 },
    ], hoy);
    expect(porBodega.get('77201046')).toEqual({ SJ: 1652, PET: 75, ZAC: 40 });
  });

  it('a patio rise that covers a whole San José guía marks that guía, and a matching level does not', () => {
    const guias = [
      { guia: 'G-351-2026', fecha: '2026-11-30', lineas: [{ codigo: '77201046', cantidad: 666 }] },
      {
        guia: 'G-353-2026', fecha: '2026-11-30', lineas: [
          { codigo: '77201046', cantidad: 320 },
          { codigo: '77201053', cantidad: 404 },
          { codigo: '77206372', cantidad: 100 },
        ],
      },
    ];
    const nivel = guiasRecibidasPorPatio(guias, [
      { at: '2026-11-30T23:00:00Z', patio: { '77201046': 666 } },
    ]);
    expect(nivel).toEqual([]);
    const subida = guiasRecibidasPorPatio(guias, [
      { at: '2026-12-06T23:00:00Z', patio: { '77201046': 351, '77201053': 0, '77206372': 0 } },
      { at: '2026-12-07T20:03:00Z', patio: { '77201046': 671, '77201053': 404, '77206372': 100 } },
      { at: '2026-12-08T19:00:00Z', patio: { '77201046': 320, '77201053': 404, '77206372': 100 } },
    ]);
    expect(subida).toEqual(['G-353-2026']);
    const conEl666 = guiasRecibidasPorPatio(guias, [
      { at: '2026-11-29T18:00:00Z', patio: { '77201046': 0, '77201053': 0, '77206372': 0 } },
      { at: '2026-11-30T15:03:00Z', patio: { '77201046': 666, '77201053': 0, '77206372': 0 } },
      { at: '2026-12-06T23:00:00Z', patio: { '77201046': 351, '77201053': 0, '77206372': 0 } },
      { at: '2026-12-07T20:03:00Z', patio: { '77201046': 671, '77201053': 404, '77206372': 100 } },
      { at: '2026-12-08T19:00:00Z', patio: { '77201046': 320, '77201053': 404, '77206372': 100 } },
    ]);
    expect(conEl666).toEqual(['G-353-2026']);
  });

  it('one rise that covers two guías marks the older one first and then the newer', () => {
    const marcadas = guiasRecibidasPorPatio(
      [
        { guia: 'G-2', fecha: '2026-12-02', lineas: [{ codigo: 'A', cantidad: 10 }] },
        { guia: 'G-1', fecha: '2026-12-01', lineas: [{ codigo: 'A', cantidad: 10 }] },
      ],
      [
        { at: '2026-12-01T12:00:00Z', patio: { A: 0 } },
        { at: '2026-12-03T12:00:00Z', patio: { A: 20 } },
      ],
    );
    expect(marcadas).toEqual(['G-1', 'G-2']);
  });

  it('a rise before the invoice date does not mark the guía', () => {
    const marcadas = guiasRecibidasPorPatio(
      [{ guia: 'G-351-2026', fecha: '2026-12-05', lineas: [{ codigo: '77201046', cantidad: 666 }] }],
      [
        { at: '2026-11-29T18:00:00Z', patio: { '77201046': 0 } },
        { at: '2026-11-30T23:00:00Z', patio: { '77201046': 666 } },
      ],
    );
    expect(marcadas).toEqual([]);
  });

  it('the window moves forward when the month changes', () => {
    const enero = new Date('2027-01-15T18:00:00Z');
    const t = sumarTransitoConfirmado([
      { codigo: '77201046', fecha: '2026-11-30', destino: 'bodega-san-jose', cantidad: 666 },
      { codigo: '77201046', fecha: '2026-12-03', destino: 'bodega-san-jose', cantidad: 100 },
      { codigo: '77201046', fecha: '2027-01-04', destino: 'bodega-san-jose', cantidad: 50 },
    ], enero);
    expect(t.get('77201046')).toBe(150);
  });
});

describe('pedido óptimo', () => {
  it('subtracts confirmed transit and unconfirmed transit separately', () => {
    const row = {
      cod: '77201000', clave: 'VT8XN', prodReyma: '', desc: '', cat: '',
      cub: 0.1, precio: 1, sj: 10, z11: 0, pet: 0, zac: 0, pat: 0, psx: 0,
      transito: 505, transitoNoConfirmado: 20, proyeccion: 100, proyOverride: false,
      ventaPend: 0, descAniv: null,
    } as ModeloRow;
    const d = modeloDerived(row, new Map());
    expect(d.t).toBe(515);
    expect(d.u).toBe(Math.max(0, d.p + d.r - 515 - 20));
  });
});

describe('MRP semanal de San José', () => {
  it('counts San José transit and leaves Petén and Zacapa in their own number', () => {
    const row = {
      cod: '77201046', clave: 'VT10XN', prodReyma: '', desc: '', cat: '',
      cub: 0.1, precio: 1, sj: 0, z11: 0, pet: 0, zac: 0, pat: 0, psx: 0,
      transito: 1727, transitoSanJose: 1652, transitoNoConfirmado: 0,
      proyeccion: 0, proyOverride: false, ventaPend: 0, descAniv: null,
    } as ModeloRow;
    const data = {
      mrp: {
        titulo: '', leyenda: '', capacidadM3: 100, codFurgonCompleto: 'otro',
        rows: [{ cod: '77201046', furgon: null, inZ2Range: true, inDespacho: false }],
        furgonDias: [],
      },
    } as unknown as ReymaData;
    const mrp = computeMrp(data, new Map([[row.cod, row]]), new Map(), {});
    expect(mrp.rows[0].g).toBe(1652);
    expect(mrp.rows[0].h).toBe(1652);
  });
});
