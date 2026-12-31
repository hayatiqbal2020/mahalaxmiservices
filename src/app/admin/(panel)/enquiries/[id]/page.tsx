import { Suspense } from "react";
import EnquiryView from "@/components/admin/EnquiryView";
import LinkedQuotations from "@/components/admin/LinkedQuotations";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import { formatDate, requireAdmin, type Enquiry } from "@/lib/admin";
import { followupSetupMessage, MISSING_COLUMN } from "@/lib/enquiry-status";

// Right column of the record page. Put future cards in here, each as
// <section className="adm-card pad">.
const Side = ({ id }: { id?: number }) => (
  <aside className="adm-record-side">
    {id && (
      <section className="adm-card pad adm-touch">
        <div className="adm-card-head"><h2>Quotations</h2></div>
        <Suspense fallback={<Loader />}><LinkedQuotations by="enquiry_id" id={id} /></Suspense>
      </section>
    )}
  </aside>
);

const Frame = ({ children }: { children: React.ReactNode }) => (
  <>
    <PageHead title="Enquiry" />
    <div className="adm-record"><section className="adm-card">{children}</section><Side /></div>
  </>
);
const Message = ({ children }: { children: React.ReactNode }) => (
  <Frame><p className="adm-empty">{children}</p></Frame>
);

async function Record({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireAdmin();
  if (!/^[1-9]\d{0,14}$/.test(id)) return <Message>Enquiry not found.</Message>;

  const { data, error } = await supabase
    .from("enquiry")
    .select("*") // also works before the source column has been added
    .eq("id", Number(id))
    .maybeSingle<Enquiry>();
  if (error)
    return <Message>{error.code === MISSING_COLUMN ? followupSetupMessage : "Could not load this enquiry."}</Message>;
  if (!data) return <Message>Enquiry not found.</Message>;

  const { created_at, updated_at, ...record } = data;
  return (
    <EnquiryView
      key={record.id}
      side={<Side id={record.id} />}
      record={{
        ...record,
        source: record.source ?? "website",
        received: formatDate(created_at),
        updated: updated_at ? formatDate(updated_at) : "",
      }}
    />
  );
}

// The heading shows at once; the record loads inside the card.
export default function EnquiryPage({ params }: PageProps<"/admin/enquiries/[id]">) {
  return (
    <Suspense fallback={<Frame><Loader label="Loading enquiry…" /></Frame>}>
      <Record params={params} />
    </Suspense>
  );
}
