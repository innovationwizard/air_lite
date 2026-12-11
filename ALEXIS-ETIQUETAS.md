# Inventory of the labels Alexis sees

Steps 1 and 2 only. Each row is the label as it is on the screen today, the value the code puts under it, and the four facts: what is counted, which calculation produces it, which bodegas it covers, and whether the number is a formula result, a figure he typed, or an order already sent.

No replacement wording is in this file.

Included: the sidebar entries that open his Reyma screens, Modelo Reyma (`/compras-internacionales/reyma-vivo`) and its seven tabs, Semana Reyma, Facturas, and Facturas pendientes.

Not included: Modelo Carvajal (the same screens with another supplier name), Darnel, Asia, the frozen July book at `/compras-internacionales/reyma`, and text that appears only when the pointer rests on a control.

Kind is one of: formula result, figure he typed, order already sent, not a number.

## Sidebar

| Label | What the code shows | Counted | Calculation | Bodegas | Kind |
|---|---|---|---|---|---|
| Modelo Reyma (libro) | Opens the frozen July 2026 replica. | Nothing. | None. | None. | not a number |
| Modelo Reyma | Opens the live model. | Nothing. | None. | None. | not a number |
| Semana Reyma | Opens the week of trucks. | Nothing. | None. | None. | not a number |
| Facturas | Opens factura upload. The sidebar subtitle is “Facturas de REYMA y ETA del furgón”. | Nothing. | None. | None. | not a number |
| Facturas pendientes | Opens identifiers that have no SKU. | Nothing. | None. | None. | not a number |

## Modelo Reyma — page header

The title is `Modelo` plus the supplier name from the database. For him it reads **Modelo Reyma**.

| Label | What the code shows | Counted | Calculation | Bodegas | Kind |
|---|---|---|---|---|---|
| Modelo Reyma | The page title. | Nothing. | None. | None. | not a number |
| Guardar proyecciones (n) | Shown only after he has typed in Proyección and not saved. n is how many codes he changed. Saves each typed number. | Nothing until saved. After save, each typed number replaces the two-month average for that code. | None on the button. The saved number is later an input to Proyección, Prom Mensual, Pedido Óptimo, and the San José weekly order. | The typed number is the company-wide monthly projection, not one bodega. | not a number. The value it stores is a figure he typed. |
| Descartar (n) | Throws away the unsaved Proyección typing. n is how many codes. | Nothing. | None. | None. | not a number |
| Última sincronización | Date and time of the last successful Odoo stock sync. | Nothing. | None. It is a timestamp. | The sync that feeds every bodega column. | not a number |

## Modelo Reyma — the four cards

These four stay on screen on every tab.

| Label | What the code shows | Counted | Calculation | Bodegas | Kind |
|---|---|---|---|---|---|
| Productos en alcance | `payload.rows.length`. On 8 Dec the screen showed 56. | How many product rows the live model loaded. | A count of rows returned for this supplier. | Every product in the Reyma model. Not split by bodega. | not a number in the sense of boxes. It is a count of rows. |
| Pedido óptimo total (cajas) | Sum of Pedido Óptimo down the Modelo tab. On 8 Dec the screen showed 35,349. | Boxes. | For each code: max(0, round(Proyección + one week of that Proyección − Inv. Disp. − Tránsito − Tránsito no conf.)). Then those results are added. | Inv. Disp. and Tránsito inside that formula cover every bodega. Tránsito no conf. inside that formula is San José only. | formula result. If he saved a Proyección number, that typed figure is an input. This card is not an order sent to the supplier. |
| Volumen pedido (m³ / furgones) | Cubic meters of that same sum, then that volume divided by truck capacity, rounded up. On 8 Dec the screen showed 3,699.00 / 37. | Cubic meters, and a count of trucks. | Sum of (Pedido Óptimo × cubicaje per code). Trucks = that sum ÷ truck capacity, rounded up. | Same formula as the card above. | formula result. Same input note as the card above. |
| Críticos (< 2 semanas) | How many products have San José MRP level under 2. On 8 Dec the screen showed 33. | Products. | San José MRP level = (San José + Patios − PxS + Tránsito a San José + trucks to San José with no factura) ÷ weekly sale. Weekly sale is the Modelo Proyección ÷ 4.2857. Count the products whose level is below 2. | The stock and the transit in the level are San José (Patios included). The weekly sale is the company-wide Proyección, not San José sales. | formula result. |

