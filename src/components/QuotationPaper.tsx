import "./quotation-paper.css";
import {
  amountInWords, plain, quotationLabel, quotationTable, rupees, showDate, totalRows, type Images, type PublicQuotation, type QuotationItem,
} from "@/lib/quotation";
import { formatRupees } from "@/lib/money";

const Row = ({ label, value }: { label?: string; value: string }) =>
  value ? <p>{label && <span>{label}: </span>}{value}</p> : null;

// The quotation on screen: the admin preview and the customer's private page.
// src/lib/quotation-pdf.tsx prints the same content.
export default function QuotationPaper({ quotation: q, items, images }: { quotation: PublicQuotation; items: QuotationItem[]; images: Images }) {
  const b = q.business;
  const picture = (id: string | null) => (id && images[id] ? `data:${images[id].type};base64,${images[id].data}` : "");
  const signature = picture(b.signature_id);
  const gst = q.tax_type !== "none";
  const table = quotationTable(q, items);
  const bank = [["Account name", b.account_name], ["Bank", b.bank_name], ["Account number", b.account_number], ["IFSC", b.ifsc], ["UPI", b.upi_id]].filter(([, v]) => v);
  return (
    <article className="qp">
      <div className="qp-head">
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element -- stored in the database, already small */}
          <img src={picture(b.logo_id) || "/icons/logo-horizontal.svg"} alt={b.name} className="qp-logo" />
          <p><strong>{b.name}</strong></p>
          <Row value={b.address} /><Row label="Phone" value={b.phone} /><Row label="Email" value={b.email} /><Row label="GSTIN" value={b.gstin} />
        </div>
        <div className="qp-id">
          <h2>QUOTATION</h2>
          <p><strong>{quotationLabel(q)}</strong></p>
          <Row label="Date" value={showDate(q.quote_date)} /><Row label="Valid until" value={showDate(q.valid_until)} />
        </div>
      </div>
      <div className="qp-parties">
        <div>
          <h3>Quotation for</h3>
          <p><strong>{q.customer_name}</strong></p>
          <Row value={q.company} /><Row value={q.billing_address} /><Row label="State" value={q.customer_state} />
          <Row label="Phone" value={q.phone} /><Row label="Email" value={q.email} /><Row label="GSTIN" value={q.customer_gstin} />
        </div>
        <div>
          {q.site_address && <><h3>Site address</h3><Row value={q.site_address} /></>}
          {q.service && <><h3>Service</h3><Row value={q.service} /></>}
        </div>
      </div>
      <table className={table.discount > 0 ? "qp-tight" : undefined}>
        <thead>
          <tr>
            <th className="qp-no">#</th><th>Item</th><th className="n">Qty</th>
            <th className="n">Rate</th>{table.discount > 0 && <th className="n">Discount</th>}{gst && <th className="n">GST</th>}<th className="n">Amount</th>
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r, n) => (
            <tr key={n}>
              <td className="qp-no">{n + 1}</td>
              <td className="qp-item"><strong>{r.name}</strong>{r.hsn && <small className="qp-hsn">HSN/SAC: {r.hsn}</small>}{r.description && <small>{r.description}</small>}</td>
              <td className="n" data-label="Qty">{plain(r.quantity)} {r.unit}</td>
              <td className="n" data-label="Rate">{formatRupees(r.rate)}</td>
              {table.discount > 0 && <td className="n" data-label="Discount">{formatRupees(r.discount)}</td>}
              {gst && <td className="n" data-label="GST"><span>{r.gst === null ? "Not set" : <>{formatRupees(r.tax)} <em>({plain(r.gst)}%)</em></>}</span></td>}
              <td className="n" data-label={gst ? "Amount with GST" : "Amount"}>{formatRupees(r.amount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td className="qp-no"></td><td className="qp-item">Total</td>
            <td className="n" data-label="Qty">{plain(table.quantity)}</td><td className="qp-none"></td>
            {table.discount > 0 && <td className="n" data-label="Discount">{formatRupees(table.discount)}</td>}
            {gst && <td className="n" data-label="GST">{formatRupees(table.tax)}</td>}
            <td className="n" data-label={gst ? "Amount with GST" : "Amount"}>{formatRupees(table.amount)}</td>
          </tr>
        </tfoot>
      </table>
      <dl className="qp-totals">
        {totalRows(q, table).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
        <div className="grand"><dt>Grand total</dt><dd>{rupees(q.grand_total)}</dd></div>
      </dl>
      <p className="qp-words"><strong>In words:</strong> {amountInWords(q.grand_total)}</p>
      {q.terms && <div><h3>Terms and conditions</h3><p>{q.terms}</p></div>}
      <div className="qp-foot">
        <div>{bank.length > 0 && <h3>Payment details</h3>}{bank.map(([name, value]) => <Row key={name} label={name} value={value} />)}</div>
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
