/**
 * Agrupa el MRP de Reyma en furgones.
 *
 * Las líneas llegan en el orden del recorrido (menor cobertura primero).
 * Esta función no las reordena. Un código de `codigosSolo` viaja solo, en
 * furgones de floor(capacidad / cubicaje); lo que no completa otro furgón
 * de ese código no se sube. Una pareja viaja junta: las mismas cajas de
 * cada código en cada furgón, desde que aparece el primero de los dos.
 * El que pide de más se queda fuera. Si la pareja no cabe, sigue en el
 * furgón siguiente y otro producto puede usar el hueco. Un producto suelto
 * que no cabe se parte, y el resto es la primera línea del furgón siguiente.
 *
 * Después del armado, el hueco de cada furgón mixto se llena con
 * `CODIGO_RELLENO` cuando el llamador pasa su cubicaje. Entran las cajas
 * que caben, encima del pedido. Un furgón dedicado no se mezcla.
 */

/** Vaso térmico 8. Llena el hueco de los furgones mixtos. */
export const CODIGO_RELLENO = '77201000';

export interface ParejaCajas {
  a: string;
  b: string;
}

/** Tapa 16–32 oz y envase 16 oz. La lista arranca con esta pareja si nadie guardó otra. */
export const PAREJA_INICIAL: ParejaCajas = { a: '77201014', b: '77201041' };

export function validarParejas(
  parejas: ParejaCajas[],
): { ok: true; parejas: ParejaCajas[] } | { ok: false; error: string } {
  const out: ParejaCajas[] = [];
  const vistos = new Set<string>();
  for (const p of parejas) {
    const a = p.a.trim();
    const b = p.b.trim();
    if (!a || !b) return { ok: false, error: 'La pareja lleva dos códigos' };
    if (a === b) return { ok: false, error: 'Una pareja son dos códigos distintos' };
    if (a === CODIGO_RELLENO || b === CODIGO_RELLENO) {
      return { ok: false, error: 'El relleno del furgón no viaja en pareja' };
    }
    if (vistos.has(a) || vistos.has(b)) return { ok: false, error: 'Un código no puede estar en dos parejas' };
    vistos.add(a);
    vistos.add(b);
    out.push({ a, b });
  }
  return { ok: true, parejas: out };
}

/** La primera pareja válida de cada código. El relleno y un código repetido no entran. */
export function indiceParejas(parejas: ParejaCajas[] | undefined, avisos?: string[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const p of parejas ?? []) {
    const a = p.a.trim();
    const b = p.b.trim();
    if (!a || !b || a === b) continue;
    if (a === CODIGO_RELLENO || b === CODIGO_RELLENO) {
      avisos?.push(`${a} y ${b}: el relleno del furgón no viaja en pareja`);
      continue;
    }
    if (map.has(a) || map.has(b)) {
      avisos?.push(`${a} y ${b}: un código ya está en otra pareja`);
      continue;
    }
    map.set(a, b);
    map.set(b, a);
  }
  return map;
}

export function socioDe(parejas: ParejaCajas[] | undefined, codigo: string): string | null {
  return indiceParejas(parejas).get(codigo.trim()) ?? null;
}

/** Al cambiar las cajas de un código, la pareja del mismo furgón queda con ese mismo número. */
export function lineasConPareja(
  lineas: { codigo: string; cajas: number }[],
  presentes: Set<string>,
  parejas: ParejaCajas[] | undefined,
): { ok: true; lineas: { codigo: string; cajas: number }[] } | { ok: false; error: string } {
  const out = lineas.map((l) => ({ codigo: l.codigo, cajas: l.cajas }));
  for (const l of lineas) {
    const socio = socioDe(parejas, l.codigo);
    if (!socio) continue;
    const ya = out.find((x) => x.codigo === socio);
    if (ya) {
      if (Math.abs(ya.cajas - l.cajas) > 1e-6) {
        return { ok: false, error: `${l.codigo} y ${socio} tienen que llevar las mismas cajas` };
      }
      continue;
    }
    if (!presentes.has(socio)) {
      return { ok: false, error: `${l.codigo} viaja en pareja con ${socio} y ese código no está en el furgón` };
    }
    out.push({ codigo: socio, cajas: l.cajas });
  }
  return { ok: true, lineas: out };
}

