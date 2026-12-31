import "./quotation-paper.css";
import type { Images } from "@/lib/gst";
import type { ReceiptView } from "@/lib/payment";

const Row = ({ label, value }: { label?: string; value: string }) =>
  value ? <p>{label && <span>{label}: </span>}{value}</p> : null;

// A payment receipt on screen: the admin preview and the customer's private
// page. src/lib/receipt-pdf.tsx prints the same content.
export default function ReceiptPaper({ view, images }: { view: ReceiptView; images: Images }) {
  const { business: b } = view;
  const picture = (id: string | null) => (id && images[id] ? `data:${images[id].type};base64,${images[id].data}` : "");
  const signature = picture(b.signature_id);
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
          <Row label="Date" value={view.date} />
        </div>
      </div>
      <div className="qp-parties">
        <div>
          <h3>Received from</h3>
          {view.customer.map(([label, value], n) => (n ? <Row key={n} label={label} value={value} /> : <p key={n}><strong>{value}</strong></p>))}
        </div>
        <div><h3>Payment</h3>{view.rows.map(([label, value]) => <Row key={label} label={label} value={value} />)}</div>
      </div>
      <dl className="qp-totals qp-received"><div className="grand"><dt>{view.amountLabel}</dt><dd>{view.amount}</dd></div></dl>
      <p className="qp-words"><strong>In words:</strong> {view.words}</p>
      {view.note && <p className="qp-note">{view.note}</p>}
      <div className="qp-foot">
        <div></div>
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
