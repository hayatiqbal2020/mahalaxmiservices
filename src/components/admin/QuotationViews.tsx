import { formatDate, requireAdmin } from "@/lib/admin";
import { setupNeeded } from "@/lib/quotation-data";
import { summaryText, VIEW_ACTIONS, viewsSetupMessage, type QuotationView, type ViewSummary } from "@/lib/quotation-views";
import { viewsRecorded } from "@/lib/supabase/server";

const SHOWN = 20;

// When the customer opened the private link of this quotation.
export default async function QuotationViews({ id, sent }: { id: number; sent: boolean }) {
  const { supabase } = await requireAdmin();
  const [summary, list] = await Promise.all([
    supabase.rpc("quotation_view_summary", { p_ids: [id] }),
    supabase.from("quotation_views").select("*").eq("quotation_id", id).order("at", { ascending: false }).order("id", { ascending: false })
      .limit(SHOWN).returns<QuotationView[]>(),
  ]);
  const error = summary.error ?? list.error;
  if (error) return <p className="q-notes" role="alert">{setupNeeded(error) ? viewsSetupMessage : "Could not load the views."}</p>;

  const s = (summary.data as ViewSummary[])[0];
  const views = list.data ?? [];
  const total = s ? s.views + s.pdf_views + s.downloads : 0;
  return (
    <>
      {!viewsRecorded && <p className="q-notes" role="alert">New views are not being recorded: SUPABASE_SERVICE_ROLE_KEY is not set.</p>}
      {s?.last_at ? (
        <p className="q-notes">{summaryText(s)} Last on {formatDate(s.last_at)}.</p>
      ) : (
        viewsRecorded && <p className="q-notes">{!sent || s?.tracked ? "The link has not been opened yet." : "No views recorded. This quotation was sent before views were recorded, so it may have been opened earlier."}</p>
      )}
      {views.length > 0 && (
        <ol className="q-history">
          {views.map((v) => (
            <li key={v.id}>
              <strong>{VIEW_ACTIONS[v.action]}</strong>
              <p>{formatDate(v.at)}</p>
              <p>{[v.device, v.city && `near ${v.city}`, v.ip && `IP ${v.ip}`].filter(Boolean).join(" · ")}</p>
            </li>
          ))}
        </ol>
      )}
      {total > SHOWN && <p className="adm-field-hint">Showing the latest {SHOWN} of {total}.</p>}
      <p className="adm-field-hint">Your own visits are left out while you are signed in. The city is a guess, and IP addresses are deleted after 90 days.</p>
    </>
  );
}