export function parejasDeLista(raw: unknown): ParejaCajas[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: ParejaCajas[] = [];
  for (const item of raw) {
    if (Array.isArray(item) && typeof item[0] === 'string' && typeof item[1] === 'string') {
      out.push({ a: item[0], b: item[1] });
    } else if (item && typeof item === 'object') {
      const o = item as { a?: unknown; b?: unknown };
      if (typeof o.a === 'string' && typeof o.b === 'string') out.push({ a: o.a, b: o.b });
    }
  }
  return out;
}

export function rellenoDe(cubicaje: number | null | undefined): { codigo: string; cubicaje: number } | null {
  if (typeof cubicaje !== 'number' || !Number.isFinite(cubicaje) || !(cubicaje > 0)) return null;
  return { codigo: CODIGO_RELLENO, cubicaje };
}
export interface AgruparLineaIn {
  codigo: string;
  cajas: number;
  cubicaje: number;
}

export interface AgruparLinea {
  codigo: string;
  cajas: number;
  cubicaje: number;
}

export interface AgruparFurgon {
  no: number;
  dia: string | null;
  dedicado: boolean;
  lineas: AgruparLinea[];
  totalCajas: number;
  totalM3: number;
}

export interface AgruparSettings {
  capacidadM3: number;
  dias?: string[];
  maxPorDia?: number;
  codigosSolo?: string[];
  /** Pares que viajan con las mismas cajas en cada furgón. Un arreglo vacío no amarra a nadie. */
  parejas?: ParejaCajas[];
  /** Cuántos furgones ya quedaron antes. El primero de este resultado sigue esa cuenta. */
  yaArmados?: number;
  /** Cajas extra para llenar el hueco de cada furgón mixto. Un dedicado no lo recibe. */
  relleno?: { codigo: string; cubicaje: number } | null;
}

export interface AgruparResult {
  furgones: AgruparFurgon[];
  avisos: string[];
  /** Metros cúbicos colocados ÷ capacidad. El parcial del final entra en el decimal. */
  sugerido: number;
  sinSubir: AgruparLinea[];
}

export function sugeridoDe(totalM3: number, capacidad: number): number {
  if (!(capacidad > 0) || !Number.isFinite(totalM3)) return 0;
  return totalM3 / capacidad;
}

interface Abierto {
  dedicado: boolean;
  lineas: AgruparLinea[];
  totalM3: number;
  totalCajas: number;
}

