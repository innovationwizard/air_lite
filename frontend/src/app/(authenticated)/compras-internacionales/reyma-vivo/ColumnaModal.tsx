'use client';

import { useContext, useEffect, createContext, type ReactNode } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { explicacionColumna, type ColumnaId } from './explicacionColumnas';

const AbrirColumna = createContext<(id: ColumnaId) => void>(() => {});

export function useAbrirColumna(): (id: ColumnaId) => void {
  return useContext(AbrirColumna);
}

/** Pastilla neutra ya usada en las tablas del proyecto. */
const PASTILLA =
  'inline-flex items-center rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium leading-none text-gray-600';

const MENOS = '\u2212';

/**
 * Fila permanente bajo el texto del encabezado. El signo menos no es pastilla:
 * separa lo que se suma de lo que se resta. Cada pastilla se prende y se apaga
 * en la sesión; apagada es la misma pastilla con menos opacidad.
 */
function PillsEncabezado({
  tokens,
  off,
  onToggle,
}: {
  tokens: readonly string[];
  off?: ReadonlySet<string>;
  onToggle?: (etiqueta: string) => void;
}) {
  return (
    <span className="mt-0.5 flex flex-nowrap items-center justify-start gap-0.5 font-normal">
      {tokens.map((token, i) =>
        token === MENOS ? (
          <span key={i} className="px-0.5 text-[10px] font-medium leading-none text-gray-600">
            {MENOS}
          </span>
        ) : onToggle ? (
          <button
            key={`${token}-${i}`}
            type="button"
            aria-pressed={!(off?.has(token))}
            onClick={(e) => {
              e.stopPropagation();
              onToggle(token);
            }}
            className={`${PASTILLA} cursor-pointer${off?.has(token) ? ' opacity-40' : ''}`}
          >
            {token}
          </button>
        ) : (
          <span key={`${token}-${i}`} className={PASTILLA}>
            {token}
          </span>
        ),
      )}
    </span>
  );
}

/**
 * Un clic en el encabezado abre la cuenta de esa columna. El botón no ordena
 * la tabla. `pills` queda siempre visible bajo el texto: el rótulo y las
 * pastillas comparten el borde izquierdo, fuera del diálogo.
 */
export function ThCol({
  id,
  align = 'left',
  colSpan,
  className,
  pills,
  pillsOff,
  onPill,
  children,
}: {
  id: ColumnaId;
  align?: 'left' | 'right' | 'center';
  colSpan?: number;
  className?: string;
  pills?: readonly string[];
  pillsOff?: ReadonlySet<string>;
  onPill?: (etiqueta: string) => void;
  children: ReactNode;
}) {
  const abrir = useAbrirColumna();
  const alignClass = align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left';
  const conPills = Boolean(pills && pills.length > 0);
  const labelAlign = conPills ? 'text-left' : alignClass;
  return (
    <th
      colSpan={colSpan}
      className={['px-2 py-1.5 font-semibold whitespace-nowrap align-top', labelAlign, className ?? 'text-slate-600'].join(' ')}
    >
      <button
        type="button"
        onClick={() => abrir(id)}
        title="Ver la cuenta de esta columna"
        className={['block w-full cursor-pointer hover:underline decoration-dotted underline-offset-2', labelAlign].join(' ')}
      >
        {children}
      </button>
      {conPills && pills && <PillsEncabezado tokens={pills} off={pillsOff} onToggle={onPill} />}
    </th>
  );
}

export function ColumnaProvider({
  abierta,
  onAbrir,
  onCerrar,
  children,
}: {
  abierta: ColumnaId | null;
  onAbrir: (id: ColumnaId) => void;
  onCerrar: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!abierta) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCerrar();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [abierta, onCerrar]);

  const exp = abierta ? explicacionColumna(abierta) : null;

  return (
    <AbrirColumna.Provider value={onAbrir}>
      {children}
      <Dialog open={exp !== null} onOpenChange={(open) => { if (!open) onCerrar(); }}>
        {exp && (
          <DialogContent className="max-w-lg p-0" aria-labelledby="columna-cuenta-titulo">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 id="columna-cuenta-titulo" className="text-base font-semibold text-slate-800">
                {exp.titulo}
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                {exp.formula ? 'La misma cuenta para todos los productos.' : 'No es un cálculo.'}
              </p>
            </div>
            <div className="max-h-[70vh] overflow-y-auto px-5 py-4 text-sm text-slate-700">
              {exp.formula && (
                <p className="rounded border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[13px] leading-relaxed text-slate-800">
                  {exp.formula}
                </p>
              )}
              {exp.terminos.length > 0 && (
                <dl className={exp.formula ? 'mt-4 space-y-3' : 'space-y-3'}>
                  {exp.terminos.map((t) => (
                    <div key={t.nombre}>
                      <dt className="font-medium text-slate-800">{t.nombre}</dt>
                      <dd className="mt-0.5 text-slate-600">{t.cuenta}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {exp.origen && <p className="leading-relaxed">{exp.origen}</p>}
            </div>
            <div className="flex justify-end border-t border-slate-200 px-5 py-3">
              <button
                type="button"
                onClick={onCerrar}
                autoFocus
                className="rounded border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cerrar
              </button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </AbrirColumna.Provider>
  );
}
