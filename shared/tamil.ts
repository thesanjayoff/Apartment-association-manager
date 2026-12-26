/**
 * Tamil Unicode & Tanglish Transliteration Search Utility
 * -------------------------------------------------------
 * Allows searching Tamil records using Tamil script, English words,
 * or phonetic Tanglish (e.g., "thanni" -> தண்ணீர், "lift" -> மின்தூக்கி,
 * "kanakku" -> கணக்கு, "paramaarippu" -> பராமரிப்பு).
 */

const TAMIL_CONCEPTS: Array<{ tamil: string[]; english: string[]; tanglish: string[] }> = [
  { tamil: ['தண்ணீர்', 'குடிநீர்', 'நீர்', 'டேங்கர்', 'குழாய்'], english: ['water', 'tanker', 'tap', 'pipe', 'leak'], tanglish: ['thanni', 'tanni', 'kudineer', 'neer', 'kuzhai', 'kulai', 'watercut'] },
  { tamil: ['மின்சாரம்', 'மின்', 'கரண்ட்', 'மின்னாக்கி'], english: ['power', 'electricity', 'generator', 'eb', 'light'], tanglish: ['minsaram', 'min', 'current', 'karant', 'minnaakki', 'vilakku'] },
  { tamil: ['மின்தூக்கி', 'தூக்கி', 'லிஃப்ட்'], english: ['lift', 'elevator', 'amc'], tanglish: ['minthuukki', 'thookki', 'liftu', 'lift'] },
  { tamil: ['பராமரிப்பு', 'கட்டணம்', 'நிலுவை', 'வசூல்'], english: ['maintenance', 'dues', 'bill', 'collection', 'fee'], tanglish: ['paramaarippu', 'paramarippu', 'kattanam', 'niluvai', 'vasool', 'baki'] },
  { tamil: ['ரசீது', 'பணம்', 'வரவு', 'செலவு', 'கணக்கு'], english: ['receipt', 'payment', 'income', 'expense', 'ledger', 'account'], tanglish: ['rasheedhu', 'rasidhu', 'panam', 'varavu', 'selavu', 'kanakku', 'khata'] },
  { tamil: ['அறிவிப்பு', 'செய்தி', 'அவசரம்'], english: ['notice', 'announcement', 'urgent', 'emergency'], tanglish: ['arivippu', 'seithi', 'avasaram', 'mukkiyam'] },
  { tamil: ['புகார்', 'பிரச்சனை', 'பழுது'], english: ['complaint', 'issue', 'repair', 'fix', 'damage'], tanglish: ['pugaar', 'pugar', 'prachinai', 'pazhuthu', 'paluthu'] },
  { tamil: ['கூட்டம்', 'முடிவு', 'தீர்மானம்'], english: ['meeting', 'agm', 'minutes', 'decision', 'resolution'], tanglish: ['koottam', 'kuttam', 'mudivu', 'theermanam'] },
  { tamil: ['பாதுகாப்பு', 'காவல்', 'வாட்ச்மேன்'], english: ['security', 'guard', 'watchman', 'gate'], tanglish: ['paathukaappu', 'pathukappu', 'kaaval', 'kaval'] },
  { tamil: ['தூய்மை', 'சுத்தம்', 'குப்பை'], english: ['housekeeping', 'cleaning', 'garbage', 'waste'], tanglish: ['thooymai', 'sutham', 'kuppai'] },
  { tamil: ['வாகனம்', 'பார்க்கிங்', 'கார்', 'பைக்'], english: ['parking', 'vehicle', 'car', 'bike'], tanglish: ['vaaganam', 'vandi', 'parking', 'gaadi'] },
  { tamil: ['தோட்டம்', 'மரம்'], english: ['garden', 'landscape', 'tree'], tanglish: ['thottam', 'maram', 'poo'] },
  { tamil: ['சத்தம்', 'தொல்லை', 'நாய்', 'செல்லப்பிராணி'], english: ['noise', 'disturbance', 'pets', 'dog', 'cat'], tanglish: ['satham', 'thollai', 'naai', 'poocha'] },
  { tamil: ['மண்டபம்', 'அரங்கம்', 'முன்பதிவு'], english: ['hall', 'clubhouse', 'booking', 'terrace', 'room'], tanglish: ['mandapam', 'arangam', 'munpathivu', 'party'] },
  { tamil: ['வீடு', 'தளம்', 'குடியிருப்பாளர்', 'உரிமையாளர்', 'வாடகை'], english: ['flat', 'block', 'resident', 'owner', 'tenant'], tanglish: ['veedu', 'vidu', 'thalam', 'vaadagai', 'vadagai', 'urimaiyalar'] },
  { tamil: ['தணிக்கை', 'சட்டம்', 'விதி'], english: ['audit', 'auditor', 'bylaw', 'rule', 'tax', 'gst', 'tds'], tanglish: ['thanikkai', 'sattam', 'vidhi', 'vidhigal'] },
];

