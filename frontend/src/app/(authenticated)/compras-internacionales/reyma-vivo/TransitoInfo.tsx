'use client';

import { useEffect, useState } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { lineasTransitoConfirmado } from '../reyma/engine';
import { nombreDestino } from '@/lib/reyma/destinos';
import type { FacturaPdfLinea } from './types';

export interface FilaCalculo {
  nombre: string;
  monto: number;
}

function monto(n: number): string {
  return n.toLocaleString('es-GT', { maximumFractionDigits: 2 });
}

/** Celda estrecha, sin título, con el ⓘ que abre la cuenta de la columna de la izquierda. */
export function CeldaInfoTransito({ titulo, filas }: { titulo: string; filas: FilaCalculo[] }) {
  const [abierto, setAbierto] = useState(false);
  useEffect(() => {
    if (!abierto) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setAbierto(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [abierto]);
  const total = filas.reduce((s, f) => s + f.monto, 0);
  return (
    <td className="w-5 px-0 py-1 text-center">
      <button
        type="button"
        aria-label={`Ver el cálculo de ${titulo}`}
        onClick={() => setAbierto(true)}
        className="text-[11px] leading-none text-slate-400 hover:text-slate-700"
      >
        ⓘ
      </button>
      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="max-w-lg p-0" aria-labelledby="transito-calculo-titulo">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
            <h2 id="transito-calculo-titulo" className="text-base font-semibold text-slate-800">{titulo}</h2>
            <button
              type="button"
              aria-label="Cerrar"
              onClick={() => setAbierto(false)}
              className="rounded px-2 text-xl leading-none text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              ×
            </button>
          </div>
          <div className="max-h-[70vh] overflow-y-auto px-5 py-3">
            <table className="w-full text-sm">
              <tbody>
                {filas.map((f, i) => (
                  <tr key={`${f.nombre}-${i}`} className="border-t border-slate-100">
                    <td className="py-1.5 pr-3 text-slate-700">{f.nombre}</td>
                    <td className="py-1.5 text-right tabular-nums text-slate-900">{monto(f.monto)}</td>
                  </tr>
                ))}
                <tr className="border-t border-slate-300">
                  <td className="py-2 pr-3 font-semibold text-slate-900">Total</td>
                  <td className="py-2 text-right font-semibold tabular-nums text-slate-900">{monto(total)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </DialogContent>
      </Dialog>
    </td>
  );
}

export function filasTransitoConfirmado(
  facturas: FacturaPdfLinea[],
  codigo: string,
  destino?: string,
): FilaCalculo[] {
  return lineasTransitoConfirmado(facturas)
    .filter((l) => l.codigo === codigo && (destino === undefined || l.destino === destino))
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.factura.localeCompare(b.factura) || (a.guia ?? '').localeCompare(b.guia ?? ''))
    .map((l) => ({
      nombre: [l.guia, l.factura, l.fecha, nombreDestino(l.destino)].filter(Boolean).join(' · '),
      monto: Number(l.cantidad),
    }));
}

export function filasTransitoNoConfirmado(
  lineas: { codigo: string; corte: string; numero: number; cajas: number; destino: string }[],
  codigo: string,
): FilaCalculo[] {
  return lineas
    .filter((l) => l.codigo === codigo && l.destino === 'bodega-san-jose')
    .sort((a, b) => a.corte.localeCompare(b.corte) || a.numero - b.numero)
    .map((l) => ({
      nombre: `Semana del ${l.corte} · Furgón ${l.numero} · ${nombreDestino(l.destino)}`,
      monto: Number(l.cajas),
    }));
}
