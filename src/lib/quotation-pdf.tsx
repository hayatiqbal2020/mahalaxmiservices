import "server-only";
import path from "node:path";
import { Document, Font, Image, Page, Path, renderToBuffer, StyleSheet, Svg, Text, View } from "@react-pdf/renderer";
import { amountInWords, documentTable, plain, rupees, totalRows, type Business, type PrintedItem, type DocumentView, type Images, type TableRow } from "./gst";
import { formatRupees } from "./money";
import { quotationView, type PublicQuotation, type QuotationItem } from "./quotation";
import { qrPath } from "./upi";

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
export const s = StyleSheet.create({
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
  stamp: { position: "absolute", left: 34, width: 527, top: 380, fontSize: 74, lineHeight: 1.2, fontWeight: 600, textAlign: "center", color: RED, opacity: 0.16, transform: "rotate(-30deg)" },
  foot: { position: "absolute", left: 34, width: 527, top: 806, fontSize: 7, lineHeight: 1.4, color: "#8a8e99" },
});

// The font has no small lowered digits, so CO₂ is printed as CO2.
export const t = (v: string) => v.replace(/[₀-₉]/g, (c) => String(c.charCodeAt(0) - 0x2080));
export const Line = ({ label, value }: { label?: string; value: string }) =>
  value ? <Text>{label && <Text style={s.muted}>{label}: </Text>}{t(value)}</Text> : null;

export type PdfData = { quotation: PublicQuotation; items: QuotationItem[]; images: Images };

type Printed = { view: DocumentView; items: PrintedItem[]; images: Images };

const picture = (images: Images, id: string | null) => {
  const image = id ? images[id] : undefined;
  return image && { data: Buffer.from(image.data, "base64"), format: image.type === "image/png" ? ("png" as const) : ("jpg" as const) };
};

// The business on the left; the title, number and dates on the right.
export function PageHead({ business: b, images, title, label, dates, copy }: {
  business: Business; images: Images; title: string; label: string; dates: [string, string][]; copy?: string;
}) {
  return (
    <View style={s.head}>
      <View style={{ width: 300 }}>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- a PDF picture, not a web page one */}
        <Image src={picture(images, b.logo_id) ?? file("public", "icons", "logo-horizontal.png")} style={s.logo} />
        <Text style={[s.bold, { fontSize: 11, lineHeight: 1.5 }]}>{t(b.name)}</Text>
        <Line value={b.address} />
        <Line label="Phone" value={b.phone} />
        <Line label="Email" value={b.email} />
        <Line label="GSTIN" value={b.gstin} />
      </View>
      <View style={{ width: 200, textAlign: "right" }}>
        {copy ? <Text style={[s.bold, { fontSize: 7.5, marginBottom: 2 }]}>{copy.toUpperCase()}</Text> : null}
        <Text style={s.title}>{title}</Text>
        <Text style={[s.bold, { fontSize: 10, lineHeight: 1.6 }]}>{label}</Text>
        {dates.map(([name, value]) => <Line key={name} label={name} value={value} />)}
      </View>
    </View>
  );
}

export function Signed({ business: b, images, height }: { business: Business; images: Images; height: number }) {
  const signature = picture(images, b.signature_id);
  return (
    <View style={{ width: 190, textAlign: "center" }}>
      <Text>For {t(b.name)}</Text>
      <View style={{ height, justifyContent: "center", alignItems: "center", marginVertical: 3 }}>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- a PDF picture, not a web page one */}
        {signature && <Image src={signature} style={{ maxHeight: height, maxWidth: 160, objectFit: "contain" }} />}
      </View>
      <Text style={{ borderTopWidth: 0.7, borderTopColor: "#9a9da6", paddingTop: 3 }}>Authorised signatory</Text>
    </View>
  );
}

