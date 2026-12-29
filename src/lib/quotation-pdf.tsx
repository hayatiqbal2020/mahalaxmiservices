import "server-only";
import path from "node:path";
import { Document, Font, Image, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import {
  amountInWords, plain, quotationLabel, quotationTable, rupees, showDate, totalRows, type Images, type PublicQuotation, type QuotationItem, type TableRow,
} from "./quotation";
import { formatRupees } from "./money";

const file = (...parts: string[]) => path.join(/* turbopackIgnore: true */ process.cwd(), ...parts);
Font.register({
  family: "Poppins",
  fonts: [
    { src: file("src", "fonts", "Poppins-Regular.ttf"), fontWeight: 400 },
    { src: file("src", "fonts", "Poppins-SemiBold.ttf"), fontWeight: 600 },
  ],
});
// Never hyphenate, but let very long words (such as a web address) wrap.
Font.registerHyphenationCallback((word) => word.match(/[\s\S]{1,18}/gu) ?? [word]);

const RED = "#d7261e"; // the website's accent colour
const LINE = "#dfe1e6";
const s = StyleSheet.create({
  page: { fontFamily: "Poppins", fontSize: 8.5, lineHeight: 1.45, color: "#2b2d33", paddingTop: 34, paddingHorizontal: 34, paddingBottom: 48 },
  row: { flexDirection: "row" },
  bold: { fontWeight: 600 },
  muted: { color: "#6b6f7a" },
  head: { flexDirection: "row", justifyContent: "space-between", paddingBottom: 12, borderBottomWidth: 2, borderBottomColor: RED },
  logo: { height: 44, maxWidth: 190, objectFit: "contain", objectPosition: "left", marginBottom: 6 },
  title: { fontSize: 20, lineHeight: 1.2, fontWeight: 600, color: RED, textAlign: "right", marginBottom: 6 },
  label: { fontSize: 7.5, fontWeight: 600, color: RED, marginBottom: 2 },
  parties: { flexDirection: "row", gap: 20, marginVertical: 12 },
  th: { flexDirection: "row", backgroundColor: RED, color: "#fff", fontWeight: 600, fontSize: 7.5, paddingVertical: 5 },
  tr: { flexDirection: "row", borderBottomWidth: 0.7, borderBottomColor: LINE, paddingVertical: 5 },
  sum: { backgroundColor: "#f6f6f8", fontWeight: 600 },
  totals: { width: 236, marginLeft: "auto", marginTop: 8 },
  total: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2, paddingHorizontal: 6 },
  grand: { flexDirection: "row", justifyContent: "space-between", marginTop: 4, padding: 6, backgroundColor: RED, color: "#fff", fontWeight: 600, fontSize: 10.5, lineHeight: 1.4 },
  words: { marginTop: 10, padding: 7, backgroundColor: "#f6f6f8" },
  foot: { position: "absolute", left: 34, width: 527, top: 806, fontSize: 7, lineHeight: 1.4, color: "#8a8e99" },
});

// The font has no small lowered digits, so CO₂ is printed as CO2.
const t = (v: string) => v.replace(/[₀-₉]/g, (c) => String(c.charCodeAt(0) - 0x2080));
const Line = ({ label, value }: { label?: string; value: string }) =>
  value ? <Text>{label && <Text style={s.muted}>{label}: </Text>}{t(value)}</Text> : null;

export type PdfData = { quotation: PublicQuotation; items: QuotationItem[]; images: Images };

