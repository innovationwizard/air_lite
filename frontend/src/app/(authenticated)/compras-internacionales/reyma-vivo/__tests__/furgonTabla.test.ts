import {
  asentarCentesimos,
  filasSaltando,
  fraseDeCapacidad,
  furgonesParciales,
  imprimirFurgones,
  textoDeFurgones,
  type FurgonCarga,
} from '../furgonTabla';

describe('textoDeFurgones', () => {
  it('junta los números seguidos y deja el hueco', () => {
    expect(textoDeFurgones([1, 2])).toBe('1, 2');
    expect(textoDeFurgones([5, 6, 7, 8, 9, 10, 11])).toBe('5\u201311');
    expect(textoDeFurgones([1, 2, 3, 13, 17])).toBe('1\u20133, 13, 17');
  });
});

describe('imprimirFurgones', () => {
  const furgones: FurgonCarga[] = [
    { no: 1, dia: 'Lunes', dedicado: false, lineas: [
      { codigo: 'A', cajas: 10, cubicaje: 1 },
      { codigo: '77201000', cajas: 1, cubicaje: 0.2 },
    ] },
    { no: 2, dia: 'Lunes', dedicado: false, lineas: [
      { codigo: '77201000', cajas: 10, cubicaje: 0.2 },
    ] },
    { no: 5, dia: 'Martes', dedicado: true, lineas: [{ codigo: 'SOLO', cajas: 629, cubicaje: 0.15898 }] },
    { no: 6, dia: 'Martes', dedicado: true, lineas: [{ codigo: 'SOLO', cajas: 629, cubicaje: 0.15898 }] },
  ];

  it('separa el relleno cuando las cajas pasan el pedido, y numera los solos', () => {
    const impresos = imprimirFurgones(furgones, '77201000', 6);
    expect(impresos[0].piezas.map((p) => [p.codigo, p.cajas, p.relleno])).toEqual([
      ['A', 10, false],
      ['77201000', 1, false],
    ]);
    expect(impresos[1].piezas.map((p) => [p.codigo, p.cajas, p.relleno])).toEqual([
      ['77201000', 5, false],
      ['77201000', 5, true],
    ]);
    expect(impresos[2].soloDe).toBe(2);
    expect(impresos[3].soloDe).toBe(2);
    expect(impresos[0].soloDe).toBeNull();
  });

  it('el pie es la suma de los metros impresos', () => {
    const [primero] = imprimirFurgones(furgones, '77201000', 100);
    const suma = primero.piezas.reduce((s, p) => s + p.m3, 0);
    expect(suma).toBeCloseTo(primero.m3, 10);
    expect(primero.cajas).toBe(primero.piezas.reduce((s, p) => s + p.cajas, 0));
  });
});

describe('asentarCentesimos', () => {
  it('cierra el céntimo en la última fila', () => {
    const out = asentarCentesimos([10.004, 10.004]);
    expect(Math.round(out[0] * 100)).toBe(1000);
    expect(Math.round(out[1] * 100)).toBe(1001);
    expect(out[0] + out[1]).toBeCloseTo(20.01, 5);
  });
});

describe('frase y salto', () => {
  it('nombra cada furgón cuyo pie no llega a la capacidad', () => {
    const impresos = imprimirFurgones([
      { no: 1, dia: null, dedicado: false, lineas: [{ codigo: 'A', cajas: 50, cubicaje: 1 }] },
      { no: 2, dia: null, dedicado: false, lineas: [{ codigo: 'A', cajas: 100, cubicaje: 1 }] },
    ], '77201000', 0);
    expect(furgonesParciales(impresos, 100)).toEqual([1]);
    const dos = (n: number) => n.toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    expect(fraseDeCapacidad(150, 100, [1])).toBe(`Los furgones de abajo suman ${dos(1.5)} de capacidad. El furgón 1 es el parcial.`);
    expect(fraseDeCapacidad(150, 100, [1, 3])).toBe(`Los furgones de abajo suman ${dos(1.5)} de capacidad. Los furgones 1 y 3 son parciales.`);
  });

  it('la banda dice en qué furgón empiezan y no mezcla a los que no viajan', () => {
    const filas = filasSaltando(
      [{ cod: 'B' }, { cod: 'A' }, { cod: 'C' }],
      [
        { no: 1, dia: null, dedicado: false, lineas: [{ codigo: 'A', cajas: 1, cubicaje: 1 }] },
        { no: 4, dia: null, dedicado: false, lineas: [{ codigo: 'B', cajas: 1, cubicaje: 1 }] },
      ],
    );
    expect(filas.map((f) => f.tipo === 'banda' ? `b${f.no}` : f.row.cod)).toEqual(['b1', 'A', 'b4', 'B', 'C']);
  });
});
