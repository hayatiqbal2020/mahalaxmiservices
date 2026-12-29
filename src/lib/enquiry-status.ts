// Follow-up stages of an enquiry, in order. Shared by the admin pages and
// the server action that saves them.
export const ENQUIRY_STATUSES = [
  { value: "new", label: "New", tone: "info" },
  { value: "contacted", label: "Contacted", tone: "warn" },
  { value: "quoted", label: "Quoted", tone: "purple" },
  { value: "won", label: "Won", tone: "on" },
  { value: "lost", label: "Lost", tone: "off" },
] as const;

export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number]["value"];

export function isEnquiryStatus(v: unknown): v is EnquiryStatus {
  return ENQUIRY_STATUSES.some((s) => s.value === v);
}

export function statusInfo(v: string) {
  return ENQUIRY_STATUSES.find((s) => s.value === v) ?? ENQUIRY_STATUSES[0];
}

// Where an enquiry came from. The website form always saves "website" (the
// database default); admins pick one for enquiries they add themselves.
export const ENQUIRY_SOURCES = [
  { value: "website", label: "Website" },
  { value: "phone", label: "Phone" },
  { value: "email", label: "Email" },
] as const;

export const isEnquirySource = (v: unknown) =>
  ENQUIRY_SOURCES.some((s) => s.value === v);

export const sourceLabel = (v: string) =>
  ENQUIRY_SOURCES.find((s) => s.value === v)?.label ?? ENQUIRY_SOURCES[0].label;

// Postgres "column does not exist": the follow-up database update has not been run.
export const MISSING_COLUMN = "42703";
// The same, reported by Supabase when saving instead of reading.
export const UNKNOWN_COLUMN = "PGRST204";
export const followupSetupMessage =
  "Enquiry follow-up needs a one-time database update: run supabase/002_enquiry_followup.sql in the Supabase SQL Editor.";

// Postgres "permission denied": the database update that lets admins edit
// customer details, or delete an enquiry, has not been run.
export const NOT_PERMITTED = "42501";
export const editSetupMessage =
  "Editing customer details needs a one-time database update: run supabase/003_enquiry_edit.sql in the Supabase SQL Editor.";
export const deleteSetupMessage =
  "Deleting needs a one-time database update: run supabase/004_enquiry_delete.sql in the Supabase SQL Editor.";

export const sourceSetupMessage =
  "Enquiry source needs a one-time database update: run supabase/005_enquiry_source.sql in the Supabase SQL Editor.";

// Services offered in the website form and in the admin edit form.
export const ENQUIRY_SERVICES = [
  "New Fire Extinguisher Purchase",
  "Refilling",
  "Installation",
  "AMC (Annual Maintenance)",
  "Hydro Pressure Testing",
  "Fire Safety Training",
  "Fire Hydrant / Alarm System",
  "Fire Audit & NOC",
];
