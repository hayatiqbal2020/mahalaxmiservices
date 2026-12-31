import { quotationView, type Images, type PublicQuotation, type QuotationItem } from "@/lib/quotation";
import DocumentPaper from "./DocumentPaper";

export default function QuotationPaper({ quotation, items, images }: { quotation: PublicQuotation; items: QuotationItem[]; images: Images }) {
  return <DocumentPaper view={quotationView(quotation)} items={items} images={images} />;
}
