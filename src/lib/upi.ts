import qrcode from "qrcode-generator";

// What a UPI app reads from the QR code: whom to pay, how much, and a note.
// Empty when no UPI ID is filled in.
export function upiLink(to: { upi_id: string; account_name: string; name: string }, rupees: number, note: string) {
  if (!to.upi_id) return "";
  // Some apps do not understand "%40" in place of the @ of the UPI ID.
  const id = encodeURIComponent(to.upi_id).replace("%40", "@");
  return `upi://pay?pa=${id}&pn=${encodeURIComponent(to.account_name || to.name)}&am=${rupees.toFixed(2)}&cu=INR&tn=${encodeURIComponent(note)}`;
}

const MARGIN = 4; // the white border that scanners need

// A QR code as one drawing path, the same for the screen and the PDF.
export function qrPath(text: string) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const count = qr.getModuleCount();
  let path = "";
  for (let y = 0; y < count; y++)
    for (let x = 0; x < count; x++) {
      if (!qr.isDark(y, x)) continue;
      const start = x;
      while (x + 1 < count && qr.isDark(y, x + 1)) x++;
      path += `M${start + MARGIN} ${y + MARGIN}h${x + 1 - start}v1h-${x + 1 - start}z`;
    }
  return { size: count + 2 * MARGIN, path };
}