export function agruparFurgones(lineas: AgruparLineaIn[], settings: AgruparSettings): AgruparResult {
  const cap = settings.capacidadM3;
  if (!Number.isFinite(cap) || cap <= 0) {
    throw new Error('agruparFurgones: capacidadM3 debe ser un número mayor que cero');
  }
  const solos = new Set((settings.codigosSolo ?? []).map((c) => c.trim()).filter(Boolean));
  const orden = normalizar(lineas);
  const abiertos: Abierto[] = [];
  const sinSubir: AgruparLinea[] = [];
  const avisos: string[] = [];
  const parejaDe = indiceParejas(settings.parejas, avisos);
  for (const [codigo, socio] of parejaDe) {
    if (codigo > socio) continue;
    const estabaA = solos.delete(codigo);
    const estabaB = solos.delete(socio);
    if (estabaA || estabaB) avisos.push(`${codigo} y ${socio} viajan en pareja, no solos`);
  }
  const colocados = new Set<string>();
  let actual: Abierto | null = null;

  const abrir = (dedicado: boolean): Abierto => {
    const f: Abierto = { dedicado, lineas: [], totalM3: 0, totalCajas: 0 };
    abiertos.push(f);
    return f;
  };
  const agregar = (f: Abierto, codigo: string, cajas: number, cubicaje: number) => {
    const ya = f.lineas.find((l) => l.codigo === codigo);
    if (ya) ya.cajas += cajas;
    else f.lineas.push({ codigo, cajas, cubicaje });
    f.totalCajas += cajas;
    f.totalM3 += cajas * cubicaje;
  };

  for (const linea of orden) {
    if (colocados.has(linea.codigo)) continue;
    const socio = parejaDe.get(linea.codigo);
    if (socio) {
      colocados.add(linea.codigo);
      colocados.add(socio);
      const otra = orden.find((l) => l.codigo === socio);
      if (!otra) {
        sinSubir.push({ codigo: linea.codigo, cajas: linea.cajas, cubicaje: linea.cubicaje });
        avisos.push(`${linea.codigo}: su pareja ${socio} no tiene cajas y se queda fuera`);
        continue;
      }
      const matched = Math.min(linea.cajas, otra.cajas);
      if (linea.cajas - matched > 1e-9) {
        sinSubir.push({ codigo: linea.codigo, cajas: linea.cajas - matched, cubicaje: linea.cubicaje });
        avisos.push(`${linea.codigo}: ${linea.cajas - matched} cajas no viajan en pareja y se quedan fuera`);
      }
      if (otra.cajas - matched > 1e-9) {
        sinSubir.push({ codigo: otra.codigo, cajas: otra.cajas - matched, cubicaje: otra.cubicaje });
        avisos.push(`${otra.codigo}: ${otra.cajas - matched} cajas no viajan en pareja y se quedan fuera`);
      }
      let resto = matched;
      const porPar = linea.cubicaje + otra.cubicaje;
      while (resto > 1e-9) {
        if (!actual || actual.dedicado) actual = abrir(false);
        const espacio = cap - actual.totalM3;
        const caben = Math.floor((espacio + 1e-9) / porPar);
        if (caben < 1) {
          if (actual.totalM3 <= 1e-9) {
            sinSubir.push({ codigo: linea.codigo, cajas: resto, cubicaje: linea.cubicaje });
            sinSubir.push({ codigo: otra.codigo, cajas: resto, cubicaje: otra.cubicaje });
            avisos.push(`${linea.codigo} y ${otra.codigo}: una pareja de cajas no cabe en el furgón`);
            abiertos.pop();
            actual = null;
            break;
          }
          actual = abrir(false);
          continue;
        }
        const poner = Math.min(resto, caben);
        agregar(actual, linea.codigo, poner, linea.cubicaje);
        agregar(actual, otra.codigo, poner, otra.cubicaje);
        resto -= poner;
        if (resto > 1e-9) actual = null;
      }
      continue;
    }

    if (solos.has(linea.codigo)) {
      const porFurgon = Math.floor(cap / linea.cubicaje);
      let resto = linea.cajas;
      if (porFurgon > 0) {
        while (resto >= porFurgon) {
          const f = abrir(true);
          agregar(f, linea.codigo, porFurgon, linea.cubicaje);
          resto -= porFurgon;
        }
      }
      if (resto > 0) {
        sinSubir.push({ codigo: linea.codigo, cajas: resto, cubicaje: linea.cubicaje });
        avisos.push(
          `${linea.codigo}: ${resto} cajas no completan un furgón y se quedan fuera`,
        );
      }
      actual = null;
      continue;
    }

    let resto = linea.cajas;
    while (resto > 0) {
      if (!actual || actual.dedicado) actual = abrir(false);
      const espacio = cap - actual.totalM3;
      const caben = Math.floor((espacio + 1e-9) / linea.cubicaje);
      if (caben < 1) {
        if (actual.totalM3 <= 1e-9) {
          sinSubir.push({ codigo: linea.codigo, cajas: resto, cubicaje: linea.cubicaje });
          avisos.push(`${linea.codigo}: una caja no cabe en el furgón`);
          abiertos.pop();
          actual = null;
          break;
        }
        actual = abrir(false);
        continue;
      }
      const poner = Math.min(resto, caben);
      agregar(actual, linea.codigo, poner, linea.cubicaje);
      resto -= poner;
      if (resto > 0) actual = null;
    }
  }

  const extra = rellenarHuecos(abiertos, cap, settings.relleno);
  if (extra > 0 && settings.relleno) {
    avisos.push(`${settings.relleno.codigo}: ${extra} cajas de relleno para llenar el hueco`);
  }

  const ya = settings.yaArmados ?? 0;
  const dias = (settings.dias ?? []).filter((d) => d.trim() !== '');
  const max = settings.maxPorDia;
  const asigna = dias.length > 0 && max != null && Number.isFinite(max) && max > 0;
  const cupo = asigna ? dias.length * (max as number) : 0;
  const furgones: AgruparFurgon[] = abiertos.map((f, i) => {
    const idx = ya + i;
    return {
      no: idx + 1,
      dia: asigna && idx < cupo ? dias[Math.floor(idx / (max as number))] : null,
      dedicado: f.dedicado,
      lineas: f.lineas,
      totalCajas: f.totalCajas,
      totalM3: f.totalM3,
    };
  });
  const sinDia = furgones.filter((f) => f.dia === null).length;
  if (asigna && sinDia > 0) {
    avisos.push(
      `${sinDia} furgones exceden el cupo semanal (${dias.length} días × ${max}/día)`,
    );
  }
  const totalM3 = furgones.reduce((s, f) => s + f.totalM3, 0);
  return { furgones, avisos, sugerido: sugeridoDe(totalM3, cap), sinSubir };
}

