import {
  agruparFurgones,
  aplicarCorte,
  moverLinea,
  rearmarDesde,
  vistaAgrupada,
  vistaEnOrden,
  type FurgonCorte,
} from '../agruparFurgones';

const CAP = 100;

describe('agruparFurgones', () => {
  it('parte el producto que cruza la capacidad y el resto abre el furgón siguiente', () => {
    const { furgones } = agruparFurgones([
      { codigo: 'A', cajas: 200, cubicaje: 0.1 },
      { codigo: 'B', cajas: 150, cubicaje: 0.1 },
      { codigo: 'C', cajas: 800, cubicaje: 0.1 },
    ], { capacidadM3: CAP });
    expect(furgones).toHaveLength(2);
    expect(furgones[0].lineas.map((l) => [l.codigo, l.cajas])).toEqual([
      ['A', 200],
      ['B', 150],
      ['C', 650],
    ]);
    expect(furgones[0].totalM3).toBeCloseTo(100);
    expect(furgones[1].lineas).toEqual([{ codigo: 'C', cajas: 150, cubicaje: 0.1 }]);
    expect(furgones[1].totalM3).toBeCloseTo(15);
  });

  it('respeta el orden de entrada', () => {
    const { furgones } = agruparFurgones([
      { codigo: 'Z', cajas: 10, cubicaje: 1 },
      { codigo: 'A', cajas: 10, cubicaje: 1 },
    ], { capacidadM3: CAP });
    expect(furgones[0].lineas.map((l) => l.codigo)).toEqual(['Z', 'A']);
  });

  it('un código solo ocupa furgones enteros y el producto que sigue no se mezcla', () => {
    const { furgones, sinSubir, avisos } = agruparFurgones([
      { codigo: 'A', cajas: 10, cubicaje: 1 },
      { codigo: 'SOLO', cajas: 250, cubicaje: 0.5 },
      { codigo: 'B', cajas: 10, cubicaje: 1 },
    ], { capacidadM3: CAP, codigosSolo: ['SOLO'] });
    const dedicados = furgones.filter((f) => f.dedicado);
    expect(dedicados).toHaveLength(1);
    expect(dedicados[0].lineas).toEqual([{ codigo: 'SOLO', cajas: 200, cubicaje: 0.5 }]);
    expect(furgones.map((f) => f.lineas.map((l) => l.codigo))).toEqual([['A'], ['SOLO'], ['B']]);
    expect(sinSubir).toEqual([{ codigo: 'SOLO', cajas: 50, cubicaje: 0.5 }]);
    expect(avisos.some((a) => a.includes('SOLO'))).toBe(true);
  });

  it('llena el hueco de cada furgón mixto y no mezcla el dedicado', () => {
    const { furgones, sinSubir, avisos } = agruparFurgones([
      { codigo: 'A', cajas: 10, cubicaje: 1 },
      { codigo: 'SOLO', cajas: 250, cubicaje: 0.5 },
      { codigo: 'B', cajas: 10, cubicaje: 1 },
    ], {
      capacidadM3: CAP,
      codigosSolo: ['SOLO'],
      relleno: { codigo: '77201000', cubicaje: 0.2 },
    });
    const a = furgones.find((f) => f.lineas.some((l) => l.codigo === 'A'));
    const b = furgones.find((f) => f.lineas.some((l) => l.codigo === 'B'));
    const solo = furgones.find((f) => f.dedicado);
    expect(a?.lineas).toEqual([
      { codigo: 'A', cajas: 10, cubicaje: 1 },
      { codigo: '77201000', cajas: 450, cubicaje: 0.2 },
    ]);
    expect(a?.totalM3).toBeCloseTo(100);
    expect(b?.totalM3).toBeCloseTo(100);
    expect(solo?.lineas).toEqual([{ codigo: 'SOLO', cajas: 200, cubicaje: 0.5 }]);
    expect(sinSubir).toEqual([{ codigo: 'SOLO', cajas: 50, cubicaje: 0.5 }]);
    expect(avisos.some((t) => t.includes('77201000') && t.includes('900'))).toBe(true);
  });

  it('suma el relleno a las cajas que el pedido ya traía de ese código', () => {
    const { furgones } = agruparFurgones(
      [{ codigo: '77201000', cajas: 100, cubicaje: 0.2 }],
      { capacidadM3: CAP, relleno: { codigo: '77201000', cubicaje: 0.2 } },
    );
    expect(furgones).toHaveLength(1);
    expect(furgones[0].lineas).toEqual([{ codigo: '77201000', cajas: 500, cubicaje: 0.2 }]);
    expect(furgones[0].totalM3).toBeCloseTo(100);
  });

  it('deja el hueco cuando no cabe una caja del relleno', () => {
    const { furgones, avisos } = agruparFurgones(
      [{ codigo: 'A', cajas: 99, cubicaje: 1 }],
      { capacidadM3: CAP, relleno: { codigo: '77201000', cubicaje: 2 } },
    );
    expect(furgones[0].lineas).toEqual([{ codigo: 'A', cajas: 99, cubicaje: 1 }]);
    expect(avisos.some((t) => t.includes('relleno'))).toBe(false);
  });

  it('425 m³ en un furgón de 100 se leen 4.25 y el quinto es el parcial', () => {
    const { furgones, sugerido } = agruparFurgones(
      [{ codigo: 'X', cajas: 4250, cubicaje: 0.1 }],
      { capacidadM3: CAP },
    );
    expect(furgones).toHaveLength(5);
    expect(furgones[4].totalM3).toBeCloseTo(25);
    expect(sugerido).toBeCloseTo(4.25);
  });

  it('la pareja viaja con las mismas cajas y el sobrante del mayor se queda fuera', () => {
    const { furgones, sinSubir, avisos } = agruparFurgones([
      { codigo: 'A', cajas: 8, cubicaje: 1 },
      { codigo: 'B', cajas: 5, cubicaje: 1 },
      { codigo: 'C', cajas: 3, cubicaje: 1 },
    ], { capacidadM3: CAP, parejas: [{ a: 'A', b: 'B' }] });
    expect(furgones[0].dedicado).toBe(false);
    expect(furgones[0].lineas).toEqual([
      { codigo: 'A', cajas: 5, cubicaje: 1 },
      { codigo: 'B', cajas: 5, cubicaje: 1 },
    ]);
    expect(furgones[1].lineas).toEqual([{ codigo: 'C', cajas: 3, cubicaje: 1 }]);
    expect(sinSubir).toEqual([{ codigo: 'A', cajas: 3, cubicaje: 1 }]);
    expect(avisos.some((t) => t.includes('A') && t.includes('3'))).toBe(true);
  });

  it('parte la pareja y el producto que sigue usa el hueco del último furgón', () => {
    const { furgones } = agruparFurgones([
      { codigo: 'A', cajas: 6, cubicaje: 1 },
      { codigo: 'C', cajas: 3, cubicaje: 1 },
      { codigo: 'B', cajas: 6, cubicaje: 1 },
    ], { capacidadM3: 10, parejas: [{ a: 'A', b: 'B' }] });
    expect(furgones[0].lineas.map((l) => [l.codigo, l.cajas])).toEqual([['A', 5], ['B', 5]]);
    expect(furgones[1].lineas.map((l) => [l.codigo, l.cajas])).toEqual([['A', 1], ['B', 1], ['C', 3]]);
  });

  it('si la pareja no tiene cajas de uno, el otro se queda fuera', () => {
    const { furgones, sinSubir } = agruparFurgones(
      [{ codigo: 'A', cajas: 4, cubicaje: 1 }],
      { capacidadM3: CAP, parejas: [{ a: 'A', b: 'B' }] },
    );
    expect(furgones).toHaveLength(0);
    expect(sinSubir).toEqual([{ codigo: 'A', cajas: 4, cubicaje: 1 }]);
  });

  it('una pareja que no cabe en un furgón vacío no abre furgón', () => {
    const { furgones, sinSubir } = agruparFurgones([
      { codigo: 'A', cajas: 2, cubicaje: 6 },
      { codigo: 'B', cajas: 2, cubicaje: 6 },
    ], { capacidadM3: 10, parejas: [{ a: 'A', b: 'B' }] });
    expect(furgones).toHaveLength(0);
    expect(sinSubir.map((l) => [l.codigo, l.cajas])).toEqual([['A', 2], ['B', 2]]);
  });

  it('un código que está en las dos listas viaja en pareja, y el relleno sigue llenando el mixto', () => {
    const { furgones, avisos } = agruparFurgones([
      { codigo: 'A', cajas: 2, cubicaje: 1 },
      { codigo: 'B', cajas: 2, cubicaje: 1 },
    ], {
      capacidadM3: 10,
      codigosSolo: ['A'],
      parejas: [{ a: 'A', b: 'B' }],
      relleno: { codigo: '77201000', cubicaje: 1 },
    });
    expect(furgones).toHaveLength(1);
    expect(furgones[0].dedicado).toBe(false);
    expect(furgones[0].lineas.map((l) => [l.codigo, l.cajas])).toEqual([
      ['A', 2],
      ['B', 2],
      ['77201000', 6],
    ]);
    expect(avisos.some((t) => t.includes('en pareja, no solos'))).toBe(true);
  });

  it('tapa y vaso de 16 onzas: 553 cajas de cada uno llenan un furgón de 100', () => {
    const tapa = 0.03965;
    const vaso = 0.141;
    const { furgones, sinSubir } = agruparFurgones([
      { codigo: '77201014', cajas: 1257, cubicaje: tapa },
      { codigo: '77201041', cajas: 800, cubicaje: vaso },
    ], { capacidadM3: CAP, parejas: [{ a: '77201014', b: '77201041' }] });
    expect(furgones.map((f) => f.lineas.map((l) => l.cajas))).toEqual([
      [553, 553],
      [247, 247],
    ]);
    expect(furgones.every((f) => !f.dedicado)).toBe(true);
    expect(sinSubir).toEqual([{ codigo: '77201014', cajas: 457, cubicaje: tapa }]);
    expect(furgones[0].totalM3).toBeLessThanOrEqual(CAP + 1e-9);
    expect(furgones[1].totalM3).toBeLessThanOrEqual(CAP + 1e-9);
  });

  it('asigna días en orden y deja sin día lo que pasa el cupo', () => {
    const { furgones, avisos } = agruparFurgones(
      [{ codigo: 'X', cajas: 400, cubicaje: 1 }],
      { capacidadM3: CAP, dias: ['Lunes', 'Martes'], maxPorDia: 1 },
    );
    expect(furgones.map((f) => f.dia)).toEqual(['Lunes', 'Martes', null, null]);
    expect(avisos.some((a) => a.includes('cupo'))).toBe(true);
  });
});

