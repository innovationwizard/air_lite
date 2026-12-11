# Alexis — what each screen counts

Two columns can both be named **Tránsito** and not count the same boxes. This is the live app, as of 9 December 2026. Labels are the ones on the screen.

A column is **all bodegas** when one number adds San José, Petén, and Zacapa (and Zona 11 or patios, where that column says so). A column is **one bodega** when the number is only the place named on that screen.

The screenshot of PH8XN is the **Modelo** tab. Its Tránsito cell, 272, is the all-bodegas total: Zacapa 25 + Petén 10 + San José 237. The San José MRP does not use that 272.

## Pages

| Page | Where | What it is |
|---|---|---|
| Modelo Reyma | `/compras-internacionales/reyma-vivo` | The live book. Seven tabs. The four cards at the top stay visible on every tab. |
| Semana Reyma | `/compras-internacionales/reyma-vivo/semana` | One week of trucks. Each truck has one destination. |
| Facturas | `/compras-internacionales/facturas` | One row per uploaded factura. Each row has one destination. |
| Facturas pendientes | `/compras-internacionales/facturas/pendientes` | Identifiers with no SKU yet. No bodega math. |
| Modelo Reyma (libro) | `/compras-internacionales/reyma` | The frozen July 2026 workbook. Not the live numbers. |

Modelo Carvajal uses the same tabs and the same rules. Darnel and Asia do not.

## The four cards on Modelo Reyma

These sit above the tabs. They do not all use the same scope.

| Card | Scope |
|---|---|
| Productos en alcance | How many products are on the page. |
| Pedido óptimo total (cajas) | **All bodegas.** Sum of Pedido Óptimo on the Modelo tab. |
| Volumen pedido (m³ / furgones) | **All bodegas.** The same order, turned into cubic meters. |
| Críticos (< 2 semanas) | **San José only.** Products whose San José MRP level is under 2 weeks. |

## Modelo

All-bodegas order. The stock of each place is its own column, shown side by side. The calculated columns add those places together.

| Column | Scope |
|---|---|
| San José, Zona 11, Petén, Zacapa, Patios | One place each. Patios are the San José yard (`1CET/Entrada`). |
| PxS (≤8d) | **All bodegas.** Sales lines 8 days old or newer. Older lines are left out. |
| Inv. Disp. | **All bodegas.** San José + Zona 11 + Petén + Zacapa + Patios − PxS. |
| Tránsito | **All bodegas.** Facturas still on the road this month and the previous month, San José + Petén + Zacapa. The ⓘ lists every destination. Entrega directa stays out. A received guía stays out. |
| Tránsito no conf. | **San José only.** Trucks already sent, still without a factura. |
| Ent. Directa | Its own column. Not inside Tránsito. |
| Proyección | **All bodegas.** Delivered sales of the company, not of one warehouse. |
| Stock Seg. | One week of that proyección. |
| Pedido Óptimo | **All bodegas.** Uses Inv. Disp. and Tránsito above, and also subtracts the San José-only Tránsito no conf. |
| Vol. m³ | That Pedido Óptimo times cubicaje. |

This Tránsito is column O of the modelo sheet. For PH8XN it is 272, not 237.

## Pedido mensual

**All bodegas.** A month that already has a saved order shows those cajas. A month with no saved order copies Pedido Óptimo from Modelo and writes it. After that, the cajas can be edited or a product can be removed, and that change is written immediately. The table is Código, Clave, Descripción, Categoría, Cajas, Precio USD, Total USD, m³.

## MRP + Plan de despacho

A bodega switch sits above the table: **San José (semanal)**, **Zacapa**, **Petén**, **Zona 11**. The word Tránsito on this tab is only the bodega selected.

### San José (semanal)

| Column | Scope |
|---|---|
| Inv Disp Bodega | **San José.** San José + Patios − PxS. Zona 11, Petén, and Zacapa stay out. |
| Tránsito | **San José only.** Facturas whose destination is San José. The ⓘ does not list Petén or Zacapa. For PH8XN this is 237, the G-358 line. |
| Tránsito no conf. | **San José only.** |
| Inv Neto | Those three: San José stock and patios, San José transit, San José trucks without a factura. |
| Prom Mensual, Venta Sem. | **All bodegas.** The proyección from Modelo, not San José sales alone. |
| Ped. Opt. Sem., Nivel, Prioridad, Cajas a Desp., Vol. m³, Furgón | Built from that San José net and that all-bodegas weekly sale. |

### Zacapa, and Petén

One bodega. Inventory, PxS, sales projection, and transit are all that warehouse.

| Column | Scope |
|---|---|
| Inv. bodega | That warehouse. Patios are not added. |
| PxS (≤8d) | Pending lines whose origin is that warehouse. |
| Tránsito | Facturas still on the road **to that warehouse**, plus trucks sent there that still have no factura. |
| Prom. mensual, Venta sem. | Delivered sales **of that warehouse**. |
| Neto, Pedido, Nivel, m³ | Built from those columns. |

### Zona 11

Inventory, PxS, and sales are Zona 11, same shape as Zacapa and Petén. Patios are not added.

Tránsito on Zona 11 is the exception. There is no factura destination called Zona 11. The column still reads the Odoo purchase-order remainder for that warehouse. It is not the factura list used everywhere else.

## NC Duroport y precios

**All bodegas.** Duroport boxes invoiced in the chosen month, every destination. The table is Código, Descripción, Cajas facturadas, NC USD, Facturas.

## Cumplimiento

**All bodegas.** One global purchase order. Facturado counts Odoo bills, PDF facturas Odoo does not have yet, and entrega directa.

| Table | Scope |
|---|---|
| Por categoría | Pedido, Facturado, m³, Fill. Sums across products. |
| Por producto | Pedido, Facturado, Recibidas, Saldo, m³, Fill. The order, not one warehouse. |
| ETA | One row per guía. The Destino column says where that guía is going. The list itself is every guía. |

## Ventas

**All bodegas.** Delivered boxes by month, the series Modelo uses for proyección. Not San José, Petén, or Zacapa separately. Those splits appear only as Prom. mensual on the Zacapa, Petén, and Zona 11 MRP.

## Datos y sincronización

A list, not a total. **Tránsito de Odoo** is invoiced-and-not-received on the purchase order. Each line has a destination. The heading on the page says the Modelo Tránsito column does not use this list. Zona 11’s MRP column is the one place that still does.

## Semana Reyma

Each truck has one destination: San José, Zacapa, Petén, or entrega directa.

The boxes proposed for the week come from the **San José** weekly MRP. A truck can then be marked for another destination. Entrega directa does not enter patio and does not enter Tránsito.

## Facturas

One row per factura. Columns: Pedido, Factura, Destino, Cajas, ETA Alexis, Fecha de factura. Destino is one place. VER opens that factura: the lines the app kept, and the PDF. This page does not add a Tránsito total.

## Same name, different number

| What Alexis reads | PH8XN on 8 Dec | Which screen |
|---|---:|---|
| Tránsito | 272 | Modelo. San José 237 + Zacapa 25 + Petén 10. |
| Tránsito | 237 | MRP, bodega San José. G-358 only. |
| Tránsito | 25 | MRP, bodega Zacapa. G-354. |
| Tránsito | 10 | MRP, bodega Petén. G-355. |
