import { WORKBOOK_CONSTANTS, type MrpDerived } from '../../reyma/engine';
import type { PlanOpts } from '../planificacion';
import {
  aplicarCajas,
  cajasNoConfirmadas,
  cajasPorFurgonCompleto,
  cabeEnFurgon,
  esJueves,
  fraccionMes,
  juevesDeLaSemana,
  patioAlcanza,
  proponerSemana,
  rechazoDeEnlace,
  DESTINO_DIRECTA,
  type FurgonSemana,
} from '../semana';

const CAP = 100;
const CUB = 0.15898;

const OPTS: PlanOpts = {
  capacidadM3: CAP,
  codFurgonCompleto: '77201046',
  dias: ['Lunes'],
  maxPorDia: 3,
};

function fila(partial: Partial<MrpDerived> & { cod: string; w: number; m: number; l: number }): MrpDerived {
  const semanas = partial.semanasObjetivo ?? WORKBOOK_CONSTANTS.mrpSafetyWeeks;
  return {
    furgon: null,
    a: 0,
    clave: partial.cod,
    descProv: partial.cod,
    cat: '',
    f: 0, g: 0, gNoConfirmado: 0, h: 0, i: 0, j: 0, k: partial.w, n: 0,
    o: partial.l < semanas ? 'CRITICO < 2 sem' : 'OK >= 4 sem',
    sj: 0, z11: 0, pet: 0, zac: 0, pat: 0,
    x: partial.w * partial.m,
    y: null, aa: null, ab: null,
    semanasObjetivo: semanas,
    ...partial,
  } as MrpDerived;
}

describe('jueves de la semana', () => {
  it('el miércoles 2 dic 2026 cae en el jueves 3', () => {
    expect(juevesDeLaSemana('2026-12-02')).toBe('2026-12-03');
    expect(esJueves('2026-12-03')).toBe(true);
    expect(esJueves('2026-12-02')).toBe(false);
  });

  it('el viernes sigue en el jueves de esa misma semana', () => {
    expect(juevesDeLaSemana('2026-12-04')).toBe('2026-12-03');
  });
});

describe('proponerSemana', () => {
  it('el furgón dedicado trae floor(capacidad / cubicaje) y nada más', () => {
    const { furgones } = proponerSemana([
      fila({ cod: '77201046', w: 2000, m: CUB, l: 0.4 }),
      fila({ cod: 'A', w: 10, m: 0.1, l: 1 }),
    ], OPTS);
    const dedicados = furgones.filter((f) => f.dedicado);
    const porFurgon = cajasPorFurgonCompleto(CAP, CUB);
    expect(porFurgon).toBe(Math.floor(CAP / CUB));
    expect(dedicados.length).toBeGreaterThan(0);
    for (const f of dedicados) {
      expect(f.lineas.map((l) => l.cod)).toEqual(['77201046']);
      expect(f.lineas[0].cajas).toBe(porFurgon);
      expect(f.totalM3).toBeLessThanOrEqual(CAP + 1e-9);
    }
  });

  it('ningún furgón propuesto pasa la capacidad', () => {
    const { furgones } = proponerSemana([
      fila({ cod: 'A', w: 500, m: 0.2, l: 0.5 }),
      fila({ cod: 'B', w: 400, m: 0.15, l: 1 }),
    ], OPTS);
    for (const f of furgones) expect(f.totalM3).toBeLessThanOrEqual(CAP + 1e-9);
  });

  it('entra cada código con cajas, también el que está en el borde de la banda, y deja fuera el de cero cajas', () => {
    const banda = WORKBOOK_CONSTANTS.critMax;
    const { furgones } = proponerSemana([
      fila({ cod: 'BORDE', w: 10, m: 0.1, l: banda, semanasObjetivo: banda }),
      fila({ cod: 'DENTRO', w: 10, m: 0.1, l: banda - 0.01, semanasObjetivo: banda }),
      fila({ cod: 'CERO', w: 0, m: 0.1, l: 0.1, semanasObjetivo: banda }),
    ], OPTS);
    const codigos = furgones.flatMap((f) => f.lineas.map((l) => l.cod));
    expect(codigos[0]).toBe('DENTRO');
    expect(codigos).toContain('BORDE');
    expect(codigos).not.toContain('CERO');
  });

  it('llena el furgón mixto con 77201000 aunque su pedido sea cero, y no toca el dedicado', () => {
    const { furgones, avisos } = proponerSemana([
      fila({ cod: 'A', w: 10, m: 1, l: 1 }),
      fila({ cod: '77201046', w: 2000, m: CUB, l: 0.5 }),
      fila({ cod: '77201000', w: 0, m: 0.2, l: 3 }),
    ], OPTS);
    const mixto = furgones.find((f) => f.lineas.some((l) => l.cod === 'A'));
    expect(mixto?.dedicado).toBe(false);
    expect(mixto?.totalM3).toBeCloseTo(CAP);
    expect(mixto?.lineas.find((l) => l.cod === '77201000')?.cajas).toBe(450);
    for (const f of furgones.filter((x) => x.dedicado)) {
      expect(f.lineas.map((l) => l.cod)).toEqual(['77201046']);
    }
    expect(avisos.some((t) => t.includes('77201000'))).toBe(true);
  });

  it('sin lista guardada, la tapa y el vaso de 16 onzas viajan con las mismas cajas', () => {
    const { furgones, sinSubir } = proponerSemana([
      fila({ cod: '77201014', w: 8, m: 1, l: 0.2 }),
      fila({ cod: '77201041', w: 5, m: 1, l: 1 }),
      fila({ cod: 'C', w: 3, m: 1, l: 2 }),
    ], { ...OPTS, codigosSolo: [] });
    const cajas = (cod: string) => furgones.flatMap((f) => f.lineas).filter((l) => l.cod === cod)
      .reduce((s, l) => s + l.cajas, 0);
    expect(cajas('77201014')).toBe(5);
    expect(cajas('77201041')).toBe(5);
    expect(cajas('C')).toBe(3);
    expect(sinSubir).toEqual([{ codigo: '77201014', cajas: 3, cubicaje: 1 }]);
  });

  it('una lista de parejas vacía no amarra la pareja inicial', () => {
    const { furgones, sinSubir } = proponerSemana([
      fila({ cod: '77201014', w: 4, m: 1, l: 0.2 }),
      fila({ cod: '77201041', w: 2, m: 1, l: 1 }),
    ], { ...OPTS, parejas: [] });
    const cajas = (cod: string) => furgones.flatMap((f) => f.lineas).filter((l) => l.cod === cod)
      .reduce((s, l) => s + l.cajas, 0);
    expect(cajas('77201014')).toBe(4);
    expect(cajas('77201041')).toBe(2);
    expect(sinSubir).toEqual([]);
  });
});