describe('editar la agrupación', () => {
  const base = (): FurgonCorte[] => [
    { numero: 1, dia: 'Lunes', dedicado: false, lineas: [{ codigo: 'A', cajas: 1000, cajasPropuestas: 1000, cubicaje: 0.1 }] },
    { numero: 2, dia: 'Lunes', dedicado: false, lineas: [{ codigo: 'A', cajas: 1000, cajasPropuestas: 1000, cubicaje: 0.1 }] },
    { numero: 3, dia: 'Martes', dedicado: false, lineas: [{ codigo: 'A', cajas: 1000, cajasPropuestas: 1000, cubicaje: 0.1 }] },
    { numero: 4, dia: 'Martes', dedicado: false, lineas: [{ codigo: 'A', cajas: 1000, cajasPropuestas: 1000, cubicaje: 0.1 }] },
    { numero: 5, dia: 'Miércoles', dedicado: false, lineas: [{ codigo: 'A', cajas: 250, cajasPropuestas: 250, cubicaje: 0.1 }] },
  ];

  it('el corte del furgón 4 mueve el complemento al 5 y deja quietos los anteriores', () => {
    const antes = base();
    const r = aplicarCorte(antes, 4, 'A', 800);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.furgones[0].lineas).toEqual(antes[0].lineas);
    expect(r.furgones[1].lineas).toEqual(antes[1].lineas);
    expect(r.furgones[2].lineas).toEqual(antes[2].lineas);
    expect(r.furgones[3].lineas[0].cajas).toBe(800);
    expect(r.furgones[4].lineas[0].cajas).toBe(450);
    expect(antes[3].lineas[0].cajas).toBe(1000);
  });

  it('mover una línea suelta no toca las otras del furgón de origen', () => {
    const furgones: FurgonCorte[] = [
      {
        numero: 1, dia: null, dedicado: false,
        lineas: [
          { codigo: 'A', cajas: 10, cajasPropuestas: 10, cubicaje: 1 },
          { codigo: 'B', cajas: 4, cajasPropuestas: 4, cubicaje: 1 },
        ],
      },
      {
        numero: 2, dia: null, dedicado: false,
        lineas: [{ codigo: 'C', cajas: 3, cajasPropuestas: 3, cubicaje: 1 }],
      },
    ];
    const r = moverLinea(furgones, 1, 'B', 2);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.furgones[0].lineas.map((l) => l.codigo)).toEqual(['A']);
    expect(r.furgones[1].lineas.map((l) => [l.codigo, l.cajas])).toEqual([['C', 3], ['B', 4]]);
  });

  const pareja = [{ a: 'A', b: 'B' }];

  it('el corte de un código de la pareja mueve las mismas cajas del otro', () => {
    const furgones: FurgonCorte[] = [
      { numero: 1, dia: null, dedicado: false, lineas: [
        { codigo: 'A', cajas: 5, cajasPropuestas: 5, cubicaje: 1 },
        { codigo: 'B', cajas: 5, cajasPropuestas: 5, cubicaje: 1 },
      ] },
      { numero: 2, dia: null, dedicado: false, lineas: [
        { codigo: 'A', cajas: 3, cajasPropuestas: 3, cubicaje: 1 },
        { codigo: 'B', cajas: 3, cajasPropuestas: 3, cubicaje: 1 },
      ] },
    ];
    const r = aplicarCorte(furgones, 1, 'A', 4, pareja);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.furgones[0].lineas.map((l) => [l.codigo, l.cajas])).toEqual([['A', 4], ['B', 4]]);
    expect(r.furgones[1].lineas.map((l) => [l.codigo, l.cajas])).toEqual([['A', 4], ['B', 4]]);
  });

  it('mover un código de la pareja mueve al otro al mismo furgón', () => {
    const furgones: FurgonCorte[] = [
      { numero: 1, dia: null, dedicado: false, lineas: [
        { codigo: 'A', cajas: 5, cajasPropuestas: 5, cubicaje: 1 },
        { codigo: 'B', cajas: 5, cajasPropuestas: 5, cubicaje: 1 },
        { codigo: 'C', cajas: 1, cajasPropuestas: 1, cubicaje: 1 },
      ] },
      { numero: 2, dia: null, dedicado: false, lineas: [
        { codigo: 'D', cajas: 1, cajasPropuestas: 1, cubicaje: 1 },
      ] },
    ];
    const r = moverLinea(furgones, 1, 'A', 2, pareja);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.furgones[0].lineas.map((l) => l.codigo)).toEqual(['C']);
    expect(r.furgones[1].lineas.map((l) => [l.codigo, l.cajas])).toEqual([['D', 1], ['A', 5], ['B', 5]]);
  });

  it('rearmar deja igual el furgón congelado y arma el resto de la pareja con las mismas cajas', () => {
    const congelados: FurgonCorte[] = [{
      numero: 1, dia: 'Lunes', dedicado: false,
      lineas: [
        { codigo: 'A', cajas: 2, cajasPropuestas: 2, cubicaje: 1 },
        { codigo: 'B', cajas: 2, cajasPropuestas: 2, cubicaje: 1 },
      ],
    }];
    const r = rearmarDesde(
      [
        { codigo: 'A', cajas: 6, cubicaje: 1 },
        { codigo: 'B', cajas: 6, cubicaje: 1 },
      ],
      congelados,
      { capacidadM3: 10, parejas: pareja },
    );
    expect(congelados[0].lineas.map((l) => l.cajas)).toEqual([2, 2]);
    expect(r.furgones[0].no).toBe(2);
    expect(r.furgones[0].lineas.map((l) => [l.codigo, l.cajas])).toEqual([['A', 4], ['B', 4]]);
  });

  it('rearmar desde el 2 conserva las cajas editadas del 1', () => {
    const congelados: FurgonCorte[] = [{
      numero: 1, dia: 'Lunes', dedicado: false,
      lineas: [{ codigo: 'A', cajas: 50, cajasPropuestas: 100, cubicaje: 1 }],
    }];
    const r = rearmarDesde(
      [
        { codigo: 'A', cajas: 100, cubicaje: 1 },
        { codigo: 'B', cajas: 10, cubicaje: 1 },
      ],
      congelados,
      { capacidadM3: CAP, dias: ['Lunes'], maxPorDia: 3 },
    );
    expect(congelados[0].lineas[0].cajas).toBe(50);
    expect(r.furgones[0].no).toBe(2);
    expect(r.furgones[0].lineas.map((l) => [l.codigo, l.cajas])).toEqual([['A', 50], ['B', 10]]);
  });

  it('rearmar rellena los furgones nuevos y deja el congelado como estaba', () => {
    const congelados: FurgonCorte[] = [{
      numero: 1, dia: 'Lunes', dedicado: false,
      lineas: [{ codigo: 'A', cajas: 50, cajasPropuestas: 50, cubicaje: 1 }],
    }];
    const r = rearmarDesde(
      [{ codigo: 'B', cajas: 10, cubicaje: 1 }],
      congelados,
      { capacidadM3: CAP, relleno: { codigo: '77201000', cubicaje: 0.5 } },
    );
    expect(congelados[0].lineas[0].cajas).toBe(50);
    expect(r.furgones[0].lineas.map((l) => [l.codigo, l.cajas])).toEqual([
      ['B', 10],
      ['77201000', 180],
    ]);
    expect(r.furgones[0].totalM3).toBeCloseTo(100);
  });
});

