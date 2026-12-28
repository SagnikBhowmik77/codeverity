// Makes up rows of test data in the browser. The same seed gives the same rows again.
import type { SampleField, SampleKind, SampleSet } from './third';

export const KIND_NAMES: Record<SampleKind, string> = {
  id: 'Number that counts up', uuid: 'UUID', name: 'Full name', firstName: 'First name', email: 'Email address', phone: 'Phone number', city: 'City', state: 'State', pincode: 'PIN code', address: 'Address', company: 'Company', product: 'Product',
  word: 'Word', sentence: 'Sentence', integer: 'Whole number', decimal: 'Decimal number', rupees: 'Amount in ₹', boolean: 'Yes or no', date: 'Date', datetime: 'Date and time', time: 'Time', choice: 'One of a list', url: 'Web address',
};
export type Value = string | number | boolean | null;
export type Row = Record<string, Value>;

// Names from many parts of India, some of them a single word, because real names are not all alike.
const FIRST = 'Aarav Aditi Ananya Arjun Bhavna Debjani Farhan Gurpreet Harini Imran Ishaan Jyoti Kavya Lakshmi Manish Meera Mohammed Nandini Nikhil Pooja Priya Rahul Ravi Riya Rohan Sagar Sana Shreya Sneha Subrata Tanvi Thomas Vikram Yash Zoya Chidambaram'.split(' ');
const LAST = 'Sharma Iyer Banerjee Khan Singh Patel Reddy Das Nair Fernandes Kulkarni Ghosh Mehta Verma Rao Chatterjee Pillai Kaur Joshi Mukherjee D’Souza Hegde Yadav Bose'.split(' ');
const PLACES: [city: string, state: string, pin: string][] = [['Kolkata', 'West Bengal', '7000'], ['Mumbai', 'Maharashtra', '4000'], ['Pune', 'Maharashtra', '4110'], ['Bengaluru', 'Karnataka', '5600'], ['Chennai', 'Tamil Nadu', '6000'], ['Hyderabad', 'Telangana', '5000'], ['New Delhi', 'Delhi', '1100'], ['Jaipur', 'Rajasthan', '3020'], ['Kochi', 'Kerala', '6820'], ['Lucknow', 'Uttar Pradesh', '2260'], ['Guwahati', 'Assam', '7810'], ['Bhubaneswar', 'Odisha', '7510']];
const STREETS = ['MG Road', 'Station Road', 'Park Street', 'Gandhi Nagar', 'Lake View Road', 'Nehru Marg', 'Temple Street', 'College Road'];
const COMPANIES = ['Sunrise Traders', 'Blue Lotus Foods', 'Himalaya Prints', 'Ganga Textiles', 'Coastal Spices', 'Metro Cycles', 'Bright Tutors', 'Green Leaf Farms'];
const PRODUCTS = ['Steel water bottle', 'Cotton kurta', 'Notebook, 200 pages', 'LED desk lamp', 'Basmati rice, 5 kg', 'Bluetooth speaker', 'Pressure cooker', 'School bag', 'Yoga mat', 'Umbrella'];
const WORDS = 'river lamp garden signal bridge paper cloud market window copper forest ticket harbour engine sugar mirror'.split(' ');
const SENTENCES = ['The parcel arrived a day late.', 'Please call before you come.', 'It works, but the screen flickers.', 'Paid in cash.', 'She asked for a smaller size.', 'दरवाज़े पर छोड़ दें।', 'দুপুরের পরে আসবেন।', 'Two of these, please, and one without sugar.'];