describe('edición y enlace', () => {
  it('editar una línea no mueve las otras', () => {
    const lineas = [
      { codigo: 'A', cajasPropuestas: 10, cajas: 10 },
      { codigo: 'B', cajasPropuestas: 4, cajas: 4 },
    ];
    const out = aplicarCajas(lineas, 'A', 25);
    expect(out.find((l) => l.codigo === 'A')?.cajas).toBe(25);
    expect(out.find((l) => l.codigo === 'B')).toEqual(lineas[1]);
  });

  it('rechaza la segunda factura del furgón y el segundo furgón de la factura', () => {
    expect(rechazoDeEnlace({ folio: 'ya' }, { folio: 'nueva', furgonId: null })).toMatch(/furgón/);
    expect(rechazoDeEnlace({ folio: null }, { folio: 'nueva', furgonId: 'otro' })).toMatch(/factura/);
    expect(rechazoDeEnlace({ folio: null }, { folio: 'nueva', furgonId: null })).toBeNull();
  });
});

describe('tránsito no confirmado', () => {
  const base = (over: Partial<FurgonSemana>): FurgonSemana => ({
    numero: 1, dia: 'Lunes', dedicado: false, destino: 'bodega-san-jose',
    cliente: null, estado: 'enviado', folio: null,
    lineas: [{ codigo: 'A', cajasPropuestas: 10, cajas: 10 }],
    ...over,
  });

  it('suma lo enviado sin factura con destino San José', () => {
    const map = cajasNoConfirmadas([
      base({}),
      base({ numero: 2, lineas: [{ codigo: 'A', cajasPropuestas: 5, cajas: 5 }] }),
    ], 'bodega-san-jose');
    expect(map.get('A')).toBe(15);
  });

  it('la entrega directa no entra a ningún tránsito', () => {
    const map = cajasNoConfirmadas([
      base({ destino: DESTINO_DIRECTA, cliente: 'Ralda' }),
    ], 'bodega-san-jose');
    expect(map.size).toBe(0);
    expect(cajasNoConfirmadas([
      base({ destino: DESTINO_DIRECTA, cliente: 'Ralda' }),
    ], 'bodega-peten').size).toBe(0);
  });

  it('una factura ya enlazada sale de no confirmado', () => {
    const map = cajasNoConfirmadas([base({ folio: 'uuid' })], 'bodega-san-jose');
    expect(map.size).toBe(0);
  });
});

describe('recibo y hueco', () => {
  it('sugiere recibido sólo si el patio subió al menos las cajas de cada código', () => {
    const lineas = [{ codigo: 'A', cajas: 10 }];
    expect(patioAlcanza(lineas, null, { A: 100 })).toBe(false);
    expect(patioAlcanza(lineas, { A: 4 }, { A: 13 })).toBe(false);
    expect(patioAlcanza(lineas, { A: 4 }, { A: 14 })).toBe(true);
  });

  it('el faltante cabe sólo si no pasa la capacidad del furgón', () => {
    expect(cabeEnFurgon(90, 9, CAP)).toBe(true);
    expect(cabeEnFurgon(90, 11, CAP)).toBe(false);
  });
});

describe('fracción del mes', () => {
  it('cuenta los días del mes de la fecha, sin un porcentaje de ejemplo', () => {
    expect(fraccionMes('2026-12-01')).toEqual({ dia: 1, dias: 31 });
    expect(fraccionMes('2026-02-10')).toEqual({ dia: 10, dias: 28 });
  });
});
