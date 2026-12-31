import "server-only";
import { Document, Page, Text, View } from "@react-pdf/renderer";
import type { Images } from "./gst";
import type { ReceiptView } from "./payment";
import { Line, PageHead, pdfFile, s, Signed, t } from "./quotation-pdf";

// The PDF of a payment receipt, in the style of the quotation and invoice.
export function receiptResponse({ view, images }: { view: ReceiptView; images: Images }, download: boolean) {
  const { business: b, label } = view;
  return pdfFile(
    <Document title={`Payment receipt ${label}`} author={b.name}>
      <Page size="A4" style={s.page}>
        <Text style={s.foot} fixed>{label} · {t(b.name)}</Text>
        {view.stamp ? <Text style={[s.stamp, { top: 430, fontSize: 48 }]} fixed>{view.stamp}</Text> : null}
        <PageHead business={b} images={images} title={view.title} label={label} dates={[["Date", view.date]]} />
        <View style={s.parties}>
          <View style={{ flex: 1 }}>
            <Text style={s.label}>RECEIVED FROM</Text>
            {view.customer.map(([name, value], n) => (n ? <Line key={n} label={name} value={value} /> : <Text key={n} style={s.bold}>{t(value)}</Text>))}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.label}>PAYMENT</Text>
            {view.rows.map(([name, value]) => <Line key={name} label={name} value={value} />)}
          </View>
        </View>
        <View style={[s.grand, { padding: 9, fontSize: 13 }]}><Text>{view.amountLabel}</Text><Text>{view.amount}</Text></View>
        <Text style={s.words}><Text style={s.bold}>In words: </Text>{view.words}</Text>
        {view.note ? <Text style={[s.bold, { marginTop: 8 }]}>{view.note}</Text> : null}
        <View style={{ alignItems: "flex-end", marginTop: 24 }}><Signed business={b} images={images} height={46} /></View>
      </Page>
    </Document>,
    label,
    download,
  );
}
