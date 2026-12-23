import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Contact from "@/components/Contact";
import FloatingButtons from "@/components/FloatingButtons";
import Footer from "@/components/Footer";
import Header from "@/components/Header";
import SiteEffects from "@/components/SiteEffects";
import TopBar from "@/components/TopBar";
import { serviceHref, services } from "@/lib/services";
import { site } from "@/lib/site";

export function generateStaticParams() {
  return services.map(({ slug }) => ({ slug }));
}

async function getService(params: Promise<{ slug: string }>) {
  const { slug } = await params;
  return services.find((s) => s.slug === slug) ?? notFound();
}

export async function generateMetadata({ params }: PageProps<"/services/[slug]">): Promise<Metadata> {
  const s = await getService(params);
  const { title, description } = s;
  const images = ["/opengraph-image"];
  return {
    title,
    description,
    alternates: { canonical: serviceHref(s) },
    openGraph: { type: "website", url: serviceHref(s), siteName: site.name, title, description, locale: "en_IN", images },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

export default async function ServicePage({ params }: PageProps<"/services/[slug]">) {
  const s = await getService(params);
  const url = `${site.url}${serviceHref(s)}`;
  // Tells Google what the service is, who offers it and where the page sits.
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Service",
      name: `${s.name} in ${site.city}`,
      serviceType: s.name,
      description: s.description,
      url,
      areaServed: { "@type": "City", name: site.city },
      provider: { "@type": "LocalBusiness", "@id": `${site.url}/#business`, name: site.name, url: site.url },
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: site.url },
        { "@type": "ListItem", position: 2, name: s.name, item: url },
      ],
    },
  ];

  return (
    <>
      <TopBar />
      <Header />
      <main>
        <section className="hero sp-hero">
          <div className="container">
            <div>
              <nav className="crumbs" aria-label="Breadcrumb"><Link href="/">Home</Link> <span aria-hidden="true">/</span> <span>{s.name}</span></nav>
              <h1>{s.heading} in <span>{site.city}</span></h1>
              <p>{s.intro}</p>
              <div className="hero-btns">
                <a href="#contact" className="btn btn-primary">Get Free Quote →</a>
                <a href={site.telHref} className="btn btn-outline">📞 Call {site.phone}</a>
              </div>
            </div>
          </div>
        </section>

        <div className="container sp-body">
          {s.sections.map((part) => (
            <section key={part.heading}>
              <h2>{part.heading}</h2>
              {part.text?.map((t) => <p key={t}>{t}</p>)}
              {part.list && <ul className="check-list">{part.list.map((item) => <li key={item}>{item}</li>)}</ul>}
            </section>
          ))}

          <section>
            <h2>Common questions</h2>
            <div className="faq-list">
              {s.faqs.map((f) => (
                <details className="faq" key={f.q}>
                  <summary>{f.q}</summary>
                  <p>{f.a}</p>
                </details>
              ))}
            </div>
          </section>

          <section>
            <h2>Our other services in {site.city}</h2>
            <ul className="sp-links">
              {services.filter((o) => o.slug !== s.slug).map((o) => (
                <li key={o.slug}><Link href={serviceHref(o)}>{o.name} →</Link></li>
              ))}
            </ul>
          </section>
        </div>

        <Contact service={s.formOption} />
      </main>
      <Footer />
      <FloatingButtons />
      <SiteEffects />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
    </>
  );
}
