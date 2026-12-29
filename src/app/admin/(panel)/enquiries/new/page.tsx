import NewEnquiryForm from "@/components/admin/NewEnquiryForm";
import PageHead from "@/components/admin/PageHead";

// Login is checked by the panel layout, and again when the form is saved.
export default function NewEnquiryPage() {
  return (
    <>
      <PageHead title="New enquiry" />
      <div className="adm-record">
        <section className="adm-card adm-form"><NewEnquiryForm /></section>
      </div>
    </>
  );
}