## Modelo Reyma — tab names

| Label | What the code shows | Counted | Calculation | Bodegas | Kind |
|---|---|---|---|---|---|
| Modelo | Opens the first table. | Nothing. | None. | None. | not a number |
| Pedido mensual | Opens the monthly order table. | Nothing. | None. | None. | not a number |
| MRP + Plan de despacho | Opens the weekly tables. | Nothing. | None. | None. | not a number |
| NC Duroport y precios | Opens the credit-note table. | Nothing. | None. | None. | not a number |
| Cumplimiento | Opens the fill tables for the global purchase order. | Nothing. | None. | None. | not a number |
| Ventas | Opens the sales history. | Nothing. | None. | None. | not a number |
| Datos y sincronización | Opens the Odoo transit list. | Nothing. | None. | None. | not a number |

## Modelo tab

Controls above the table: “Buscar código / clave / descripción…”, “Todas las categorías”, “Agrupar por categoría”, “Menor nivel de inventario primero”, and “{visible}/{total} productos”. The last of those is a count of rows after the search and the category filter. It is not a box quantity and not a bodega total.

| Label | What the code shows | Counted | Calculation | Bodegas | Kind |
|---|---|---|---|---|---|
| Código | The product code, e.g. 77201023. | Nothing. It identifies the row. | None. | None. | not a number |
| Clave | The supplier key, e.g. PH8XN. | Nothing. It identifies the row. | None. | None. | not a number |
| Descripción | The product name. | Nothing. | None. | None. | not a number |
| Categoría | The product’s category. A grey “xlsx” mark means the category is still the spreadsheet’s, because Odoo has no material. | Nothing. | None. | None. | not a number |
| Precio USD | Purchase price per box. He can type it. On blur it is saved. | Dollars per box. | None. The number is stored as the current purchase price. | Not a bodega figure. | figure he typed. Until he types, it is the price already stored. |
| San José | Boxes in Odoo location 1CET/Existencias at the last successful sync. | Boxes on hand. | Latest stock sync, that location. | San José warehouse. Patios are the next column, not this one. | formula result in the sense of a synced stock figure. He does not type it. |
| Zona 11 | Boxes in Odoo location 2Z11/Existencias. | Boxes on hand. | Latest stock sync, that location. | Zona 11. | same as San José. He does not type it. |
| Petén | Boxes in Odoo location 3PET/Existencias. | Boxes on hand. | Latest stock sync, that location. | Petén. | same. He does not type it. |
| Zacapa | Boxes in Odoo location 4ZAC/Existencias. | Boxes on hand. | Latest stock sync, that location. | Zacapa. | same. He does not type it. |
| Patios | Boxes in Odoo location 1CET/Entrada. | Boxes on hand. | Latest stock sync, that location. | The San José yard. | same. He does not type it. |
| PxS (≤8d) | Boxes ordered by customers and not yet delivered, on sales lines 8 days old or newer. The hover text also shows the total with no age cut. | Boxes still to deliver. | Sum of (ordered − delivered) on those lines. | Every bodega that has such a line. The column does not say which. | formula result. |
| Inv. Disp. | For PH8XN on 8 Dec the cell showed −78.60. | Boxes available. | San José + Zona 11 + Petén + Zacapa + Patios − PxS (≤8d). | All five stock columns. | formula result. |
| Tránsito | For PH8XN on 8 Dec the cell showed 272. The ⓘ listed G-354 Zacapa 25, G-355 Petén 10, G-358 San José 237. | Boxes on facturas. | Sum of factura lines still in transit: this month and the previous month, not marked received, destination not entrega directa. | San José + Petén + Zacapa. | formula result. |
| Tránsito no conf. | Boxes on trucks whose week was sent, the truck is sent or edited, it has no factura, and the destination is San José. | Boxes. | Sum of those truck lines. | San José only. | formula result. |
| Ent. Directa | Boxes on facturas whose destination is entrega directa, same months, not the Tránsito sum. | Boxes. | Sum of those factura lines. | Not a warehouse. The customer’s site. | formula result. |
| Proyección | The monthly sales figure the order uses. The cell is a yellow box he can type in. “AJ” means a saved typed number is in use. | Boxes per month. | If he has saved a number, that number. Otherwise the average of delivered sales in the two previous complete months, rounded. The current month is not in the average. | Delivered sales of the company. Not one bodega. | formula result, unless he has typed and saved one. Then it is a figure he typed. |
| Stock Seg. | One week of Proyección. | Boxes. | Proyección ÷ 4.2857, rounded. | Follows Proyección, which is company-wide. | formula result. |
| Pedido Óptimo | The monthly purchase quantity for the row. | Boxes. | max(0, round(Proyección + Stock Seg. − Inv. Disp. − Tránsito − Tránsito no conf.)). | Inv. Disp. and Tránsito are every bodega. Tránsito no conf. is San José only. | formula result. A saved Proyección is an input. This cell is not an order sent to the supplier. |
| Vol. m³ | Volume of that Pedido Óptimo. | Cubic meters. | Pedido Óptimo × cubicaje of the product. | Same as Pedido Óptimo. | formula result. |

