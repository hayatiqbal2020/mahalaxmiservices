import Link from "next/link";
import LogoMark from "@/components/LogoMark";

// Shared frame for login, sign-up and password pages.
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="auth">
      <div className="auth-card">
        <Link href="/" aria-label="Back to website">
          <div className="adm-mark"><LogoMark size={32} /></div>
        </Link>
        {children}
      </div>
    </main>
  );
}