describe('vista', () => {
  const rows = [{ cod: 'A' }, { cod: 'B' }, { cod: 'C' }, { cod: 'D' }];
  const furgones = [
    { no: 1, dia: 'Lunes', dedicado: false, lineas: [
      { codigo: 'A', cajas: 10, cubicaje: 1 },
      { codigo: 'B', cajas: 5, cubicaje: 1 },
    ] },
    { no: 2, dia: 'Martes', dedicado: false, lineas: [
      { codigo: 'B', cajas: 4, cubicaje: 1 },
      { codigo: 'C', cajas: 8, cubicaje: 1 },
    ] },
  ];

  it('en el orden del MRP marca el cambio de furgón y deja el código partido en una fila', () => {
    const vista = vistaEnOrden(rows, furgones);
    const bandas = vista.filter((v) => v.tipo === 'banda');
    expect(bandas.map((b) => b.tipo === 'banda' && b.no)).toEqual([1, 2]);
    const filas = vista.filter((v) => v.tipo === 'fila');
    expect(filas).toHaveLength(4);
    const b = filas.find((v) => v.tipo === 'fila' && v.row.cod === 'B');
    expect(b && b.tipo === 'fila' && b.trozos.map((t) => t.no)).toEqual([1, 2]);
    expect(b && b.tipo === 'fila' && b.trozos.every((t) => t.parcial)).toBe(true);
  });

  it('agrupada repite el código partido y manda lo demás a sin despacho', () => {
    const vista = vistaAgrupada(rows, furgones);
    const filas = vista.filter((v) => v.tipo === 'fila').map((v) => v.tipo === 'fila' ? v.row.cod : '');
    expect(filas).toEqual(['A', 'B', 'B', 'C', 'D']);
    expect(vista.some((v) => v.tipo === 'titulo' && v.texto === 'Sin despacho')).toBe(true);
  });
});
