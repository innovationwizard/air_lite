'use client';

import { Document, Page, Text, View, StyleSheet, pdf } from '@react-pdf/renderer';

export interface PdfLinea {
  clave: string;
  desc: string;
  cajas: number;
  m3: number;
  parcial: boolean;
}

export interface PdfFurgon {
  numero: number;
  dia: string | null;
  destino: string;
  cliente: string | null;
  dedicado: boolean;
  lineas: PdfLinea[];
}

const styles = StyleSheet.create({
  page: { padding: 28, fontSize: 9, fontFamily: 'Helvetica' },
  titulo: { fontSize: 14, fontFamily: 'Helvetica-Bold' },
  meta: { marginTop: 4, marginBottom: 12, color: '#333' },
  h2: { fontSize: 11, fontFamily: 'Helvetica-Bold', marginBottom: 6 },
  row: { flexDirection: 'row', borderBottom: '0.4pt solid #ccc', paddingVertical: 3 },
  head: { flexDirection: 'row', borderBottom: '1pt solid #333', paddingBottom: 3, marginBottom: 2 },
  clave: { width: '18%' },
  desc: { width: '42%' },
  cajas: { width: '14%', textAlign: 'right' },
  m3: { width: '14%', textAlign: 'right' },
  marca: { width: '12%', textAlign: 'right' },
  bold: { fontFamily: 'Helvetica-Bold' },
  total: { flexDirection: 'row', marginTop: 6, paddingTop: 4, borderTop: '1pt solid #333' },
});

function n(v: number, digits = 0): string {
  return v.toLocaleString('es-GT', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

function Pagina({
  corte, capacidad, f,
}: {
  corte: string;
  capacidad: number;
  f: PdfFurgon;
}) {
  const cajas = f.lineas.reduce((s, l) => s + l.cajas, 0);
  const m3 = f.lineas.reduce((s, l) => s + l.m3, 0);
  const encabezado = [
    `Furgón ${f.numero}`,
    f.dia ?? 'sin día',
    f.destino,
    f.cliente ?? '',
    f.dedicado ? 'solo' : '',
  ].filter(Boolean).join(' · ');
  return (
    <Page size="A4" style={styles.page}>
      <Text style={styles.titulo}>PEDIDO SEMANAL DE DESPACHO — LÍNEA REYMA</Text>
      <Text style={styles.meta}>Semana del {corte} · Capacidad por furgón: {n(capacidad, 2)} m³</Text>
      <Text style={styles.h2}>{encabezado}</Text>
      <View style={styles.head}>
        <Text style={[styles.clave, styles.bold]}>Clave</Text>
        <Text style={[styles.desc, styles.bold]}>Descripción</Text>
        <Text style={[styles.cajas, styles.bold]}>Cajas</Text>
        <Text style={[styles.m3, styles.bold]}>m³</Text>
        <Text style={[styles.marca, styles.bold]} />
      </View>
      {f.lineas.map((l, i) => (
        <View key={`${l.clave}-${i}`} style={styles.row}>
          <Text style={styles.clave}>{l.clave}</Text>
          <Text style={styles.desc}>{l.desc}</Text>
          <Text style={styles.cajas}>{n(l.cajas)}</Text>
          <Text style={styles.m3}>{n(l.m3, 2)}</Text>
          <Text style={styles.marca}>{l.parcial ? 'parcial' : ''}</Text>
        </View>
      ))}
      <View style={styles.total}>
        <Text style={[styles.clave, styles.bold]}>Total</Text>
        <Text style={styles.desc} />
        <Text style={[styles.cajas, styles.bold]}>{n(cajas)}</Text>
        <Text style={[styles.m3, styles.bold]}>{n(m3, 2)}</Text>
        <Text style={styles.marca} />
      </View>
    </Page>
  );
}

function Doc({
  corte, capacidad, furgones,
}: {
  corte: string;
  capacidad: number;
  furgones: PdfFurgon[];
}) {
  return (
    <Document title={`Semana Reyma ${corte}`}>
      {furgones.map((f) => <Pagina key={f.numero} corte={corte} capacidad={capacidad} f={f} />)}
    </Document>
  );
}

export async function descargarFurgonesPdf(
  corte: string,
  capacidad: number,
  furgones: PdfFurgon[],
  soloNumero?: number,
): Promise<void> {
  const lista = soloNumero == null ? furgones : furgones.filter((f) => f.numero === soloNumero);
  const blob = await pdf(<Doc corte={corte} capacidad={capacidad} furgones={lista} />).toBlob();
  const nombre = soloNumero == null
    ? `Semana-Reyma-${corte}.pdf`
    : `Furgon-${soloNumero}-${corte}.pdf`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  a.click();
  URL.revokeObjectURL(url);
}