## Pedido mensual

The heading on the tab is “Pedido mensual (orden global)”. “Mes” is a month picker. Opening a month that already has a saved order shows those Cajas. Opening a month with no saved order fills the table from Pedido Óptimo where that quantity is above zero, and writes it immediately. “Generar desde el Modelo” fills the table from Pedido Óptimo again and writes that too. “Guardar pedido” stores the same table; the write does not wait for that click. “Imprimir / PDF” prints the Cajas on screen, which are the ones last written for that month. The Cajas cells stay editable, and each change is written immediately.

| Label | What the code shows | Counted | Calculation | Bodegas | Kind |
|---|---|---|---|---|---|
| Cajas | The quantity last written for that code in the selected month. He can replace the number in the cell. | Boxes. | If the month has a saved order: that stored number. If it does not: the Modelo formula for Pedido Óptimo, written immediately. After he types: the number in the cell, written immediately. | Same mix as Pedido Óptimo when the month has no saved order: stock and transit of every bodega, unconfirmed transit of San José only. A saved month does not recalculate. | the stored monthly order. When the month has no row yet, a formula result that is then stored. It is not, by itself, the order already sent to the supplier. |
| Precio USD | The purchase price from the Modelo tab. | Dollars per box. | None in this table. | Not a bodega figure. | figure he typed, if he edited Precio USD on Modelo. Otherwise the stored price. |
| Total USD | Cajas × Precio USD for the row. | Dollars. | Multiplication. | Follows Cajas. | formula result. |
| m³ | Cajas × cubicaje for the row. | Cubic meters. | Multiplication. | Follows Cajas. | formula result. |

## MRP + Plan de despacho

“Bodega:” and the four switches San José (semanal), Zacapa, Petén, Zona 11 choose which table is on screen. On Zacapa, Petén, and Zona 11, “Nivelar a” and “semanas” are a number he types, from 1 to 8. That number is the weeks of cover the regional order aims at. It is a figure he typed. It is not boxes.

### San José (semanal)

“Abrir la semana” goes to Semana Reyma. “Plan semanal de despacho” shows the truck capacity. “Guardar plan” stores the dispatch plan. The line under the link reports how many trucks the San José order fills, which truck is partial, how many trucks are in the list, and whether that list is the saved week or a preview.

