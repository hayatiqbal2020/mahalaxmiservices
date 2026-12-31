import { formatDate, requireAdmin } from "@/lib/admin";

type Activity = { id: number; at: string; user_name: string; action: string; reason: string };

// Who did what with an invoice, payment or credit note, when and why.
export default async function ActivityHistory({ document, id, created }: { document: "invoice" | "payment" | "credit_note"; id: number; created?: string }) {
  const { supabase } = await requireAdmin();
  const { data } = await supabase
    .from("activity_log").select("id, at, user_name, action, reason").eq("document", document).eq("document_id", id).order("id").returns<Activity[]>();
  return (
    <ol className="q-history">
      {created && <li><p>Created {formatDate(created)}</p></li>}
      {(data ?? []).map((a) => (
        <li key={a.id}>
          <p>{a.action.charAt(0).toUpperCase() + a.action.slice(1)} {formatDate(a.at)}{a.user_name && ` by ${a.user_name}`}</p>
          {a.reason && <p>Reason: {a.reason}</p>}
        </li>
      ))}
    </ol>
  );
}
