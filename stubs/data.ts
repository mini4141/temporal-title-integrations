// Synthetic answers derived from the parcel number, so the same parcel always gets the same data.
const NAMES = ['Amber Quill', 'Jonas Reed', 'Mira Holt', 'Teo Lindqvist', 'Priya Anand', 'Sam Okafor', 'Lena Fischer'];
const LENDERS = ['Northgate Savings', 'Blue Mesa Credit Union', 'Old Mill Bank'];

export function facts(parcel: string) {
  let seed = 7;
  for (const c of parcel) seed = (seed * 31 + c.charCodeAt(0)) >>> 0;
  const pick = <T>(list: T[], salt: number) => list[(seed + salt * 13) % list.length] as T;
  return {
    seed,
    owner: pick(NAMES, 1),
    seller: pick(NAMES, 2),
    builder: pick(NAMES, 3),
    lender: pick(LENDERS, 1),
    year: 2008 + (seed % 15),
    month: 1 + (seed % 12),
    day: 1 + (seed % 28),
    /** Parcels that start with BAD get an answer of the wrong shape. */
    broken: parcel.startsWith('BAD'),
  };
}

export const two = (n: number) => String(n).padStart(2, '0');
export const latency = () => new Promise((resolve) => setTimeout(resolve, 300 + Math.random() * 700));