| Label | What the code shows | Counted | Calculation | Bodegas | Kind |
|---|---|---|---|---|---|
| # | Rank by San José level, smallest first. | A rank. | Sort. | The level is the San José MRP level. | formula result. |
| Furgón | Which truck of the San José plan holds this code, and how many of its boxes. | Boxes, named by truck. | The packer walks this table from smallest level to largest and fills trucks up to capacity. | The boxes being packed are the San José weekly order. | formula result, unless a week has been saved and this line is showing that saved plan. |
| Código, Clave, Descripción | Identifiers, as on Modelo. | Nothing. | None. | None. | not a number |
| Inv Disp Bodega | San José on-hand plus Patios, minus PxS. | Boxes. | San José + Patios − PxS (≤8d). | San José and Patios. Zona 11, Petén, and Zacapa are not in it. PxS here is the same all-bodegas PxS used on Modelo. | formula result. |
| Tránsito | Facturas still in transit whose destination is San José. The ⓘ lists only those lines. For PH8XN that is 237, G-358. | Boxes. | Same month window and received rule as Modelo Tránsito, then keep destination San José. | San José only. | formula result. |
| Tránsito no conf. | Same figure as the column of that name on Modelo. | Boxes. | Trucks sent, no factura, destination San José. | San José only. | formula result. |
| Inv Neto | The three quantities to the left, added. | Boxes. | Inv Disp Bodega + Tránsito + Tránsito no conf. | San José and Patios, as those columns are defined. | formula result. |
| Prom Mensual | The same number as Proyección on Modelo. The cell is text. He cannot type in it. | Boxes per month. | The saved Proyección if he saved one. Otherwise the two-month average of company delivered sales. | Company-wide sales. Not San José sales. | formula result, or a figure he typed on the Modelo Proyección cell. |
| Venta Sem. | One week of Prom Mensual. | Boxes per week. | Prom Mensual ÷ 4.2857, rounded. | Follows Prom Mensual. | formula result. |
| Ped. Opt. Sem. | The weekly purchase quantity. | Boxes. | max(0, round(weeks target × Venta Sem. − Inv Neto)). The weeks target is 2 unless a saved coverage override exists for the code. | Inv Neto is the San José net above. Venta Sem. is company-wide. | formula result. A saved coverage number, or a saved Proyección, can be an input. Not an order sent. |
| Nivel (sem) | Weeks of cover. | Weeks. | Inv Neto ÷ Venta Sem. If Venta Sem. is 0, the cell shows a dash and the level is stored as 999. | Same mix as Ped. Opt. Sem. | formula result. |
| Prioridad | The words CRITICO, PRECAUCION, or OK from the level. | Nothing. | Level under 2, under 4, or 4 and above. | The San José level. | not a number. It is a label derived from a formula result. |
| Cajas a Desp. | Boxes of this code placed on the San José plan. | Boxes. | The weekly order, or a whole-truck cut when the code is on the solo list. | San José weekly order. | formula result. |
| Vol. m³ | Volume of Cajas a Desp. | Cubic meters. | Cajas a Desp. × cubicaje. | Follows Cajas a Desp. | formula result. |
| % PO | Share of the global purchase order. The column help describes the order line. | A share. | From the global purchase order of the month, not from this weekly table. | The global order. Not one bodega. | formula result, from the purchase order. |

### Zacapa, Petén, and Zona 11

The column headers are the same on all three. Inventory, pending, sales, and transit follow the bodega selected, with the one exception stated on Tránsito for Zona 11.

| Label | What the code shows | Counted | Calculation | Bodegas | Kind |
|---|---|---|---|---|---|
| Inv. bodega | Boxes on hand in the selected warehouse. | Boxes. | Latest stock sync for that warehouse. Patios are not added. | The selected one: Zacapa, Petén, or Zona 11. | synced stock. He does not type it. |
| PxS (≤8d) | Customer lines 8 days old or newer whose origin warehouse is the selected one. | Boxes. | Sum of (ordered − delivered) on those lines. | The selected warehouse. | formula result. |
| Tránsito | On Zacapa: facturas in transit to Zacapa, plus trucks sent to Zacapa with no factura. On Petén: the same, for Petén. On Zona 11: the Odoo purchase-order remainder for Zona 11. There is no factura destination called Zona 11. | Boxes. | Zacapa and Petén use the factura rule (this month and the previous one, not received). Zona 11 uses invoiced minus received on the purchase order. | The selected warehouse, except Zona 11 as stated. | formula result. |
| Neto | Available boxes plus transit. | Boxes. | Inv. bodega − PxS + Tránsito. | The selected warehouse, with Zona 11’s transit exception. | formula result. |
| Prom. mensual | Average monthly delivered sales of the selected warehouse. The cell is text. | Boxes per month. | Average of that warehouse’s delivered sales over the same two complete months used on Modelo. | The selected warehouse’s own sales. | formula result. He cannot type it on this screen. |
| Venta sem. | One week of that Prom. mensual. | Boxes per week. | Prom. mensual ÷ 4.2857, rounded. | Follows Prom. mensual. | formula result. |
| Pedido | The regional purchase quantity. | Boxes. | max(0, round(the “Nivelar a” weeks × Venta sem. − Neto)). | The selected warehouse, with Zona 11’s transit exception. The weeks number is a figure he typed. | formula result. |
| Nivel (sem) | Weeks of cover. | Weeks. | Neto ÷ Venta sem. Dash when Venta sem. is 0. | Same as Pedido. | formula result. |
| m³ | Volume of Pedido. | Cubic meters. | Pedido × cubicaje. | Follows Pedido. | formula result. |
| % PO | Same share column as on the San José table. | A share of the global purchase order. | From that order. | The global order. | formula result. |