const CHAR_MAP: Record<string, string> = {
  'அ': 'a', 'ஆ': 'aa', 'இ': 'i', 'ஈ': 'ee', 'உ': 'u', 'ஊ': 'oo',
  'எ': 'e', 'ஏ': 'ae', 'ஐ': 'ai', 'ஒ': 'o', 'ஓ': 'oa', 'ஔ': 'au',
  'க': 'k', 'ங': 'ng', 'ச': 'ch', 'ஞ': 'nj', 'ட': 't', 'ண': 'n',
  'த': 'th', 'ந': 'n', 'ப': 'p', 'ம': 'm', 'ய': 'y', 'ர': 'r',
  'ல': 'l', 'வ': 'v', 'ழ': 'zh', 'ள': 'l', 'ற': 'r', 'ன': 'n',
  'ஜ': 'j', 'ஷ': 'sh', 'ஸ': 's', 'ஹ': 'h',
  'ா': 'a', 'ி': 'i', 'ீ': 'i', 'ு': 'u', 'ூ': 'u',
  'ெ': 'e', 'ே': 'e', 'ை': 'ai', 'ொ': 'o', 'ோ': 'o', 'ௌ': 'au',
  '்': '',
};

/**
 * Simple phonetic Tamil -> Latin transliterator for cross-script matching.
 */
export function transliterateTamilToLatin(input: string): string {
  const nfc = input.normalize('NFC');
  let out = '';
  for (const ch of nfc) {
    out += CHAR_MAP[ch] ?? ch;
  }
  return out.toLowerCase();
}

/**
 * Normalizes phonetic spellings so "thanni", "tanni", "danni" collapse neatly.
 */
export function normalizePhonetic(input: string): string {
  return transliterateTamilToLatin(input)
    .toLowerCase()
    .replace(/ph/g, 'f')
    .replace(/bh/g, 'b')
    .replace(/dh/g, 't')
    .replace(/th/g, 't')
    .replace(/zh/g, 'l')
    .replace(/sh/g, 's')
    .replace(/ch/g, 's')
    .replace(/aa+/g, 'a')
    .replace(/ee+/g, 'i')
    .replace(/oo+/g, 'u')
    .replace(/uu+/g, 'u')
    .replace(/([a-z])\1+/g, '$1')
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim();
}

/**
 * Returns true if `query` matches `haystack` directly, via Tamil transliteration,
 * or via bilingual synonym/concept expansion.
 */
export function bilingualSearchMatch(haystack: string, query: string): boolean {
  const q = query.trim().toLowerCase().normalize('NFC');
  if (!q) return true;
  const h = haystack.toLowerCase().normalize('NFC');
  if (h.includes(q)) return true;

  const hNorm = normalizePhonetic(h);
  const qNorm = normalizePhonetic(q);
  if (qNorm && hNorm.includes(qNorm)) return true;

  // Concept expansion: if query matches any Tamil/English/Tanglish term in a concept group,
  // check whether haystack contains any sibling term.
  for (const concept of TAMIL_CONCEPTS) {
    const allTerms = [...concept.tamil, ...concept.english, ...concept.tanglish];
    const queryHits = allTerms.some((t) => q.includes(t.toLowerCase()) || (qNorm && qNorm.includes(normalizePhonetic(t))));
    if (queryHits) {
      const hayHits = allTerms.some((t) => h.includes(t.toLowerCase()) || hNorm.includes(normalizePhonetic(t)));
      if (hayHits) return true;
    }
  }
  return false;
}
