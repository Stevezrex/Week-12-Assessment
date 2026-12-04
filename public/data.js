// Week 12 content. This is the only file that holds week specific text.
// Server side limits and lists live in netlify/lib/schema.mjs. A test keeps the two in step.

export const DATA = {
  week: 12,
  title: 'Research and recommendation summary, Lagos to Abuja',
  minutes: null,
  marking: 'rubric',
  attempts: 3,

  request: {
    subject: 'Travel to Abuja, Tuesday 12 January',
    from: 'Mrs Ngozi Eze, Operations Manager, Bright Harvest Foods, Lagos',
    sent: 'Monday 4 January 2027',
    paragraphs: [
      'Four of my staff must be at a client meeting in the Abuja Central Business District at 9:00 am on Tuesday 12 January 2027. The company will not pay for a hotel night. The approved budget is ₦600,000 for the four. Each traveller carries one bag.',
      'Please send me a half page recommendation summary on three ways to travel from Lagos: a morning flight, a premium coach and a hired car with a driver. Open with your recommendation. Then give the reason, what could go wrong, what is still open and what I must do next. This is for my decision.',
      'Work only from the material in Sources, collected on Sunday 3 January. If a fact is missing, tell me. Do not guess.'
    ],
    factsHeading: 'Details:',
    facts: [
      'The budget covers the journey to Abuja only. I will book the return separately.',
      'After landing, it takes 30 minutes to leave the airport.',
      'The drive from the airport to the venue is about 45 minutes.',
      'The coach park is about 30 minutes from the venue.',
      'The hired car goes to the door.',
      'I will decide on Friday 8 January.'
    ]
  },

  // Six sources. Each item shows title, site, date shown and the first line of the page.
  sources: [
    {
      id: 'S1', kind: 'page',
      title: 'Lagos to Abuja, Tuesday 12 January, from ₦148,000',
      site: 'Kestrel Air',
      date: 'Updated 3 January 2027',
      heading: 'Kestrel Air',
      lines: [
        'Lagos (LOS) to Abuja (ABV). Tuesday 12 January 2027.',
        'Departs 6:30 am. Arrives 7:45 am.',
        'Economy fare ₦148,000 per person, one way, taxes included.',
        'One checked bag up to 20 kg is free.',
        'Fares change as seats sell.'
      ],
      chrome: { nav: ['Book', 'Manage booking', 'Help'], footer: ['Terms and conditions', 'Contact us'], showDate: true }
    },
    {
      id: 'S2', kind: 'page',
      title: 'Lagos to Abuja coach tickets from ₦48,500',
      site: 'RoadFare',
      date: 'No date shown',
      heading: 'RoadFare',
      lines: [
        'We list coach fares from many operators and send you to the operator to book.',
        'Lagos to Abuja with Sahel Coaches.',
        'From ₦48,500 per seat.',
        'Journey time about 8 hours.',
        'Daily departures.',
        'Operators set their own fares.'
      ],
      chrome: { nav: ['Coaches', 'Help'], search: 'Search coach tickets', button: 'View at operator', footer: ['About RoadFare'] }
    },
    {
      id: 'S3', kind: 'page',
      title: 'Premium coach, Lagos to Abuja',
      site: 'Sahel Coaches',
      date: 'Updated 2 January 2027',
      heading: 'Sahel Coaches',
      lines: [
        'Premium coach, Lagos terminal to Abuja terminal.',
        'Departs 8:00 pm daily.',
        'Fare ₦52,000 per seat.',
        'Journey time 10 to 12 hours, depending on traffic.',
        'Air conditioned seats.',
        'Fare valid for travel until 31 January 2027.'
      ],
      chrome: { nav: ['Routes', 'Contact'], footer: [], showDate: true }
    },
    {
      id: 'S4', kind: 'chat',
      title: 'Forwarded message: Lagos Abuja flights ₦95,000 this week',
      site: 'WhatsApp message',
      date: 'No date shown',
      heading: 'Forwarded message',
      lines: [
        'Forwarded many times.',
        'Lagos to Abuja flights now ₦95,000 this week only.',
        'Book fast.',
        'Call 0800 000 0000.'
      ],
      chrome: { footer: [] }
    },
    {
      id: 'S5', kind: 'photo',
      title: 'Photo of a printed fare list',
      site: 'Photo',
      date: 'Effective 1 March 2025',
      heading: 'Sahel Coaches fare list',
      lines: [
        'Effective 1 March 2025.',
        'Lagos to Abuja.',
        'Executive coach ₦38,000.',
        'Standard coach ₦30,000.',
        'Departs 7:00 pm.',
        'Fares may change without notice.'
      ],
      chrome: { footer: [] }
    },
    {
      id: 'S6', kind: 'page',
      title: 'Quote RW 0107, car with driver, Lagos to Abuja',
      site: 'Ridgeway Chauffeur Services',
      date: '2 January 2027',
      heading: 'Ridgeway Chauffeur Services',
      lines: [
        'Quote RW 0107 for Bright Harvest Foods.',
        'Lagos to Abuja, one way.',
        'Monday 11 January 2027, pickup 8:00 pm.',
        'Seven seat SUV with driver.',
        'Four passengers and four medium bags.',
        'Journey time about 10 hours.',
        'Car hire, 2 days at ₦130,000: ₦260,000.',
        'Fuel: ₦110,000.',
        'Driver allowance: ₦15,000.',
        'Total: ₦385,000.',
        'The return trip is not included.',
        'This quote is valid for 7 days from 2 January 2027.',
        'Signed: T. Balogun, Bookings Manager.'
      ],
      chrome: { footer: [] }
    }
  ],

  // Log fields. Each list is a setting on the record, so the labels name the setting.
  log: {
    heading: 'Research log',
    empty: 'Sources you open are listed here.',
    fields: {
      publisher: 'Publisher',
      date: 'Date shown',
      type: 'Source type',
      status: 'Status',
      decision: 'Decision'
    },
    unset: 'Not set',
    types: ['Primary', 'Secondary', 'Tertiary', 'Cannot tell'],
    statuses: ['Confirmed', 'Open'],
    decisions: ['Use', 'Use with qualification', 'Exclude'],
    noDate: 'No date shown',
    minComplete: 3
  },

  people: {
    manager: { name: 'Mrs Ngozi Eze', role: 'Operations Manager', initials: 'NE' },
    travellersHeading: 'Travellers',
    travellers: [
      { name: 'Tunde Adeyemi', role: 'Regional Sales Manager', initials: 'TA', tone: 'green' },
      { name: 'Amina Bello', role: 'Quality Assurance Lead', initials: 'AB', tone: 'teal' },
      { name: 'Chinedu Okafor', role: 'Procurement Officer', initials: 'CO', tone: 'clay' },
      { name: 'Efe Ogbemudia', role: 'Finance Officer', initials: 'EO', tone: 'bronze' }
    ]
  },

  options: [
    { key: 'flight', label: 'Morning flight' },
    { key: 'coach', label: 'Premium coach' },
    { key: 'car', label: 'Hired car with a driver' }
  ],

  trust: {
    heading: 'Source relied on, by option',
    sourceLabel: 'Source relied on',
    reasonLabel: 'Reason',
    noSources: 'No sources opened',
    reasonLimit: 40
  },

  compare: {
    heading: 'Option comparison',
    notFound: 'Not found',
    rows: [
      { key: 'price', label: 'Price per person' },
      { key: 'total', label: 'Total for four' },
      { key: 'transfer', label: 'Transfer cost' },
      { key: 'arrival', label: 'Arrival at the venue' },
      { key: 'luggage', label: 'Luggage' },
      { key: 'source', label: 'Source' }
    ],
    cellMax: 80
  },

  summary: {
    header: 'For decision',
    toLabel: 'To',
    toName: 'Mrs Ngozi Eze',
    fromLabel: 'From',
    recommendation: { label: 'Recommendation and reason', limit: 100 },
    risk: { label: 'Main risk', limit: 40 },
    openItems: { label: 'Open items', limit: 40 },
    nextLabel: 'Next step',
    next: [
      { key: 'nextOwner', label: 'Owner' },
      { key: 'nextVerb', label: 'Action' },
      { key: 'nextOutput', label: 'Output' },
      { key: 'nextDeadline', label: 'Deadline' }
    ],
    nextMax: 100
  },

  sourcesHeading: 'Sources',
  sourcesNote: (n) => `${n} items collected on Sunday 3 January`,
  sourcesEmpty: 'Select an item to read it.',
  loginHeading: 'Log in',
  loginNote: 'Use the same name and email each time.',
  endText: 'Your work is submitted.'
};