// One copy of a quotation or invoice, on as many pages as it needs.
function Copy({ view, items, images, copy }: Printed & { copy: string }) {
  const { amounts: q, business: b, label } = view;
  const gst = q.tax_type !== "none";
  const table = documentTable(q, items);
  const taxable = gst && Boolean(view.taxable);
  const qr = view.payment?.upi ? qrPath(view.payment.upi) : null;
  // The columns: heading, width (none = the space left), and the text of a row
  // and of the Total row. Numbers are on the right.
  const columns = [
    { head: "#", width: taxable ? 20 : 24, left: true, cell: (_: TableRow, n: number) => String(n + 1), sum: "" },
    { head: "Item", left: true, cell: (r: TableRow) => r.name, sum: "Total" },
    { head: "Qty", width: taxable ? 42 : 46, cell: (r: TableRow) => (r.quantity === null ? "" : `${plain(r.quantity)} ${r.unit}`), sum: table.quantity ? plain(table.quantity) : "" },
    { head: "Rate", width: taxable ? 59 : 66, cell: (r: TableRow) => (r.rate === null ? "" : formatRupees(r.rate)), sum: "" },
    table.discount > 0 && { head: "Discount", width: taxable ? 56 : 62, cell: (r: TableRow) => formatRupees(r.discount), sum: formatRupees(table.discount) },
    taxable && { head: "Taxable", width: 62, cell: (r: TableRow) => formatRupees(r.taxable), sum: formatRupees(table.taxable) },
    gst && {
      head: "GST", width: taxable ? 86 : 90, sum: formatRupees(table.tax),
      cell: (r: TableRow) => (r.gst === null ? "Not set" : `${formatRupees(r.tax)} (${plain(r.gst)}%)`),
    },
    { head: "Amount", width: taxable ? 70 : 80, cell: (r: TableRow) => formatRupees(r.amount), sum: formatRupees(table.amount) },
  ].filter((c) => c !== false);
  const cellStyle = (c: (typeof columns)[number]) =>
    [
      c.width ? { width: c.width } : { flex: 1, paddingRight: 6 },
      { textAlign: c.left ? ("left" as const) : ("right" as const) },
      c.head === "#" ? { paddingLeft: 6 } : c.head === "Amount" ? { paddingRight: 6 } : {},
    ];
  const bank = view.noBank ? [] : [["Account name", b.account_name], ["Bank", b.bank_name], ["Account number", b.account_number], ["IFSC", b.ifsc], ["UPI", b.upi_id]].filter(([, v]) => v);
  const payTo = (
    <>
      {bank.length > 0 && <Text style={s.label}>PAYMENT DETAILS</Text>}
      {bank.map(([name, value]) => <Line key={name} label={name ?? ""} value={value ?? ""} />)}
    </>
  );
  const terms = view.terms ? (
    <>
      <Text style={s.label} minPresenceAhead={30}>TERMS AND CONDITIONS</Text>
      <Text>{t(view.terms)}</Text>
    </>
  ) : null;
  // Short terms fit beside the signature; long ones run over the full width.
  const beside = view.compact && view.terms.length <= 600 && view.terms.split("\n").length <= 10;
  const { credited = 0, paid = 0, balance = 0 } = view.payment ?? {};
  const total = credited ? [s.total, { paddingVertical: 0.8 }] : [s.total]; // still one page with the extra line
  const signed = <Signed business={b} images={images} height={view.compact ? 38 : 46} />;
  return (
    <Page size="A4" style={s.page}>
      {/* First in the page, and placed from the top: a footer placed from the
          bottom, or with a height, is left out by the PDF library. */}
      <Text style={s.foot} fixed>{label} · {t(b.name)}</Text>
      <Text style={[s.foot, { textAlign: "right" }]} fixed render={({ subPageNumber, subPageTotalPages }) => `Page ${subPageNumber} of ${subPageTotalPages}`} />
      {view.stamp && <Text style={s.stamp} fixed>{view.stamp}</Text>}

      <PageHead business={b} images={images} title={view.title} label={label} dates={view.dates} copy={copy} />

      <View style={s.parties}>
        <View style={{ flex: 1 }}>
          <Text style={s.label}>{view.to.toUpperCase()}</Text>
          {view.customer.map(([name, value], n) => (n ? <Line key={n} label={name} value={value} /> : <Text key={n} style={s.bold}>{t(value)}</Text>))}
        </View>
        <View style={{ flex: 1 }}>
          {view.side.filter(([, value]) => value).map(([name, value], n) => (
            <View key={name}><Text style={[s.label, n ? { marginTop: 6 } : {}]}>{name.toUpperCase()}</Text><Text>{t(value)}</Text></View>
          ))}
        </View>
      </View>

      {/* Smaller letters keep amounts above 10 lakh inside their columns. */}
      <View style={table.amount >= 100000000 ? { fontSize: 6.8 } : {}}>
        <View style={s.th} fixed>
          {columns.map((c) => <Text key={c.head} style={cellStyle(c)}>{c.head}</Text>)}
        </View>
        {table.rows.map((r, n) => (
          <View key={n} style={[s.tr, view.compact ? { paddingVertical: 3.5 } : {}]} wrap={false}>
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

      <View style={{ flexDirection: "row" }} wrap={false}>
        {view.compact ? (
          <View style={{ width: 280, marginTop: 10, flexDirection: "row", justifyContent: "space-between" }}>
            <View style={{ width: 168 }}>{payTo}</View>
            {qr && view.payment ? (
              <View style={{ width: 104, alignItems: "center" }}>
                <Svg viewBox={`0 0 ${qr.size} ${qr.size}`} style={{ width: 92, height: 92 }}><Path d={qr.path} fill="#000" /></Svg>
                <Text style={{ fontSize: 7.5, textAlign: "center" }}>Scan to pay {rupees(view.payment.balance)}</Text>
              </View>
            ) : null}
          </View>
        ) : null}
        <View style={s.totals}>
          {totalRows(q, table).map(([name, value]) => (
            <View key={name} style={total}><Text style={s.muted}>{name}</Text><Text>{value}</Text></View>
          ))}
          <View style={s.grand}><Text>{view.totalLabel ?? "Grand total"}</Text><Text>{rupees(q.grand_total)}</Text></View>
          {credited ? <View style={[...total, { marginTop: 3 }]}><Text style={s.muted}>Credit notes</Text><Text>- {rupees(credited)}</Text></View> : null}
          {view.payment ? <View style={[...total, credited ? {} : { marginTop: 3 }]}><Text style={s.muted}>Paid</Text><Text>{rupees(paid)}</Text></View> : null}
          {view.payment ? <View style={[...total, s.bold]}><Text>Balance due</Text><Text>{rupees(balance)}</Text></View> : null}
        </View>
      </View>
      <Text style={s.words} wrap={false}><Text style={s.bold}>In words: </Text>{amountInWords(q.grand_total)}</Text>

      {view.note ? <Text style={[s.bold, { marginTop: 8 }]} wrap={false}>{view.note}</Text> : null}

      {beside ? (
        <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 12 }} wrap={false}>
          <View style={{ width: 315 }}>{terms}</View>
          {signed}
        </View>
      ) : (
        <>
          {terms && <View style={{ marginTop: 12 }}>{terms}</View>}
          <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 16 }} wrap={false}>
            <View style={{ width: 280 }}>{!view.compact && payTo}</View>
            {signed}
          </View>
        </>
      )}
    </Page>
  );
}

export const pdfResponse = ({ quotation, items, images }: PdfData, download: boolean) =>
  documentResponse({ view: quotationView(quotation), items, images }, download);

// The PDF of a quotation or invoice, once for each of the `copies` named.
export async function documentResponse(data: Printed, download: boolean, copies = [""]) {
  const { title, label, business } = data.view;
  return pdfFile(
    <Document title={`${title.charAt(0)}${title.slice(1).toLowerCase()} ${label}`} author={business.name}>
      {copies.map((copy) => <Copy key={copy} {...data} copy={copy} />)}
    </Document>,
    label,
    download,
  );
}

// Sends a document as a PDF file named after its number.
export async function pdfFile(document: Parameters<typeof renderToBuffer>[0], label: string, download: boolean) {
  const pdf = await renderToBuffer(document);
  const name = `${label.replace(/[^A-Za-z0-9]+/g, "-")}.pdf`; // INV/26-27/0001 -> INV-26-27-0001.pdf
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
