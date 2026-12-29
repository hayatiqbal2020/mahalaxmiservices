import { redirect } from "next/navigation";
import { Suspense } from "react";
import Loader from "@/components/admin/Loader";
import PageHead from "@/components/admin/PageHead";
import { requireAdmin } from "@/lib/admin";

type Props = PageProps<"/admin/enquiries/open">;

// "Open in admin" in the enquiry alert email. The website form may add
// enquiries but not read them, so the email does not know the record number,
// only the exact time it was saved. This finds that record and opens it.
async function FindRecord({ searchParams }: Pick<Props, "searchParams">): Promise<null> {
  const { at } = await searchParams;
  const { supabase } = await requireAdmin();
  const time = new Date(typeof at === "string" ? at : "");
  if (Number.isNaN(time.getTime())) redirect("/admin/enquiries");

  const { data } = await supabase
    .from("enquiry")
    .select("id")
    .eq("created_at", time.toISOString())
    .limit(1)
    .maybeSingle<{ id: number }>();
  redirect(data ? `/admin/enquiries/${data.id}` : "/admin/enquiries");
}

export default function OpenEnquiryPage({ searchParams }: Props) {
  return (
    <>
      <PageHead title="Enquiry" />
      <Suspense fallback={<section className="adm-card"><Loader label="Opening enquiry…" /></section>}>
        <FindRecord searchParams={searchParams} />
      </Suspense>
    </>
  );
}