## NC Duroport y precios

“Mes” is a month he picks. “nota (opcional)” is text he can type. “Guardar” stores the credit-note rate and its end date. The rate box is dollars per box, a figure he typed.

| Label | What the code shows | Counted | Calculation | Bodegas | Kind |
|---|---|---|---|---|---|
| Cajas facturadas | Duroport boxes invoiced in the chosen month. | Boxes. | Sum of those factura lines. | Every destination. | formula result. |
| NC USD | Those boxes times the rate. | Dollars. | Cajas facturadas × the rate he saved. | Follows the boxes. | formula result. The rate is a figure he typed. |
| Facturas | How many facturas those boxes came from. | Facturas. | A count. | Every destination. | formula result. |

## Cumplimiento

The heading names the global purchase order and the month. The seven cards:

| Label | What the code shows | Counted | Calculation | Bodegas | Kind |
|---|---|---|---|---|---|
| Pedido (cajas) | Boxes on the lines of that purchase order. | Boxes. | Sum of the order lines. | The global order. Not split by bodega. | order already sent, as recorded on the purchase order. |
| Facturado (cajas) | Boxes invoiced against that month. | Boxes. | Odoo bills, plus PDF facturas Odoo does not have yet, plus entrega directa. A PDF that also exists in Odoo is counted once. Credit notes subtract. | Every destination. | formula result, from invoices. |
| Recibidas (cajas) | Boxes received on the purchase-order lines. | Boxes. | Sum of quantity received on those lines. | The global order. | formula result, from the purchase order. |
| Saldo (cajas) | Pedido (cajas) minus Facturado (cajas). | Boxes. | Subtraction. | Follows those two cards. | formula result. |
| Pedido (m³) | Volume of the purchase-order boxes. | Cubic meters. | Order boxes × cubicaje. | The global order. | formula result. |
| Facturado (m³) | Volume of the invoiced boxes. | Cubic meters. | Invoiced boxes × cubicaje. | Every destination. | formula result. |
| Fill rate global | Facturado (cajas) ÷ Pedido (cajas). | A ratio. | Division. | The global order against invoices of every destination. | formula result. |

Category table: Pedido, Facturado, Pedido m³, Facturado m³, and Fill are the same measures, summed for the products in that category.

Product table:

| Label | What the code shows | Counted | Calculation | Bodegas | Kind |
|---|---|---|---|---|---|
| Pedido | Boxes of this code on the purchase order. | Boxes. | The order line. | The global order. | order already sent, as recorded on the purchase order. |
| Facturado | Boxes of this code invoiced in the month. | Boxes. | The invoice rule above. | Every destination. | formula result. |
| Recibidas | Boxes of this code received on the order. | Boxes. | Quantity received. | The global order. | formula result. |
| Saldo | Pedido minus Facturado for the code. | Boxes. | Subtraction. | Follows those two. | formula result. |
| Pedido m³, Facturado m³, Fill | The same three measures for the code. | Cubic meters, or a ratio. | Multiplication or division. | Follow the box columns. | formula result. |

The ETA table on this tab is one row per guía. Factura, Guía, Destino, Fecha factura, ETA, and Cajas are fields of that guía. Destino is one place. Cajas are the boxes on that guía. They are factura quantities, not a formula across bodegas.

## Ventas

The table is delivered boxes by month for 2024, 2025, and the months of 2026 loaded so far. Each month column is delivered boxes. The source is Odoo from October 2024 and the older SAE history before that. The series is the company total used by Proyección. It is not split by bodega.

| Label | What the code shows | Counted | Calculation | Bodegas | Kind |
|---|---|---|---|---|---|
| Factor | The growth factor from the workbook formula. | A factor. | The workbook’s growth formula on this sales row. | The company series. | formula result. |
| Pron. mes act. | A forecast for the current month. | Boxes. | The workbook formula: last year’s month × the factor. | The company series. | formula result. |
| Pron. mes sig. | A forecast for the next month. | Boxes. | The same formula, for the next month. | The company series. | formula result. |

