/**
 * La tabla de furgones del MRP. Cada pieza es lo que va en ese furgón.
 * Los metros impresos de un furgón suman el pie, al céntimo.
 */

export interface LineaCarga {
  codigo: string;
  cajas: number;
  cubicaje: number;
}

export interface FurgonCarga {
  no: number;
  dia: string | null;
  dedicado: boolean;
  lineas: LineaCarga[];
}

export interface PiezaImpresa {
  codigo: string;
  cajas: number;
  m3: number;
  relleno: boolean;
}

export interface FurgonImpreso {
  no: number;
  dia: string | null;
  dedicado: boolean;
  piezas: PiezaImpresa[];
  cajas: number;
  m3: number;
  m3Real: number;
  /** Cuántos furgones solo comparten este código. Vacío si este furgón no viaja solo. */
  soloDe: number | null;
}

function aCentesimos(n: number): number {
  const signo = n >= 0 ? 1 : -1;
  return Math.round(n * 100 + signo * 1e-8);
}

/** Reparte el céntimo de cierre para que la suma impresa iguale el total redondeado. */
export function asentarCentesimos(valores: number[]): number[] {
  if (valores.length === 0) return [];
  const cent = valores.map(aCentesimos);
  let diff = aCentesimos(valores.reduce((a, b) => a + b, 0)) - cent.reduce((a, b) => a + b, 0);
  const out = cent.slice();
  for (let i = out.length - 1; i >= 0 && diff !== 0; i--) {
    const aplicar = diff > 0 ? diff : Math.max(diff, -out[i]);
    out[i] += aplicar;
    diff -= aplicar;
  }
  return out.map((c) => c / 100);
}

export function numerosDelCodigo(furgones: FurgonCarga[], codigo: string): number[] {
  const nos: number[] = [];
  for (const f of furgones) {
    if (f.lineas.some((l) => l.codigo === codigo && l.cajas > 0)) nos.push(f.no);
  }
  return nos;
}

/** 5, 6, 7 y 11 se leen «5–7, 11». */
export function textoDeFurgones(numeros: number[]): string {
  if (numeros.length === 0) return '';
  const orden = [...numeros].sort((a, b) => a - b);
  const tramos: string[] = [];
  let inicio = orden[0];
  let fin = orden[0];
  const cerrar = () => {
    tramos.push(inicio === fin ? String(inicio) : `${inicio}\u2013${fin}`);
  };
  for (let i = 1; i < orden.length; i++) {
    if (orden[i] === fin + 1) fin = orden[i];
    else {
      cerrar();
      inicio = orden[i];
      fin = orden[i];
    }
  }
  cerrar();
  return tramos.join(', ');
}

function codigoSolo(f: FurgonCarga): string | null {
  if (!f.dedicado || f.lineas.length === 0) return null;
  const codigo = f.lineas[0].codigo;
  return f.lineas.every((l) => l.codigo === codigo) ? codigo : null;
}

interface PiezaCruda {
  codigo: string;
  cajas: number;
  cubicaje: number;
  relleno: boolean;
}

function partirLinea(linea: LineaCarga, codigoRelleno: string, queda: number): { piezas: PiezaCruda[]; queda: number } {
  if (linea.codigo !== codigoRelleno) {
    return { piezas: [{ ...linea, relleno: false }], queda };
  }
  const dePedido = Math.min(linea.cajas, Math.max(queda, 0));
  const deRelleno = linea.cajas - dePedido;
  const piezas: PiezaCruda[] = [];
  if (dePedido > 1e-9) piezas.push({ ...linea, cajas: dePedido, relleno: false });
  if (deRelleno > 1e-9) piezas.push({ ...linea, cajas: deRelleno, relleno: true });
  return { piezas, queda: queda - dePedido };
}

/**
 * Separa las cajas de relleno de las del pedido semanal. El pedido se consume
 * en el orden de los furgones; lo que pasa de `cajasPedido` es relleno.
 */
export function imprimirFurgones(
  furgones: FurgonCarga[],
  codigoRelleno: string,
  cajasPedido: number,
): FurgonImpreso[] {
  const cuentas = new Map<string, number>();
  for (const f of furgones) {
    const codigo = codigoSolo(f);
    if (codigo) cuentas.set(codigo, (cuentas.get(codigo) ?? 0) + 1);
  }
  let queda = cajasPedido;
  return furgones.map((f) => {
    const crudas: PiezaCruda[] = [];
    for (const linea of f.lineas) {
      const partido = partirLinea(linea, codigoRelleno, queda);
      queda = partido.queda;
      crudas.push(...partido.piezas);
    }
    const metros = asentarCentesimos(crudas.map((p) => p.cajas * p.cubicaje));
    const piezas: PiezaImpresa[] = crudas.map((p, i) => ({
      codigo: p.codigo,
      cajas: p.cajas,
      m3: metros[i] ?? 0,
      relleno: p.relleno,
    }));
    const m3Real = crudas.reduce((s, p) => s + p.cajas * p.cubicaje, 0);
    const solo = codigoSolo(f);
    return {
      no: f.no,
      dia: f.dia,
      dedicado: f.dedicado,
      piezas,
      cajas: piezas.reduce((s, p) => s + p.cajas, 0),
      m3: aCentesimos(piezas.reduce((s, p) => s + p.m3, 0)) / 100,
      m3Real,
      soloDe: solo ? (cuentas.get(solo) ?? null) : null,
    };
  });
}

export function furgonesParciales(furgones: FurgonImpreso[], capacidad: number): number[] {
  return furgones.filter((f) => f.m3 < capacidad - 0.001).map((f) => f.no);
}

export function fraseDeCapacidad(totalM3: number, capacidad: number, parciales: number[]): string {
  const n = (capacidad > 0 ? totalM3 / capacidad : 0).toLocaleString('es-GT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  let frase = `Los furgones de abajo suman ${n} de capacidad.`;
  if (parciales.length === 1) frase += ` El furgón ${parciales[0]} es el parcial.`;
  else if (parciales.length > 1) {
    const lista = parciales.map(String);
    const ultimo = lista.pop();
    frase += ` Los furgones ${lista.join(', ')} y ${ultimo} son parciales.`;
  }
  return frase;
}

export type FilaSalto<T> =
  | { tipo: 'banda'; no: number }
  | { tipo: 'fila'; row: T; numeros: number[] };

/** Productos juntos según el primer furgón en que aparecen. La banda no trae metros. */
export function filasSaltando<T extends { cod: string }>(rows: T[], furgones: FurgonCarga[]): FilaSalto<T>[] {
  const marcadas = rows.map((row, i) => ({ row, i, numeros: numerosDelCodigo(furgones, row.cod) }));
  const con = marcadas.filter((x) => x.numeros.length > 0).sort((a, b) => a.numeros[0] - b.numeros[0] || a.i - b.i);
  const sin = marcadas.filter((x) => x.numeros.length === 0);
  const out: FilaSalto<T>[] = [];
  let ultimo: number | null = null;
  for (const x of con) {
    if (x.numeros[0] !== ultimo) {
      out.push({ tipo: 'banda', no: x.numeros[0] });
      ultimo = x.numeros[0];
    }
    out.push({ tipo: 'fila', row: x.row, numeros: x.numeros });
  }
  for (const x of sin) out.push({ tipo: 'fila', row: x.row, numeros: [] });
  return out;
}
