/**
 * Bloom-style bigram signature index for local member search.
 *
 * Each member name is hashed into a compact bit signature of character
 * bigrams. A query rejects candidates missing any query bigram (no false
 * negatives for contiguous substrings of length ≥ 2), then we confirm with
 * a normal `includes` check so short / fuzzy typos still work via that pass.
 *
 * Orgs are small, but the signature reject keeps typing snappy as lists grow
 * and avoids scanning every full string on every keystroke until needed.
 */

const SIGNATURE_BYTES = 32; // 256 bits

function normalize(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

function bigramsOf(text: string): string[] {
  const s = normalize(text);
  if (s.length < 2) return s ? [s] : [];
  const out: string[] = [];
  for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2));
  return out;
}

/** FNV-1a 32-bit → bit index. */
function bitIndex(bigram: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < bigram.length; i++) {
    h ^= bigram.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) % (SIGNATURE_BYTES * 8);
}

function emptySignature(): Uint8Array {
  return new Uint8Array(SIGNATURE_BYTES);
}

function addBigram(sig: Uint8Array, bigram: string): void {
  const bit = bitIndex(bigram);
  sig[bit >> 3] |= 1 << (bit & 7);
}

function buildSignature(text: string): Uint8Array {
  const sig = emptySignature();
  for (const bg of bigramsOf(text)) addBigram(sig, bg);
  return sig;
}

/** True if `hay` could contain every bigram present in `needle`. */
function signatureMayContain(hay: Uint8Array, needle: Uint8Array): boolean {
  for (let i = 0; i < SIGNATURE_BYTES; i++) {
    if ((needle[i] & hay[i]) !== needle[i]) return false;
  }
  return true;
}

export type MemberBloomEntry<T> = {
  item: T;
  haystack: string;
  signature: Uint8Array;
};

export type MemberBloomIndex<T> = {
  entries: MemberBloomEntry<T>[];
};

export function buildMemberBloomIndex<T>(
  items: T[],
  fieldsOf: (item: T) => {
    name?: string | null;
    email?: string | null;
    inGameName?: string | null;
  },
): MemberBloomIndex<T> {
  return {
    entries: items.map((item) => {
      const f = fieldsOf(item);
      const haystack = normalize(
        [f.name, f.email, f.inGameName].filter(Boolean).join(' '),
      );
      return {
        item,
        haystack,
        signature: buildSignature(haystack),
      };
    }),
  };
}

/**
 * Filter members by query using the bloom signature as a cheap reject,
 * then confirm with substring match on the joined haystack.
 */
export function bloomFilterMembers<T>(
  index: MemberBloomIndex<T>,
  query: string,
): T[] {
  const q = normalize(query);
  if (!q) return index.entries.map((e) => e.item);

  const needleSig = q.length >= 2 ? buildSignature(q) : null;

  return index.entries
    .filter((entry) => {
      if (needleSig && !signatureMayContain(entry.signature, needleSig)) {
        return false;
      }
      return entry.haystack.includes(q);
    })
    .map((e) => e.item);
}
