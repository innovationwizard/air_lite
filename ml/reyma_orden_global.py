"""Which confirmed purchase orders are the monthly central baseline.

Measured against production Odoo on 2026-12-11. The order Alexis calls
"la orden del mes" is a confirmed PO-P- (Centro de Distribución Central,
San José). PO-PZ-, PO-PE- and PO-PZ11- are Zacapa, Petén and entrega
directa; they are not this baseline.

The vendor reference names the month: "PEDIDO AGOSTO 2026",
"PEDIDO NOVIEMBRE -- BODEGA SAN JOSE VILLA NUEVA", "ORDEN INICIAL
DICIEMBRE 2026" together with "COMPLEMENTO ORDEN DICIEMBRE 2026".
A month can have more than one of these, and the baseline is all of them.

References that name the month but are a different order are left out:
entrega directa, extraordinaria, especial, bolsa, parcial, promoción,
furgón completo. In August that leaves PO-P-3003 and drops the bolsa
and the extraordinaria.

The months come from the clock in Guatemala (UTC−6, no daylight saving): this
month and the one before. An order placed in the previous calendar month still counts,
because the next month's order is sometimes sent before the month starts.
No month name and no year is written here as the current baseline.
"""

from __future__ import annotations

import unicodedata
from datetime import date, datetime, timedelta, timezone

# Guatemala is UTC−6 all year. A named zone would depend on the host's
# timezone database; this offset does not, and it does not change with the year.
ZONA = timezone(timedelta(hours=-6))

MESES = (
    '', 'ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO',
    'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE',
)

# A reference that names the month and also one of these is not the
# central monthly order. Measured exclusions, not a guess at wording
# we have not seen: August's bolsa and extraordinaria, July's especial.
MARCAS_AJENAS = (
    'ENTREGA DIRECTA',
    'EXTRAORDINARIA',
    'ESPECIAL',
    'BOLSA',
    'PARCIAL',
    'PROMOCION',
    'FURGON COMPLETO',
)

PREFIJO_CENTRAL = 'PO-P-'
ESTADOS_CONFIRMADOS = frozenset({'purchase', 'done'})


def meses_baseline(ahora=None):
    """(previous, current) as (year, month) in Guatemala."""
    if ahora is None:
        momento = datetime.now(ZONA)
    elif isinstance(ahora, datetime):
        momento = ahora.astimezone(ZONA) if ahora.tzinfo else ahora.replace(tzinfo=ZONA)
    else:
        momento = datetime(ahora.year, ahora.month, ahora.day, tzinfo=ZONA)
    actual = (momento.year, momento.month)
    previo = (momento.year - 1, 12) if momento.month == 1 else (momento.year, momento.month - 1)
    return previo, actual


def mes_iso(anio, mes):
    return f'{anio:04d}-{mes:02d}-01'


def _normalizar(texto):
    if not texto or texto is False:
        return ''
    plano = unicodedata.normalize('NFD', str(texto))
    sin_tilde = ''.join(c for c in plano if unicodedata.category(c) != 'Mn')
    return sin_tilde.upper()


def _prefijo(name):
    """PO-P-3280 -> PO-P-. PO-PZ11-0615 -> PO-PZ11-. Same cut as the transit sync."""
    if not name:
        return None
    partes = str(name).split('-')
    for i in range(len(partes) - 1, 0, -1):
        if partes[i] and partes[i][0].isdigit():
            return '-'.join(partes[:i]) + '-'
    return None


def _fecha_guatemala(create_date):
    if not create_date or create_date is False:
        return None
    texto = str(create_date).replace('T', ' ').replace('Z', '')[:19]
    if len(texto) == 10:
        bruto = datetime.strptime(texto, '%Y-%m-%d').replace(tzinfo=timezone.utc)
    else:
        bruto = datetime.strptime(texto, '%Y-%m-%d %H:%M:%S').replace(tzinfo=timezone.utc)
    return bruto.astimezone(ZONA).date()


def _ventana(anio, mes):
    """From the first day of the previous month through the end of this one."""
    if mes == 1:
        inicio = date(anio - 1, 12, 1)
    else:
        inicio = date(anio, mes - 1, 1)
    if mes == 12:
        fin = date(anio + 1, 1, 1)
    else:
        fin = date(anio, mes + 1, 1)
    return inicio, fin


def elegir_ordenes(ordenes, anio, mes):
    """Confirmed central POs whose vendor reference names this month.

    `ordenes` items need name, state, create_date, partner_ref.
    Returns those dicts, oldest first.
    """
    nombre_mes = MESES[mes]
    inicio, fin = _ventana(anio, mes)
    elegidas = []
    for orden in ordenes:
        if (orden.get('state') or '') not in ESTADOS_CONFIRMADOS:
            continue
        if _prefijo(orden.get('name')) != PREFIJO_CENTRAL:
            continue
        ref = _normalizar(orden.get('partner_ref'))
        if nombre_mes not in ref:
            continue
        if any(marca in ref for marca in MARCAS_AJENAS):
            continue
        fecha = _fecha_guatemala(orden.get('create_date'))
        if fecha is None or not (inicio <= fecha < fin):
            continue
        elegidas.append(orden)
    elegidas.sort(key=lambda o: (str(o.get('create_date') or ''), str(o.get('name') or '')))
    return elegidas


def elegir_baseline(ordenes, ahora=None):
    """POs for the previous month and for the current month, from the clock.

    Returns a list of (iso month 'YYYY-MM-01', [orders]). Empty months stay
    in the list so the caller can say that the month has no central order.
    """
    previo, actual = meses_baseline(ahora)
    return [(mes_iso(*par), elegir_ordenes(ordenes, *par)) for par in (previo, actual)]