function QuotationDocument({ quotation: q, items, images }: PdfData) {
  const b = q.business;
  const picture = (id: string | null) => {
    const image = id ? images[id] : undefined;
    return image && { data: Buffer.from(image.data, "base64"), format: image.type === "image/png" ? ("png" as const) : ("jpg" as const) };
  };
  const logo = picture(b.logo_id) ?? file("public", "icons", "logo-horizontal.png");
  const signature = picture(b.signature_id);
  const gst = q.tax_type !== "none";
  const table = quotationTable(q, items);
  // The columns: heading, width (none = the space left), and the text of a row
  // and of the Total row. Numbers are on the right.
  const columns = [
    { head: "#", width: 24, left: true, cell: (_: TableRow, n: number) => String(n + 1), sum: "" },
    { head: "Item", left: true, cell: (r: TableRow) => r.name, sum: "Total" },
    { head: "Qty", width: 46, cell: (r: TableRow) => `${plain(r.quantity)} ${r.unit}`, sum: plain(table.quantity) },
    { head: "Rate", width: 66, cell: (r: TableRow) => formatRupees(r.rate), sum: "" },
    table.discount > 0 && { head: "Discount", width: 62, cell: (r: TableRow) => formatRupees(r.discount), sum: formatRupees(table.discount) },
    gst && {
      head: "GST", width: 90, sum: formatRupees(table.tax),
      cell: (r: TableRow) => (r.gst === null ? "Not set" : `${formatRupees(r.tax)} (${plain(r.gst)}%)`),
    },
    { head: "Amount", width: 80, cell: (r: TableRow) => formatRupees(r.amount), sum: formatRupees(table.amount) },
  ].filter((c) => c !== false);
  const cellStyle = (c: (typeof columns)[number]) =>
    [
      c.width ? { width: c.width } : { flex: 1, paddingRight: 6 },
      { textAlign: c.left ? ("left" as const) : ("right" as const) },
      c.head === "#" ? { paddingLeft: 6 } : c.head === "Amount" ? { paddingRight: 6 } : {},
    ];
  const label = quotationLabel(q);
  const bank = [["Account name", b.account_name], ["Bank", b.bank_name], ["Account number", b.account_number], ["IFSC", b.ifsc], ["UPI", b.upi_id]].filter(([, v]) => v);
  return (
    <Document title={`Quotation ${label}`} author={b.name}>
      <Page size="A4" style={s.page}>
        {/* First in the page, and placed from the top: a footer placed from the
            bottom, or with a height, is left out by the PDF library. */}
        <Text style={s.foot} fixed>{label} · {t(b.name)}</Text>
        <Text style={[s.foot, { textAlign: "right" }]} fixed render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />

        <View style={s.head}>
          <View style={{ width: 300 }}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- a PDF picture, not a web page one */}
            <Image src={logo} style={s.logo} />
            <Text style={[s.bold, { fontSize: 11, lineHeight: 1.5 }]}>{t(b.name)}</Text>
            <Line value={b.address} />
            <Line label="Phone" value={b.phone} />
            <Line label="Email" value={b.email} />
            <Line label="GSTIN" value={b.gstin} />
          </View>
          <View style={{ width: 200, textAlign: "right" }}>
            <Text style={s.title}>QUOTATION</Text>
            <Text style={[s.bold, { fontSize: 10, lineHeight: 1.6 }]}>{label}</Text>
            <Line label="Date" value={showDate(q.quote_date)} />
            <Line label="Valid until" value={showDate(q.valid_until)} />
          </View>
        </View>

        <View style={s.parties}>
          <View style={{ flex: 1 }}>
            <Text style={s.label}>QUOTATION FOR</Text>
            <Text style={s.bold}>{t(q.customer_name)}</Text>
            <Line value={q.company} />
            <Line value={q.billing_address} />
            <Line label="State" value={q.customer_state} />
            <Line label="Phone" value={q.phone} />
            <Line label="Email" value={q.email} />
            <Line label="GSTIN" value={q.customer_gstin} />
          </View>
          <View style={{ flex: 1 }}>
            {q.site_address ? <><Text style={s.label}>SITE ADDRESS</Text><Text>{t(q.site_address)}</Text></> : null}
            {q.service ? <><Text style={[s.label, q.site_address ? { marginTop: 6 } : {}]}>SERVICE</Text><Text>{t(q.service)}</Text></> : null}
          </View>
        </View>

        {/* Smaller letters keep amounts above 10 lakh inside their columns. */}
        <View style={table.amount >= 100000000 ? { fontSize: 6.8 } : {}}>
          <View style={s.th} fixed>
            {columns.map((c) => <Text key={c.head} style={cellStyle(c)}>{c.head}</Text>)}
          </View>
          {table.rows.map((r, n) => (
            <View key={n} style={s.tr} wrap={false}>
              {columns.map((c) => (
                <View key={c.head} style={cellStyle(c)}>
                  <Text style={c.head === "Item" ? s.bold : {}}>{t(c.cell(r, n))}</Text>
                  {c.head === "Item" && r.hsn ? <Text style={[s.muted, { fontSize: 7 }]}>HSN/SAC: {r.hsn}</Text> : null}
                  {c.head === "Item" && r.description ? <Text style={s.muted}>{t(r.description)}</Text> : null}
                </View>
              ))}
            </View>
          ))}
          <View style={[s.tr, s.sum]} wrap={false}>
            {columns.map((c) => <Text key={c.head} style={cellStyle(c)}>{c.sum}</Text>)}
          </View>
        </View>

        <View style={s.totals} wrap={false}>
          {totalRows(q, table).map(([name, value]) => (
            <View key={name} style={s.total}><Text style={s.muted}>{name}</Text><Text>{value}</Text></View>
          ))}
          <View style={s.grand}><Text>Grand total</Text><Text>{rupees(q.grand_total)}</Text></View>
        </View>
        <Text style={s.words} wrap={false}><Text style={s.bold}>In words: </Text>{amountInWords(q.grand_total)}</Text>

        {q.terms ? (
          <View style={{ marginTop: 12 }}>
            <Text style={s.label} minPresenceAhead={30}>TERMS AND CONDITIONS</Text>
            <Text>{t(q.terms)}</Text>
          </View>
        ) : null}

        <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 16 }} wrap={false}>
          <View style={{ width: 280 }}>
            {bank.length > 0 && <Text style={s.label}>PAYMENT DETAILS</Text>}
            {bank.map(([name, value]) => <Line key={name} label={name ?? ""} value={value ?? ""} />)}
          </View>
          <View style={{ width: 190, textAlign: "center" }}>
            <Text>For {t(b.name)}</Text>
            <View style={{ height: 46, justifyContent: "center", alignItems: "center", marginVertical: 3 }}>
              {/* eslint-disable-next-line jsx-a11y/alt-text -- a PDF picture, not a web page one */}
              {signature && <Image src={signature} style={{ maxHeight: 46, maxWidth: 160, objectFit: "contain" }} />}
            </View>
            <Text style={{ borderTopWidth: 0.7, borderTopColor: "#9a9da6", paddingTop: 3 }}>Authorised signatory</Text>
          </View>
        </View>
      </Page>
    </Document>
  );
}

export async function pdfResponse(data: PdfData, download: boolean) {
  const pdf = await renderToBuffer(<QuotationDocument {...data} />);
  const name = `${quotationLabel(data.quotation).replace(/\s+/g, "-")}.pdf`; // letters, digits and dashes only
  return new Response(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `${download ? "attachment" : "inline"}; filename="${name}"`,
      "cache-control": "private, no-store",
      "x-robots-tag": "noindex, nofollow",
      "referrer-policy": "no-referrer",
    },
  });
}
