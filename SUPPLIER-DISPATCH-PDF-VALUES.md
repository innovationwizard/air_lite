The weekly furgón PDF reads the saved week plus the live product name. The monthly purchase-order PDF reads the cajas last written for that month. Those are the cajas last shown on the Pedido mensual tab.

## Weekly furgón PDF (Semana Reyma)

`Semana.pdf` and `PDF de este furgón` read these values.

| Name on the PDF or screen | Persisted | Table |
|---|---|---|
| Semana del (`corte`) | Yes | `reyma_semana.corte` |
| Capacidad del furgón (m³). The PDF prints it as Capacidad por furgón. The PDF reads the number in that box. | Yes | `reyma_semana.capacidad_m3` |
| Furgón (`numero`) | Yes | `reyma_furgon.numero` |
| Día (`dia`). Empty prints as sin día. | Yes | `reyma_furgon.dia` |
| Destino. The PDF prints the name (San José, Zacapa, Petén, Entrega directa). | The id is persisted. The printed name is the code catalog. | `reyma_furgon.destino` |
| Cliente | Yes | `reyma_furgon.cliente` |
| solo (`dedicado`) | Yes | `reyma_furgon.dedicado` |
| Código (`codigo`). Lookup key. Printed in Clave only when Clave is empty. | Yes | `reyma_furgon_linea.codigo` |
| Clave | Yes. Looked up live; not copied onto the furgón line. | `reyma_products.clave` |
| Descripción. `descripcion`, and `nombre_odoo` when that is empty. | Yes. Looked up live; not copied onto the furgón line. | `reyma_products.descripcion`, `reyma_products.nombre_odoo` |
| Cajas (`cajas`). This is the quantity after a line edit, a corte, or a move. | Yes | `reyma_furgon_linea.cajas` |
| Cubicaje (`cubicaje`). Read to compute m³. Not its own PDF column. | The week store reads and writes `reyma_furgon_linea.cubicaje`. The migration that creates that table does not declare the column. | `reyma_furgon_linea` |
| m³. `cajas × cubicaje`, shown to 2 decimals. | No | — |
| parcial. Same `codigo` also sits on another furgón of this week. | No | — |
| Total. Sum of Cajas and sum of m³ for that furgón. | No | — |

## Monthly purchase-order PDF

Imprimir / PDF prints the lines last saved for the selected month. On a later load, the tab and the PDF read the newest `reyma_pedido_mensual` row for that month and use `lineas[].cajas`. They recompute from Pedido óptimo only when that month has no saved row, and that first population is written immediately. A later edit of the yellow cell, or the X on a row, is written the same way. Guardar pedido still writes the same payload; the write does not wait for that click.

| Name on the PDF or screen | Persisted | Table |
|---|---|---|
| Mes. The month box. The PDF prints Pedido de {MES AÑO}. The box opens on next month from the clock. | No | — |
| Generado desde el modelo en vivo el {fecha}. Today's date from the clock, `es-GT`. | No | — |
| Código (`codigo`). Printed under Clave proveedor only when Clave is empty. | Yes | `reyma_products.codigo` |
| Clave. PDF column Clave proveedor. | Yes | `reyma_products.clave` |
| Descripción. `descripcion`, and `nombre_odoo` when that is empty. | Yes | `reyma_products.descripcion`, `reyma_products.nombre_odoo` |
| Categoría. Printed as the group header. | Yes | `reyma_products.categoria` |
| Cajas. The quantity last shown for that line. | Written as soon as the line appears or the quantity changes, as `reyma_pedido_mensual.payload` `lineas[].cajas`. A later load of the same month reads that number. Pedido óptimo is used only when the month has no row. | `reyma_pedido_mensual` |
| Precio USD. PDF column Precio unit USD. Copied when the order is generated. | Yes. The price edit is also appended to `reyma_precio_overrides`. A later load uses the price copied into `lineas[].precio`. | `reyma_pedido_mensual.payload` and `reyma_products.precio_factura` |
| Total USD. `Cajas × Precio USD`. | No | — |
| #. Running line number inside the printed table. | No | — |
| SUBTOTAL. Cajas and USD of one Categoría. | No | — |
| Cubicaje (`cub`). Read for the total volume. | Yes | `reyma_products.cubicaje` |
| m³ in TOTAL GENERAL. Sum of `Cajas × Cubicaje`. | No | — |
| Capacidad de furgón. Divides that volume. | Yes | `modelo_proveedor.capacidad_m3` |
| furgones estimados. `ceil(m³ ÷ capacidad)` when capacity is set. | No | — |
| TOTAL GENERAL. Sum of Cajas and sum of USD. | No | — |

When the month has no saved order, Cajas starts from Pedido óptimo. These are the values that calculation reads.

| Name | Persisted | Table |
|---|---|---|
| Pedido óptimo (`u`). `max(0, round(Proyección + Stock Seg. − Inv. Disp. − Tránsito − Tránsito no confirmado))`. | No | — |
| Proyección. A saved correction replaces the average. | The correction is persisted. The average is calculated from the last 2 complete months and is not stored. | Correction: `reyma_proyeccion_overrides.cajas`. Average: `reyma_ventas_mensuales.cajas` |
| Stock Seg. `round(Proyección ÷ 4.2857)`. The divisor is `weeksPerMonth` in code. | No | — |
| Inv. Disp. San José + Zona 11 + Petén + Zacapa + Patios − PxS (≤8 días). | No. The sum is calculated. | — |
| San José, Zona 11, Petén, Zacapa, Patios | Yes | `reyma_stock.cantidad` for bodega `SJ`, `Z11`, `PET`, `ZAC`, `PAT` |
| PxS (≤8 días). Sum of `cantidad` where `edad_dias` is 8 or less. The 8 is `MAX_EDAD_PENDIENTES_DIAS` in code. | The lines are persisted. The sum is not. | `reyma_pendientes` |
| Tránsito. Unreceived invoices of this month and the previous month, Guatemala time, excluding entrega directa. | The lines are persisted. The sum is not. | `reyma_facturas_pdf` (`cantidad`, `fecha`, `destino`, `recibida`) |
| Tránsito no confirmado. San José boxes on an enviada week, furgón estado enviado or editado, no factura. | The lines are persisted. The sum is not. | `reyma_furgon_linea.cajas`, with `reyma_furgon` and `reyma_semana` |