## Datos y sincronización

The heading is “Tránsito de Odoo — facturado no recibido”. The page states that the Modelo Tránsito column does not use this list.

| Label | What the code shows | Counted | Calculation | Bodegas | Kind |
|---|---|---|---|---|---|
| PO | The purchase-order name. | Nothing. It identifies the line. | None. | None. | not a number |
| Código | The product code. | Nothing. | None. | None. | not a number |
| Cajas | Invoiced minus received on that purchase-order line. | Boxes. | invoiced − received, when that difference is above zero. | The Destino column of the same row. Destino codes here are the purchase-order warehouse, not the factura destination. | formula result. |
| Destino | The warehouse code on that purchase-order line. | Nothing. It names a place. | None. | That one line. | not a number |
| ETA Alexis | A date he can type and save. | A date. | None. | Not a quantity. | figure he typed, when he has typed one. Otherwise empty. |
| ETA App | Fecha of the factura plus the business days configured for that destination. | A date. | Date arithmetic. | The destination of that line. | formula result. |
| Nota | Text he can type. | Nothing. | None. | None. | not a number |
| Tipo | Whether the line is an ordinary remainder or entrega directa. | Nothing. | The purchase-order destination. | That line. | not a number |

## Semana Reyma

| Label | What the code shows | Counted | Calculation | Bodegas | Kind |
|---|---|---|---|---|---|
| Semana Reyma | The page title. | Nothing. | None. | None. | not a number |
| Cargar facturas | Opens Facturas. | Nothing. | None. | None. | not a number |
| Capacidad del furgón (m³) | Truck capacity. He can type it. It is saved on the week. | Cubic meters. | None. | Used for every truck in the week. | figure he typed. |
| Máximo de furgones por día | A cap on trucks per day. He can type it. | Trucks. | None. | The week. | figure he typed. |
| Días | Lunes through Viernes. He checks the dispatch days. | Nothing. | None. | The week. | not a number. The checks are his choices. |
| Orden del mes | The global purchase-order name, then Pedido, facturado, saldo, fill, and the day of the month. | Boxes, a ratio, and a day count. | Pedido and facturado are the Cumplimiento totals. Saldo subtracts them. Fill divides them. | The global order and invoices of every destination. | formula result for the totals. Pedido here is the purchase order. |
| Cajas en los furgones | Boxes currently sitting on the week’s trucks. | Boxes. | Sum of the truck lines. | Whichever destination each truck has. | formula result from the lines on the trucks. Those lines began as the San José weekly order. |
| Cajas en las facturas colgadas | Boxes on facturas linked to those trucks. | Boxes. | Sum of the linked factura lines. | The destination of each linked factura. | formula result. |
| furgones | Total cubic meters of the trucks ÷ capacity. | Trucks. | Division. | The week’s trucks. | formula result. |
| Viajan solos | The list of codes that fill whole trucks and are not mixed. | Nothing in the heading. | None. | The San José packer uses this list. | not a number |
| Agregar código / Agregar / Guardar lista | He adds a code to that list and saves it. | Nothing. | None. | The San José packer. | not a number. The list is a choice he saves. |
| Armar semana | Builds the week from the San José weekly order, the capacity, the days, and the solo list. | Nothing on the button. | The packer. | The boxes come from the San José weekly order. Each truck then has one destination. | not a number |
| Semana.pdf | Downloads a PDF of the week. | Nothing. | None. | The week’s trucks. | not a number |
| Marcar enviada | Sets the week’s status to sent. | Nothing. | None. | The week. | not a number |
| Cerrar semana | Closes the week. | Nothing. | None. | The week. | not a number |
| Furgón {n} | One truck. The line next to it shows the day, the status (propuesto, enviado, editado, facturado, recibido), and “solo” when the truck is unmixed. | The status is a word. The m³ next to it is the truck’s volume. | Sum of (boxes × cubicaje) on its lines. | The destination chosen on that truck. | the volume is a formula result. The status is not a number. |
| PDF de este furgón | Downloads that truck. | Nothing. | None. | That truck. | not a number |
| Rearmar desde aquí | Rebuilds the trucks from this one onward. | Nothing. | The packer. | The San José weekly order. | not a number |
| El patio ya cubre estas cajas — marcar recibido | Shown when patio stock rose, since the factura date, by at least this truck’s boxes. Sets the truck received and marks its factura received. | Nothing on the button. The comparison is boxes. | Patio now minus patio on the factura date, per code, against the truck’s boxes. | Patio, which is the San José yard. The button is not offered for entrega directa. | not a number |
| San José / Zacapa / Petén / Entrega directa | The destination choices. “Villa Nueva” sits under San José. “a cliente” sits under Entrega directa. | Nothing. | None. | The one he selects for that truck. | not a number |
| Cliente | A name he types when the destination is entrega directa. | Nothing. | None. | The customer, not a warehouse. | not a number |
| Factura enlazada | Shown when a factura is attached to the truck. | Nothing. | None. | That truck. | not a number |
| Facturas sin furgón | Facturas not attached to a truck of this week. | The line shows guía, destination, and boxes. | The factura’s own boxes. | The destination printed on that line. | the boxes are a factura quantity. |
| Metas de volumen | A target he types: name, code, meta cajas, and a discount. “Guardar meta” stores it. | Boxes, in “Meta cajas”. | None. | He chooses the code. The screen does not assign a bodega. | figure he typed. |
| Cobertura por código | Weeks of cover he types for one code. “Guardar” stores it. The San José weekly order uses it instead of 2. | Weeks. | None. | It changes the San José weekly order for that code. | figure he typed. |

