import Link from "next/link";

export default function Services() {
  return (
    <section className="services" id="services">
      <div className="container">
        <div className="section-head reveal">
          <span className="tag">Our Services</span>
          <h2>Complete Fire Protection Services</h2>
          <p>End-to-end fire safety solutions under one roof — from supply and installation to refilling, testing and annual maintenance.</p>
        </div>
        <div className="services-grid">
          <div className="service-card reveal">
            <div className="icon"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 2h12l2 6H4z"></path><path d="M4 8h16v13H4z"></path><path d="M9 13h6"></path></svg></div>
            <h3>Sales &amp; Supply</h3>
            <p>All types of ISI-marked fire extinguishers — ABC, CO₂, Foam, Water, Clean Agent and Modular — in every capacity.</p>
            <Link href="/services/fire-extinguisher-dealer-ranchi" className="card-link">Buying an extinguisher →</Link>
          </div>
          <div className="service-card reveal">
            <div className="icon"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"></path><path d="M21 3v5h-5"></path></svg></div>
            <h3>Refilling Service</h3>
            <p>Quick and genuine refilling of all extinguisher types with quality chemicals and new seals — at your doorstep.</p>
            <Link href="/services/fire-extinguisher-refilling-ranchi" className="card-link">Extinguisher refilling →</Link>
          </div>
          <div className="service-card reveal">
            <div className="icon"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"></path></svg></div>
            <h3>Installation</h3>
            <p>Professional installation with proper mounting, signage and placement as per fire department guidelines.</p>
            <Link href="/services/fire-extinguisher-installation-ranchi" className="card-link">Extinguisher installation →</Link>
          </div>
          <div className="service-card reveal">
            <div className="icon"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"></rect><path d="M16 2v4M8 2v4M3 10h18M9 16l2 2 4-4"></path></svg></div>
            <h3>AMC (Annual Maintenance)</h3>
            <p>Hassle-free annual contracts with periodic inspection, pressure checks, refilling reminders and service records.</p>
            <Link href="/services/fire-extinguisher-amc-ranchi" className="card-link">Extinguisher AMC →</Link>
          </div>
          <div className="service-card reveal">
            <div className="icon"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 2v6l-5 9a3 3 0 0 0 2.6 4.5h10.8A3 3 0 0 0 20 17l-5-9V2"></path><path d="M8 2h8M7 15h10"></path></svg></div>
            <h3>Hydro Pressure Testing</h3>
            <p>Hydrostatic testing of cylinders to ensure structural safety and compliance with IS standards.</p>
            <Link href="/services/hydro-pressure-testing-ranchi" className="card-link">Hydro pressure testing →</Link>
          </div>
          <div className="service-card reveal">
            <div className="icon"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"></path></svg></div>
            <h3>Fire Safety Training</h3>
            <p>Live demonstrations and mock drills for staff, students and residents on how to use extinguishers safely.</p>
          </div>
          <div className="service-card reveal">
            <div className="icon"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2v6M5 8h14v4a7 7 0 0 1-14 0z"></path><path d="M12 19v3"></path></svg></div>
            <h3>Fire Hydrant Systems</h3>
            <p>Design, installation and maintenance of hydrant valves, hose reels, hose pipes and sprinkler systems.</p>
          </div>
          <div className="service-card reveal">
            <div className="icon"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.7 21a2 2 0 0 1-3.4 0"></path></svg></div>
            <h3>Fire Alarm Systems</h3>
            <p>Smoke detectors, heat detectors, manual call points and addressable fire alarm panels for complete early warning.</p>
          </div>
          <div className="service-card reveal">
            <div className="icon"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><path d="M14 2v6h6M9 13h6M9 17h6"></path></svg></div>
            <h3>Fire Audit &amp; NOC</h3>
            <p>Complete fire safety audit of your premises and documentation support for obtaining Fire NOC.</p>
          </div>
        </div>
      </div>
    </section>
  );
}
