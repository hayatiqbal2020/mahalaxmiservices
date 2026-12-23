// Content of the service pages at /services/<slug>. To add a page, add an entry
// here: the page, sitemap and footer link are created from this list.
export type Service = {
  slug: string;
  name: string; // short name for links
  formOption: string; // must match an option in the quote form
  title: string; // shown in Google results and the browser tab
  description: string; // shown under the title in Google results
  heading: string; // followed by "in Ranchi"
  intro: string;
  sections: { heading: string; text?: string[]; list?: string[] }[];
  faqs: { q: string; a: string }[];
};

export const services: Service[] = [
  {
    slug: "fire-extinguisher-refilling-ranchi",
    name: "Fire Extinguisher Refilling",
    formOption: "Refilling",
    title: "Fire Extinguisher Refilling in Ranchi | Mahalaxmi Services",
    description:
      "Doorstep fire extinguisher refilling in Ranchi for ABC powder, CO₂, foam, water and clean agent types. Free inspection and same-day refilling. Call +91 9304126825.",
    heading: "Fire Extinguisher Refilling",
    intro:
      "We refill all types of fire extinguishers for homes, shops, offices, schools, hospitals and factories, with quality chemicals and new seals. We come to you, so you do not have to carry the cylinders anywhere.",
    sections: [
      {
        heading: "When does an extinguisher need refilling?",
        text: [
          "An extinguisher can look fine from the outside and still fail when you need it. Get it checked if you notice any of these:",
        ],
        list: [
          "It has been used, even for a second or two",
          "The gauge needle is outside the green zone",
          "The due date on the service tag has passed",
          "The seal or safety pin is broken or missing",
          "The hose, nozzle or cylinder is damaged or rusted",
          "A CO₂ unit weighs less than it should (it has no gauge)",
        ],
      },
      {
        heading: "Types we refill",
        list: [
          "ABC dry powder",
          "CO₂",
          "Mechanical foam",
          "Water and water-CO₂",
          "Clean agent",
          "Modular (ceiling mounted)",
        ],
      },
      {
        heading: "How our refilling works",
        text: [
          "First we inspect the extinguisher: cylinder, valve, hose, pin and the date of its last pressure test. If the cylinder is not safe to refill, we tell you before doing any work.",
          "We then empty it safely, clean and check the parts, refill it with the correct type and weight of agent, and bring it back to its working pressure. Finally we fit a new seal and update the service tag, so you have a record for inspections.",
        ],
      },
    ],
    faqs: [
      {
        q: "How often should a fire extinguisher be refilled?",
        a: "After every use, even a partial one. Otherwise it depends on the type and the condition of the unit: many are refilled once a year. The due date is on the service tag, and we can check it for you free of charge.",
      },
      {
        q: "Can I refill an extinguisher that was only used a little?",
        a: "Yes, and you should. Once the valve has been opened, pressure can keep leaking slowly, so a partly used extinguisher may be empty the next time you need it.",
      },
      {
        q: "What does refilling cost?",
        a: "It depends on the type, the size and how many you have. Send us those details on WhatsApp or by phone and we will give you a quote.",
      },
    ],
  },
  {
    slug: "fire-extinguisher-amc-ranchi",
    name: "Fire Extinguisher AMC",
    formOption: "AMC (Annual Maintenance)",
    title: "Fire Extinguisher AMC in Ranchi | Mahalaxmi Services",
    description:
      "Annual maintenance contract (AMC) for fire extinguishers in Ranchi: periodic inspection, pressure checks, refilling reminders and service records. Get a free quote.",
    heading: "Fire Extinguisher AMC",
    intro:
      "With an annual maintenance contract, looking after your extinguishers becomes our job. We inspect them through the year, remind you before a refill is due and keep the records you need for audits.",
    sections: [
      {
        heading: "What our AMC covers",
        list: [
          "Periodic inspection of every extinguisher",
          "Pressure and weight checks",
          "Check of hose, nozzle, pin and seal",
          "Refilling reminders before the due date",
          "Service tags on every unit",
          "Service records for audits and inspections",
        ],
      },
      {
        heading: "Who needs an AMC?",
        text: [
          "An AMC makes the most sense when you have more than a few extinguishers, or when somebody may ask to see your maintenance records. That includes offices, factories, schools, hospitals, hotels, warehouses, housing societies and petrol pumps.",
          "If you have a single extinguisher at home, you probably do not need a contract. A refill on time is enough, and our free refill reminder on the homepage can help with that.",
        ],
      },
      {
        heading: "How to start",
        text: [
          "Tell us your type of premises and roughly how many extinguishers you have. We visit, list every unit with its type, size and condition, and point out anything that is overdue or in the wrong place. You then get a quote based on what is really on your site.",
        ],
      },
    ],
    faqs: [
      {
        q: "Is refilling included in the AMC?",
        a: "Refilling reminders are included. Whether the refill itself is part of the price depends on the plan you choose, and we write this clearly in your quote.",
      },
      {
        q: "Can you maintain extinguishers bought from someone else?",
        a: "Yes. We inspect them first, and tell you if any unit is too old or damaged to keep in service.",
      },
      {
        q: "What is the difference between an AMC and refilling?",
        a: "Refilling replaces what is inside one extinguisher. An AMC looks after all of them through the year, so problems are found before an emergency and not during one.",
      },
    ],
  },
  {
    slug: "hydro-pressure-testing-ranchi",
    name: "Hydro Pressure Testing",
    formOption: "Hydro Pressure Testing",
    title: "Fire Extinguisher Hydro Testing in Ranchi | Mahalaxmi Services",
    description:
      "Hydro pressure testing (HPT) of fire extinguisher cylinders in Ranchi as per IS standards, with test records for audits. Ask us if your cylinders are due.",
    heading: "Hydro Pressure Testing",
    intro:
      "A fire extinguisher is a pressure vessel. Hydro pressure testing, also called hydrostatic testing or HPT, confirms that the cylinder is still strong enough to be filled and used safely.",
    sections: [
      {
        heading: "What happens in the test",
        text: [
          "The extinguisher is emptied and the cylinder is filled with water. The water is then pressurised above the normal working pressure and held there while we look for leaks, bulging or any drop in pressure.",
          "Water is used because it hardly compresses. If a weak cylinder gives way, it leaks instead of bursting. A cylinder that passes is dried fully before it is refilled. One that fails must be taken out of service.",
        ],
      },
      {
        heading: "When is a test needed?",
        list: [
          "When the interval in the IS standard is reached",
          "When the cylinder shows rust or pitting",
          "When it has a dent or has been dropped",
          "When it has been exposed to fire or high heat",
          "When the last test date is not known",
        ],
      },
      {
        heading: "Why it should not be skipped",
        text: [
          "Refilling replaces the powder or gas, but it says nothing about the metal around it. Rust can start on the inside, where nobody sees it. Auditors also look for the test date, so an overdue cylinder can hold up your paperwork.",
        ],
      },
    ],
    faqs: [
      {
        q: "How often is hydro testing required?",
        a: "The interval is set by IS standards and depends on the type of extinguisher. It is less often than refilling. Tell us the type and the last test date on the cylinder, and we will tell you when it is due.",
      },
      {
        q: "Where do I find the last test date?",
        a: "It is normally marked on the cylinder or written on the service tag. If you cannot find it, send us a photo on WhatsApp and we will help.",
      },
      {
        q: "Can testing and refilling be done together?",
        a: "Yes, and it is the sensible time to do it, because the extinguisher has to be emptied for the test anyway.",
      },
    ],
  },
  {
    slug: "fire-extinguisher-dealer-ranchi",
    name: "Fire Extinguisher Sales",
    formOption: "New Fire Extinguisher Purchase",
    title: "Fire Extinguisher Dealer in Ranchi | Mahalaxmi Services",
    description:
      "Buy ISI-marked fire extinguishers in Ranchi: ABC powder, CO₂, foam, water, clean agent and modular types from 1 kg to 75 kg. Free site visit and advice.",
    heading: "Fire Extinguisher Dealer",
    intro:
      "Mahalaxmi Services is an authorised fire extinguisher dealer. We supply ISI-marked extinguishers from 1 kg portable units to 75 kg trolley-mounted ones, and help you pick the type that suits your premises.",
    sections: [
      {
        heading: "Which type is right for you?",
        list: [
          "Homes, shops and offices: ABC dry powder",
          "Server rooms and electrical panels: CO₂ or clean agent",
          "Petrol, diesel and oil storage: mechanical foam",
          "Wood, paper and cloth: water type",
          "Kitchens and closed electrical rooms: modular",
          "Factories and warehouses: a mix, plus trolley units",
        ],
      },
      {
        heading: "The type matters more than the size",
        text: [
          "The wrong extinguisher can make a fire worse. Water must never be used on live electrical equipment or burning oil, for example. ABC powder handles most situations, but it leaves a fine dust that can harm computers and machines, which is why CO₂ or clean agent is the better choice around them.",
        ],
      },
      {
        heading: "What to check before you buy",
        text: [
          "Look for the ISI mark, the date of manufacture, a gauge needle in the green zone (CO₂ units have no gauge) and an unbroken seal. Also ask who will refill and service it later. We supply, install and maintain the extinguishers, so you have one number to call.",
        ],
      },
    ],
    faqs: [
      {
        q: "Which fire extinguisher is best for a home or shop?",
        a: "An ABC dry powder extinguisher suits most homes and shops, because it works on solid, liquid and electrical fires. The right size depends on the space, and we can advise you by phone.",
      },
      {
        q: "How many extinguishers do I need?",
        a: "It depends on the floor area, the layout and what is stored there. We can visit your premises free of charge and recommend a number.",
      },
      {
        q: "Do you supply in bulk?",
        a: "Yes. We supply single pieces for homes as well as complete setups for offices, schools, hospitals and factories.",
      },
    ],
  },
  {
    slug: "fire-extinguisher-installation-ranchi",
    name: "Fire Extinguisher Installation",
    formOption: "Installation",
    title: "Fire Extinguisher Installation in Ranchi | Mahalaxmi Services",
    description:
      "Fire extinguisher installation in Ranchi with proper mounting, signage and placement for homes, offices, schools and factories. Book a free site visit.",
    heading: "Fire Extinguisher Installation",
    intro:
      "An extinguisher only helps if people can find it and reach it in seconds. We choose the right places, mount each unit firmly and put up clear signs, following fire department guidelines.",
    sections: [
      {
        heading: "What we do on site",
        list: [
          "Walk through the premises and note the fire risks",
          "Match the extinguisher type to each area",
          "Mount units on brackets at a reachable height",
          "Put up signs that can be seen from a distance",
          "Fix a service tag with the next due date",
          "Show your staff or family how to use them",
        ],
      },
      {
        heading: "Where extinguishers should go",
        text: [
          "Good spots are along the way out: near exits, in corridors and by staircases. That way you move towards safety as you reach for one. Units should also be close to a particular risk, such as an electrical panel or a kitchen, but not so close that a fire would block them.",
        ],
      },
      {
        heading: "Common mistakes we fix",
        list: [
          "Extinguishers hidden behind doors or furniture",
          "Units kept on the floor, where they get knocked over",
          "A water type placed beside electrical equipment",
          "No sign above the extinguisher",
          "One unit expected to cover a whole floor",
          "Everything locked in a store room",
        ],
      },
    ],
    faqs: [
      {
        q: "Can you install extinguishers I already have?",
        a: "Yes. We check their condition and type first, then mount them in the right places with signs.",
      },
      {
        q: "Do you help with a Fire NOC?",
        a: "Yes. We carry out a fire safety audit and support you with the documentation needed to apply. The NOC itself is issued by the fire department.",
      },
      {
        q: "Will you train our staff?",
        a: "Yes. We offer fire safety training with live demonstrations and mock drills for staff, students and residents.",
      },
    ],
  },
];

export const serviceHref = (s: Service) => `/services/${s.slug}`;