function rellenarHuecos(
  abiertos: Abierto[],
  cap: number,
  relleno: { codigo: string; cubicaje: number } | null | undefined,
): number {
  if (!relleno || !(relleno.cubicaje > 0)) return 0;
  let extra = 0;
  for (const f of abiertos) {
    if (f.dedicado || f.lineas.length === 0) continue;
    const espacio = cap - f.totalM3;
    const caben = Math.floor((espacio + 1e-9) / relleno.cubicaje);
    if (caben < 1) continue;
    if (f.totalM3 + caben * relleno.cubicaje > cap + 1e-6) continue;
    const ya = f.lineas.find((l) => l.codigo === relleno.codigo);
    if (ya) ya.cajas += caben;
    else f.lineas.push({ codigo: relleno.codigo, cajas: caben, cubicaje: relleno.cubicaje });
    f.totalCajas += caben;
    f.totalM3 += caben * relleno.cubicaje;
    extra += caben;
  }
  return extra;
}

function normalizar(lineas: AgruparLineaIn[]): AgruparLineaIn[] {
  const out: AgruparLineaIn[] = [];
  const en = new Map<string, number>();
  for (const l of lineas) {
    if (!(l.cajas > 0) || !(l.cubicaje > 0) || !l.codigo) continue;
    const i = en.get(l.codigo);
    if (i == null) {
      en.set(l.codigo, out.length);
      out.push({ codigo: l.codigo, cajas: l.cajas, cubicaje: l.cubicaje });
    } else {
      out[i].cajas += l.cajas;
    }
  }
  return out;
}

export interface LineaCorte {
  codigo: string;
  cajas: number;
  cajasPropuestas: number;
  cubicaje: number;
}

export interface FurgonCorte {
  numero: number;
  dia: string | null;
  dedicado: boolean;
  lineas: LineaCorte[];
}

export type CorteResult =
  | { ok: true; furgones: FurgonCorte[] }
  | { ok: false; error: string };

/** El código sigue en el furgón siguiente. Las cajas de este furgón cambian y el complemento queda en el otro. La suma de los dos no se mueve. Si el código va en pareja, el otro código recibe el mismo corte. */
export function aplicarCorte(
  furgones: FurgonCorte[],
  numero: number,
  codigo: string,
  cajas: number,
  parejas?: ParejaCajas[],
): CorteResult {
  const una = cortarUna(furgones, numero, codigo, cajas);
  const socio = socioDe(parejas, codigo);
  if (!una.ok || !socio) return una;
  const dos = cortarUna(una.furgones, numero, socio, cajas);
  if (!dos.ok) {
    if (dos.error === 'Ese producto no sigue en el furgón siguiente') {
      return { ok: false, error: `La pareja ${socio} no sigue en el furgón siguiente` };
    }
    return { ok: false, error: 'La pareja no tiene las mismas cajas en estos dos furgones' };
  }
  const cajasDe = (numeroF: number, cod: string) =>
    dos.furgones.find((f) => f.numero === numeroF)?.lineas.find((l) => l.codigo === cod)?.cajas ?? 0;
  const iguales = Math.abs(cajasDe(numero, codigo) - cajasDe(numero, socio)) <= 1e-6
    && Math.abs(cajasDe(numero + 1, codigo) - cajasDe(numero + 1, socio)) <= 1e-6;
  if (!iguales) return { ok: false, error: 'La pareja no tiene las mismas cajas en estos dos furgones' };
  return dos;
}

function cortarUna(
  furgones: FurgonCorte[],
  numero: number,
  codigo: string,
  cajas: number,
): CorteResult {
  const este = furgones.find((f) => f.numero === numero);
  const sig = furgones.find((f) => f.numero === numero + 1);
  if (!este) return { ok: false, error: 'No está ese furgón' };
  if (este.dedicado || sig?.dedicado) return { ok: false, error: 'Un furgón completo no se parte con otro producto' };
  const a = este.lineas.find((l) => l.codigo === codigo);
  const b = sig?.lineas.find((l) => l.codigo === codigo);
  if (!a || !b) return { ok: false, error: 'Ese producto no sigue en el furgón siguiente' };
  if (!Number.isFinite(cajas) || cajas < 0) return { ok: false, error: 'Las cajas no pueden ser negativas' };
  const suma = a.cajas + b.cajas;
  if (cajas > suma + 1e-9) return { ok: false, error: 'El corte no puede pasar la suma de los dos furgones' };
  const copia = clonar(furgones);
  const e2 = copia.find((f) => f.numero === numero)!;
  const s2 = copia.find((f) => f.numero === numero + 1)!;
  const la = e2.lineas.find((l) => l.codigo === codigo)!;
  const lb = s2.lineas.find((l) => l.codigo === codigo)!;
  la.cajas = cajas;
  lb.cajas = suma - cajas;
  e2.lineas = e2.lineas.filter((l) => l.cajas > 0);
  s2.lineas = s2.lineas.filter((l) => l.cajas > 0);
  return { ok: true, furgones: copia };
}