// A small generator of numbers that look random (mulberry32).
export function randomFrom(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY = 86_400_000;
const BASE = Date.UTC(2026, 0, 1);
export function makeRows(fields: SampleField[], count: number, seed: number): Row[] {
  const next = randomFrom(seed);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(next() * list.length)];
  const between = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const digits = (n: number) => Array.from({ length: n }, () => between(0, 9)).join('');
  return Array.from({ length: count }, (_, i) => {
    // One person and one place for each row, so that the name fits the address of the email.
    const first = pick(FIRST);
    const last = next() < 0.12 ? '' : pick(LAST);
    const [city, state, area] = pick(PLACES);
    const pin = `${area}${between(10, 99)}`;
    const at = new Date(BASE + between(0, 364) * DAY + between(0, DAY / 1000 - 1) * 1000);
    const range = (f: SampleField, min: number, max: number) => (f.max > f.min ? [f.min, f.max] : [min, max]);
    const make = (f: SampleField): Value => {
      switch (f.kind) {
        case 'id': return i + 1;
        case 'uuid': { const h = Array.from({ length: 32 }, () => between(0, 15).toString(16)); h[12] = '4'; h[16] = pick(['8', '9', 'a', 'b']); return h.join('').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5'); }
        case 'name': return [first, last].filter(Boolean).join(' ');
        case 'firstName': return first;
        case 'email': return `${[first, last].filter(Boolean).join('.').toLowerCase().replace(/[^a-z.]/g, '')}${i + 1}@example.com`;
        // Mobile numbers in India start with 6 to 9, so this one never reaches a real phone.
        case 'phone': return `+91 55555 ${digits(5)}`;
        case 'city': return city;
        case 'state': return state;
        case 'pincode': return pin;
        case 'address': return `${between(1, 240)}, ${pick(STREETS)}, ${city} ${pin}`;
        case 'company': return pick(COMPANIES);
        case 'product': return pick(PRODUCTS);
        case 'word': return pick(WORDS);
        case 'sentence': return pick(SENTENCES);
        case 'integer': { const [a, b] = range(f, 0, 100); return between(Math.ceil(a), Math.max(Math.ceil(a), Math.floor(b))); }
        case 'decimal': { const [a, b] = range(f, 0, 100); return Math.round((a + next() * (b - a)) * 100) / 100; }
        case 'rupees': { const [a, b] = range(f, 49, 250_000); return Math.round((a + next() ** 3 * (b - a)) * 100) / 100; }
        case 'boolean': return next() < 0.5;
        case 'date': return at.toISOString().slice(0, 10);
        case 'datetime': return at.toISOString().replace('.000', '');
        case 'time': return at.toISOString().slice(11, 16);
        case 'choice': return f.choices.length ? pick(f.choices) : pick(WORDS);
        case 'url': return `https://example.com/${pick(WORDS)}/${i + 1}`;
      }
    };
    return Object.fromEntries(fields.map((f) => [f.name, f.optional && next() < 0.15 ? null : make(f)]));
  });
}

// ── taking them along ───────────────────────────────────────────────────────
const cell = (v: Value) => {
  // A text that starts like a formula would be run by a spreadsheet.
  const s = v === null ? '' : typeof v === 'string' && /^[=+\-@\t\r]/.test(v) && !/^\+?[\d ]+$/.test(v) ? `'${v}` : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;
const literal = (v: Value) => (v === null ? 'NULL' : typeof v === 'string' ? `'${v.replaceAll("'", "''")}'` : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v));
export const FORMATS = {
  json: { label: 'JSON', write: (_: SampleSet, rows: Row[]) => `${JSON.stringify(rows, null, 2)}\n` },
  csv: { label: 'CSV', write: (s: SampleSet, rows: Row[]) => `\uFEFF${[s.fields.map((f) => cell(f.name)), ...rows.map((r) => s.fields.map((f) => cell(r[f.name])))].map((l) => l.join(',')).join('\r\n')}\r\n` },
  sql: { label: 'SQL', write: (s: SampleSet, rows: Row[]) => `INSERT INTO ${quoted(s.name.replace(/\s+/g, '_'))} (${s.fields.map((f) => quoted(f.name)).join(', ')}) VALUES\n${rows.map((r) => `  (${s.fields.map((f) => literal(r[f.name])).join(', ')})`).join(',\n')};\n` },
} as const;
export type Format = keyof typeof FORMATS;
