/**
 * La pestaña cambia al instante y la respuesta vieja puede llegar después.
 * Wilmer, 2026-11-30: San José mostraba la exist. neta de General porque la
 * descarga de General, más lenta, pintaba encima.
 */
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { VivoClient } from '../VivoClient';

function row(cod: string) {
  return {
    productId: cod === 'FILA-GENERAL' ? 1 : 2,
    cod, desc: '', prov: '', cat: '',
    abc: 'A', purchaseOk: true, volM3: null, origen: null,
    exist: cod === 'FILA-GENERAL' ? 614 : 252,
    existencias: 0, reserved: 0, patio: 0,
    pending: 0, trans: 0, transOverridden: false,
    adic: 0, adicComercial: 0, sugBodega: null, adicRevision: 0, adicPorArea: {},
    transitoDetalle: [],
    p6: 0, p3: 10, h: 0, win: 5,
    f6: null, f3: null,
    mtd: null, mtdDias: null, mtdRitmo: null,
    seasonalMotivo: null,
    tendencia: { estado: 'no-evaluable', meses: [], subida: null },
    alerta: { estado: 'no-evaluable', motivo: null },
    doh: 5, sug: 0,
    flags: {
      pendingUnknown: false, seasonalLowConfidence: false, seasonalExcluded: false,
      tendenciaCreciente: false, revisar: false, sinReferenciaAnioAnterior: false,
    },
    referencias: [],
  };
}

function cuerpo(bodega: string, cod: string) {
  return {
    bodega,
    bodegas: ['General', 'San Jose VN', 'Zacapa', 'Petén'],
    rows: [row(cod)],
    meta: { count: 1, asOf: null, month: '2026-11', coberturaDias: 30, lastSync: null },
  };
}

function deferred() {
  let release: () => void = () => {};
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
}

function codigosEnTabla(): string[] {
  return screen.queryAllByRole('row').slice(1).map((tr) => tr.querySelector('td')?.textContent ?? '');
}

function bodegaPedida(input: RequestInfo | URL): string {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  return new URL(raw, 'http://localhost').searchParams.get('bodega') ?? 'General';
}

it('una respuesta tardía de General no reemplaza las filas de San José', async () => {
  const user = userEvent.setup();
  const held: { bodega: string; release: () => void }[] = [];
  global.fetch = jest.fn((input: RequestInfo | URL) => {
    const bodega = bodegaPedida(input);
    const gate = deferred();
    held.push({ bodega, release: gate.release });
    const cod = bodega === 'General' ? 'FILA-GENERAL' : 'FILA-SJ';
    return gate.promise.then(() => ({ ok: true, json: async () => cuerpo(bodega, cod) }));
  }) as unknown as typeof fetch;

  render(<VivoClient />);
  await waitFor(() => expect(held).toHaveLength(1));
  held[0].release();
  await waitFor(() => expect(codigosEnTabla()).toEqual(['FILA-GENERAL']));

  await user.click(screen.getByRole('button', { name: 'Actualizar' }));
  await waitFor(() => expect(held).toHaveLength(2));
  await user.click(screen.getByRole('button', { name: 'San José' }));
  await waitFor(() => expect(held).toHaveLength(3));
  expect(held[1].bodega).toBe('General');
  expect(held[2].bodega).toBe('San Jose VN');

  held[2].release();
  await waitFor(() => expect(codigosEnTabla()).toEqual(['FILA-SJ']));

  await act(async () => {
    held[1].release();
    await new Promise((r) => setTimeout(r, 20));
  });
  expect(codigosEnTabla()).toEqual(['FILA-SJ']);
  expect(screen.getByText(/bodega San Jose VN/)).toBeInTheDocument();
});

it('no pinta una descarga que nombra otra bodega', async () => {
  const user = userEvent.setup();
  const held: { bodega: string; release: () => void }[] = [];
  global.fetch = jest.fn((input: RequestInfo | URL) => {
    const pedida = bodegaPedida(input);
    const gate = deferred();
    held.push({ bodega: pedida, release: gate.release });
    const bodegaCuerpo = pedida === 'San Jose VN' ? 'General' : pedida;
    const cod = pedida === 'San Jose VN' ? 'FILA-AJENA' : 'FILA-GENERAL';
    return gate.promise.then(() => ({
      ok: true,
      json: async () => cuerpo(bodegaCuerpo, cod),
    }));
  }) as unknown as typeof fetch;

  render(<VivoClient />);
  await waitFor(() => expect(held).toHaveLength(1));
  held[0].release();
  await waitFor(() => expect(codigosEnTabla()).toEqual(['FILA-GENERAL']));

  await user.click(screen.getByRole('button', { name: 'San José' }));
  await waitFor(() => expect(held).toHaveLength(2));
  held[1].release();

  expect(await screen.findByText(/Esos números no se mostraron/)).toBeInTheDocument();
  expect(screen.queryByRole('row', { name: /FILA-AJENA/ })).not.toBeInTheDocument();
  expect(codigosEnTabla()).toEqual([]);
});