/** Mueve una línea suelta a otro furgón, o la saca del despacho cuando `hacia` es null. La pareja se mueve con ella. */
export function moverLinea(
  furgones: FurgonCorte[],
  desde: number,
  codigo: string,
  hacia: number | null,
  parejas?: ParejaCajas[],
): CorteResult {
  const una = moverUna(furgones, desde, codigo, hacia);
  const socio = socioDe(parejas, codigo);
  if (!una.ok || !socio) return una;
  const src = furgones.find((f) => f.numero === desde);
  if (!src?.lineas.some((l) => l.codigo === socio)) {
    return { ok: false, error: `La pareja ${socio} no está en ese furgón` };
  }
  return moverUna(una.furgones, desde, socio, hacia);
}

function moverUna(
  furgones: FurgonCorte[],
  desde: number,
  codigo: string,
  hacia: number | null,
): CorteResult {
  const src = furgones.find((f) => f.numero === desde);
  if (!src) return { ok: false, error: 'No está ese furgón' };
  if (src.dedicado) return { ok: false, error: 'Un furgón completo no se mezcla' };
  const linea = src.lineas.find((l) => l.codigo === codigo);
  if (!linea) return { ok: false, error: 'Ese furgón no tiene el producto' };
  if (hacia === desde) return { ok: true, furgones: clonar(furgones) };
  const copia = clonar(furgones);
  const src2 = copia.find((f) => f.numero === desde)!;
  if (hacia == null) {
    src2.lineas = src2.lineas.filter((l) => l.codigo !== codigo);
    return { ok: true, furgones: copia };
  }
  const dst = copia.find((f) => f.numero === hacia);
  if (!dst) return { ok: false, error: 'No está el furgón de destino' };
  if (dst.dedicado) return { ok: false, error: 'Un furgón completo no se mezcla' };
  const tomada = src2.lineas.find((l) => l.codigo === codigo)!;
  const ya = dst.lineas.find((l) => l.codigo === codigo);
  if (ya) {
    ya.cajas += tomada.cajas;
    ya.cajasPropuestas += tomada.cajasPropuestas;
  } else {
    dst.lineas.push({ ...tomada });
  }
  src2.lineas = src2.lineas.filter((l) => l.codigo !== codigo);
  return { ok: true, furgones: copia };
}

/** Rearma desde `congelados` en adelante. Los furgones congelados quedan con sus cajas. */
export function rearmarDesde(
  orden: AgruparLineaIn[],
  congelados: FurgonCorte[],
  settings: AgruparSettings,
): AgruparResult & { congelados: FurgonCorte[] } {
  const puesto = new Map<string, number>();
  for (const f of congelados) {
    for (const l of f.lineas) puesto.set(l.codigo, (puesto.get(l.codigo) ?? 0) + l.cajas);
  }
  const resto: AgruparLineaIn[] = [];
  for (const l of normalizar(orden)) {
    const queda = l.cajas - (puesto.get(l.codigo) ?? 0);
    if (queda > 1e-9) resto.push({ codigo: l.codigo, cajas: queda, cubicaje: l.cubicaje });
  }
  const ya = congelados.reduce((m, f) => Math.max(m, f.numero), 0);
  const packed = agruparFurgones(resto, { ...settings, yaArmados: ya });
  const m3Congelado = congelados.reduce(
    (s, f) => s + f.lineas.reduce((a, l) => a + l.cajas * l.cubicaje, 0),
    0,
  );
  const m3Nuevo = packed.furgones.reduce((s, f) => s + f.totalM3, 0);
  return {
    ...packed,
    sugerido: sugeridoDe(m3Congelado + m3Nuevo, settings.capacidadM3),
    congelados,
  };
}

function clonar(furgones: FurgonCorte[]): FurgonCorte[] {
  return furgones.map((f) => ({
    ...f,
    lineas: f.lineas.map((l) => ({ ...l })),
  }));
}