## Facturas

| Label | What the code shows | Counted | Calculation | Bodegas | Kind |
|---|---|---|---|---|---|
| Cargar facturas de REYMA | The page title. | Nothing. | None. | None. | not a number |
| Elegir facturas | Opens the file picker. PDF only. | Nothing. | None. | None. | not a number |
| ¿A dónde va? | San José (Villa Nueva), Zacapa, Petén, Entrega directa (a cliente). He must choose. The choice is stored as the factura’s destination. | Nothing. | None. | The one he selects. | not a number. The choice decides which bodega’s Tránsito the boxes enter. |
| ¿Cuál furgón? | Trucks of the open week. “Sin furgón — queda en la cola de la semana” leaves it unattached. | Nothing. | None. | The truck’s destination is shown in the option. | not a number |
| Cargadas en esta sesión (n) | Facturas uploaded in this visit. The line shows guía, factura number, line count, boxes, destination, and ETA. | Boxes and lines of those facturas. | Sum of the lines just loaded. | The destination he chose on each one. | the boxes are a factura quantity. |
| Facturas cargadas | One row per factura already stored. | Nothing in the heading. | None. | None. | not a number |
| Pedido | The order reference printed on the factura. | Nothing. It identifies the document. | None. | None. | not a number |
| Factura | The factura number. | Nothing. It identifies the document. | None. | None. | not a number |
| Destino | The destination stored for that factura. | Nothing. It names a place. | None. | That factura. | not a number |
| Cajas | Boxes on that factura. | Boxes. | Sum of its lines. | The destination of that factura. | a factura quantity. |
| ETA Alexis | The arrival date stored for that factura. | A date. | None. | That factura. | figure he typed, when the date was entered. |
| Fecha de factura | The date printed on the factura. | A date. | Read from the PDF. | That factura. | not a quantity. It is the document date. |
| VER | Opens the factura. “Datos” lists Código, Clave, Cajas, and Precio of the lines kept. “Factura” shows the PDF. | Cajas and Precio are the line values. | None beyond the sum of lines. | The factura’s destination. | Cajas are a factura quantity. Precio is the price on the line. |

## Facturas pendientes

| Label | What the code shows | Counted | Calculation | Bodegas | Kind |
|---|---|---|---|---|---|
| Facturas pendientes | The page title. | Nothing. | None. | None. | not a number |
| Identificador | The supplier’s text that has no SKU yet. | Nothing. It identifies the row. | None. | None. | not a number |
| líneas / facturas | How many lines and facturas are waiting on that identifier, which guías, and the date it was first seen. | Lines and facturas. | A count. | The guías named on the line. The count is not split by bodega. | formula result. |

Confirming a SKU on this page is a figure he types: the code he assigns. After he confirms, the waiting lines are loaded under that code.
