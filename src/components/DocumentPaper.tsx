import { Fragment } from "react";
import "./quotation-paper.css";
import { amountInWords, documentTable, plain, rupees, totalRows, type PrintedItem, type DocumentView, type Images } from "@/lib/gst";
import { formatRupees } from "@/lib/money";
import { qrPath } from "@/lib/upi";

const Row = ({ label, value }: { label?: string; value: string }) =>
  value ? <p>{label && <span>{label}: </span>}{value}</p> : null;

// A quotation or invoice on screen: the admin preview and the customer's private
// page. src/lib/quotation-pdf.tsx prints the same content.
export default function DocumentPaper({ view, items, images }: { view: DocumentView; items: PrintedItem[]; images: Images }) {
  const { amounts: q, business: b } = view;
  const picture = (id: string | null) => (id && images[id] ? `data:${images[id].type};base64,${images[id].data}` : "");
  const signature = picture(b.signature_id);
  const gst = q.tax_type !== "none";
  const table = documentTable(q, items);
  const qr = view.payment?.upi ? qrPath(view.payment.upi) : null;
  const taxable = gst && view.taxable;
  const bank = view.noBank ? [] : [["Account name", b.account_name], ["Bank", b.bank_name], ["Account number", b.account_number], ["IFSC", b.ifsc], ["UPI", b.upi_id]].filter(([, v]) => v);
  return (
    <article className="qp">
      {view.stamp && <p className="qp-stamp">{view.stamp}</p>}
      <div className="qp-head">
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element -- stored in the database, already small */}
          <img src={picture(b.logo_id) || "/icons/logo-horizontal.svg"} alt={b.name} className="qp-logo" />
          <p><strong>{b.name}</strong></p>
          <Row value={b.address} /><Row label="Phone" value={b.phone} /><Row label="Email" value={b.email} /><Row label="GSTIN" value={b.gstin} />
        </div>
        <div className="qp-id">
          <h2>{view.title}</h2>
          <p><strong>{view.label}</strong></p>
          {view.dates.map(([label, value]) => <Row key={label} label={label} value={value} />)}
        </div>
      </div>
      <div className="qp-parties">
        <div>
          <h3>{view.to}</h3>
          {view.customer.map(([label, value], n) => (n ? <Row key={n} label={label} value={value} /> : <p key={n}><strong>{value}</strong></p>))}
        </div>
        <div>
          {view.side.map(([heading, value]) => value && <Fragment key={heading}><h3>{heading}</h3><Row value={value} /></Fragment>)}
        </div>
      </div>
      <table className={table.discount > 0 || taxable ? "qp-tight" : undefined}>
        <thead>
          <tr>
            <th className="qp-no">#</th><th>Item</th><th className="n">Qty</th>
            <th className="n">Rate</th>{table.discount > 0 && <th className="n">Discount</th>}{taxable && <th className="n">Taxable</th>}{gst && <th className="n">GST</th>}<th className="n">Amount</th>
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r, n) => (
            <tr key={n}>
              <td className="qp-no">{n + 1}</td>
              <td className="qp-item"><strong>{r.name}</strong>{r.hsn && <small className="qp-hsn">HSN/SAC: {r.hsn}</small>}{r.description && <small>{r.description}</small>}</td>
              {r.quantity === null ? <td className="qp-none"></td> : <td className="n" data-label="Qty">{plain(r.quantity)} {r.unit}</td>}
              {r.rate === null ? <td className="qp-none"></td> : <td className="n" data-label="Rate">{formatRupees(r.rate)}</td>}
              {table.discount > 0 && <td className="n" data-label="Discount">{formatRupees(r.discount)}</td>}
              {taxable && <td className="n" data-label="Taxable value">{formatRupees(r.taxable)}</td>}
              {gst && <td className="n" data-label="GST"><span>{r.gst === null ? "Not set" : <>{formatRupees(r.tax)} <em>({plain(r.gst)}%)</em></>}</span></td>}
              <td className="n" data-label={gst ? "Amount with GST" : "Amount"}>{formatRupees(r.amount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td className="qp-no"></td><td className="qp-item">Total</td>
            {table.quantity ? <td className="n" data-label="Qty">{plain(table.quantity)}</td> : <td className="qp-none"></td>}<td className="qp-none"></td>
            {table.discount > 0 && <td className="n" data-label="Discount">{formatRupees(table.discount)}</td>}
            {taxable && <td className="n" data-label="Taxable value">{formatRupees(table.taxable)}</td>}
            {gst && <td className="n" data-label="GST">{formatRupees(table.tax)}</td>}
            <td className="n" data-label={gst ? "Amount with GST" : "Amount"}>{formatRupees(table.amount)}</td>
          </tr>
        </tfoot>
      </table>
      <dl className="qp-totals">
        {totalRows(q, table).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
        <div className="grand"><dt>{view.totalLabel ?? "Grand total"}</dt><dd>{rupees(q.grand_total)}</dd></div>
        {view.payment && <>{Boolean(view.payment.credited) && <div><dt>Credit notes</dt><dd>- {rupees(view.payment.credited ?? 0)}</dd></div>}<div><dt>Paid</dt><dd>{rupees(view.payment.paid)}</dd></div><div className="due"><dt>Balance due</dt><dd>{rupees(view.payment.balance)}</dd></div></>}
      </dl>
      <p className="qp-words"><strong>In words:</strong> {amountInWords(q.grand_total)}</p>
      {view.note && <p className="qp-note">{view.note}</p>}
      {view.terms && <div><h3>Terms and conditions</h3><p>{view.terms}</p></div>}
      <div className="qp-foot">
        <div>{bank.length > 0 && <h3>Payment details</h3>}{bank.map(([name, value]) => <Row key={name} label={name} value={value} />)}</div>
        {qr && view.payment && (
          <div className="qp-qr">
            <svg viewBox={`0 0 ${qr.size} ${qr.size}`} role="img" aria-label="UPI payment QR code" shapeRendering="crispEdges"><path d={qr.path} /></svg>
            <p>Scan to pay {rupees(view.payment.balance)}</p>
          </div>
        )}
        <div className="qp-sign">
          <p>For {b.name}</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- stored in the database, already small */}
          <span>{signature && <img src={signature} alt="Signature" />}</span>
          <p>Authorised signatory</p>
        </div>
      </div>
    </article>
  );
}