export interface TrozoFurgon {
  no: number;
  dia: string | null;
  dedicado: boolean;
  cajas: number;
  m3: number;
  parcial: boolean;
}

export interface FurgonVista {
  no: number;
  dia: string | null;
  dedicado: boolean;
  lineas: { codigo: string; cajas: number; cubicaje: number }[];
}

export function trozosPorCodigo(furgones: FurgonVista[]): Map<string, TrozoFurgon[]> {
  const cuentas = new Map<string, number>();
  for (const f of furgones) {
    for (const l of f.lineas) cuentas.set(l.codigo, (cuentas.get(l.codigo) ?? 0) + 1);
  }
  const map = new Map<string, TrozoFurgon[]>();
  for (const f of furgones) {
    for (const l of f.lineas) {
      const arr = map.get(l.codigo) ?? [];
      arr.push({
        no: f.no,
        dia: f.dia,
        dedicado: f.dedicado,
        cajas: l.cajas,
        m3: l.cajas * l.cubicaje,
        parcial: (cuentas.get(l.codigo) ?? 0) > 1,
      });
      map.set(l.codigo, arr);
    }
  }
  return map;
}

export type VistaFurgon<T> =
  | { tipo: 'banda'; no: number; dia: string | null; totalM3: number; totalCajas: number; dedicado: boolean }
  | { tipo: 'fila'; row: T; trozos: TrozoFurgon[] }
  | { tipo: 'titulo'; texto: string };

/** El orden de `rows`, con una banda cada vez que cambia el primer furgón del producto. */
export function vistaEnOrden<T extends { cod: string }>(rows: T[], furgones: FurgonVista[]): VistaFurgon<T>[] {
  const trozos = trozosPorCodigo(furgones);
  const porNo = indiceFurgones(furgones);
  const out: VistaFurgon<T>[] = [];
  let ultimo: number | null = null;
  for (const row of rows) {
    const t = trozos.get(row.cod) ?? [];
    const no = t[0]?.no ?? null;
    if (no != null && no !== ultimo) {
      out.push(bandaDe(porNo.get(no)!));
      ultimo = no;
    }
    out.push({ tipo: 'fila', row, trozos: t });
  }
  return out;
}

/** Bandas de furgón, y al final lo que no subió. Un código partido aparece una vez en cada furgón. */
export function vistaAgrupada<T extends { cod: string }>(rows: T[], furgones: FurgonVista[]): VistaFurgon<T>[] {
  const trozos = trozosPorCodigo(furgones);
  const porCod = new Map(rows.map((r) => [r.cod, r]));
  const out: VistaFurgon<T>[] = [];
  const subidos = new Set<string>();
  for (const f of furgones) {
    out.push(bandaDe(f));
    for (const l of f.lineas) {
      const row = porCod.get(l.codigo);
      if (!row) continue;
      subidos.add(l.codigo);
      const deEste = (trozos.get(l.codigo) ?? []).filter((t) => t.no === f.no);
      out.push({ tipo: 'fila', row, trozos: deEste });
    }
  }
  const sueltos = rows.filter((r) => !subidos.has(r.cod));
  if (sueltos.length > 0) {
    out.push({ tipo: 'titulo', texto: 'Sin despacho' });
    for (const row of sueltos) out.push({ tipo: 'fila', row, trozos: [] });
  }
  return out;
}

function indiceFurgones(furgones: FurgonVista[]): Map<number, FurgonVista & { totalM3: number; totalCajas: number }> {
  const map = new Map<number, FurgonVista & { totalM3: number; totalCajas: number }>();
  for (const f of furgones) {
    map.set(f.no, {
      ...f,
      totalCajas: f.lineas.reduce((s, l) => s + l.cajas, 0),
      totalM3: f.lineas.reduce((s, l) => s + l.cajas * l.cubicaje, 0),
    });
  }
  return map;
}

function bandaDe(f: FurgonVista & { totalM3?: number; totalCajas?: number }): { tipo: 'banda'; no: number; dia: string | null; totalM3: number; totalCajas: number; dedicado: boolean } {
  const totalCajas = f.totalCajas ?? f.lineas.reduce((s, l) => s + l.cajas, 0);
  const totalM3 = f.totalM3 ?? f.lineas.reduce((s, l) => s + l.cajas * l.cubicaje, 0);
  return { tipo: 'banda', no: f.no, dia: f.dia, totalM3, totalCajas, dedicado: f.dedicado };
}
