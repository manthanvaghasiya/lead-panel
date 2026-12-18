import Papa from 'papaparse';
import { buildPersonalizedWhatsAppPitch, normalizeSinglePhoneDigits } from './contactUtils.js';

export const IMPORT_DB_FIELDS = [
  { key: 'name', label: 'Name / Business (Required)', icon: '👤', required: true },
  { key: 'mobile', label: 'Mobile (Required)', icon: '📱', required: true },
  { key: 'ownerName', label: 'Contact / Owner', icon: '🧑‍💼' },
  { key: 'businessType', label: 'Category / Business Type', icon: '🏢' },
  { key: 'city', label: 'City', icon: '🏙️' },
  { key: 'address', label: 'Address', icon: '📍' },
  { key: 'type', label: 'Priority / Type (Hot/Warm/Cold)', icon: '🔥' },
  { key: 'status', label: 'Status', icon: '📊' },
  { key: 'source', label: 'Ask For', icon: '🌐' },
  { key: 'leadOrigin', label: 'Lead Came From', icon: '🧭' },
  { key: 'website', label: 'Website / Website Status', icon: '🔗' },
  { key: 'mapsUrl', label: 'Google Maps URL', icon: '🗺️' },
  { key: 'rating', label: 'Rating (or Combined)', icon: '⭐' },
  { key: 'reviews', label: 'Total Reviews', icon: '💬' },
  { key: 'instagram', label: 'Instagram URL', icon: '📸' },
  { key: 'instagramFollowers', label: 'IG Followers', icon: '👥' },
  { key: 'summary', label: 'Pitch Angle / Summary', icon: '📝' },
  { key: 'whatsappMessage', label: 'WhatsApp Message / URL', icon: '💚' },
  { key: 'emails', label: 'Email', icon: '✉️' },
  { key: 'tags', label: 'Tags', icon: '🏷️' },
];

const GEMINI_SHEET_FALLBACK_HEADERS = [
  '#',
  'Priority',
  'Business Name',
  'Category',
  'City',
  'Contact / Owner',
  'Mobile',
  'WhatsApp',
  'Google Rating & Reviews',
  'IG Followers',
  'Instagram URL',
  'Google Maps URL',
  'Website Status',
  'Status',
  'Cold-Call / Pitch Angle',
];

const HEADER_RULES = {
  name: ['business name', 'company name', 'lead name', 'title', 'name'],
  mobile: ['mobile', 'phone', 'contact number', 'whatsapp number', 'phones'],
  ownerName: ['contact / owner', 'owner name', 'owner', 'contact person'],
  businessType: ['category', 'business type', 'business_type', 'sector', 'niche', 'industry'],
  city: ['city', 'town', 'location'],
  address: ['address', 'complete_address', 'street'],
  type: ['priority', 'lead type', 'type', 'temperature'],
  status: ['status', 'lead status'],
  source: ['ask for', 'source'],
  leadOrigin: ['lead came from', 'lead origin', 'origin', 'channel'],
  website: ['website status', 'website', 'web_site', 'site'],
  mapsUrl: ['google maps url', 'mapsurl', 'maps url', 'maps link', 'gmap', 'link'],
  rating: ['google rating & reviews', 'google rating', 'review_rating', 'rating', 'score'],
  reviews: ['total reviews', 'review_count', 'reviews', 'review count'],
  instagram: ['instagram url', 'instagram', 'ig url', 'ig link'],
  instagramFollowers: ['ig followers', 'instagram followers', 'followers'],
  summary: ['cold-call / pitch angle', 'pitch angle', 'summary', 'pitch', 'notes', 'description', 'descriptions'],
  whatsappMessage: ['whatsapp message', 'wa message', 'whatsapp link', 'whatsapp', 'wa link'],
  emails: ['emails', 'email'],
  tags: ['tags', 'tag'],
};

const HEADER_HINT_REGEX = /\b(business|name|mobile|phone|city|category|status|priority|rating|whatsapp|email|instagram|maps|pitch|owner|title)\b/i;

export function autoMapHeaders(fileHeaders = []) {
  const mapping = {};
  const usedHeaders = new Set();

  // Pass 1: exact normalized match against known header aliases
  for (const field of IMPORT_DB_FIELDS) {
    const aliases = HEADER_RULES[field.key] || [field.key.toLowerCase()];
    for (const alias of aliases) {
      const exactMatch = fileHeaders.find(
        (h) => !usedHeaders.has(h) && String(h).trim().toLowerCase() === alias
      );
      if (exactMatch) {
        mapping[field.key] = exactMatch;
        usedHeaders.add(exactMatch);
        break;
      }
    }
  }

  // Pass 2: substring / heuristic match for unmapped fields
  for (const field of IMPORT_DB_FIELDS) {
    if (mapping[field.key]) continue;
    const aliases = HEADER_RULES[field.key] || [field.key.toLowerCase()];

    const partialMatch = fileHeaders.find((h) => {
      if (usedHeaders.has(h)) return false;
      const hLower = String(h).trim().toLowerCase();
      if (!hLower || hLower === '#') return false;

      // Prevent 'website status' matching 'status' or 'ig followers' matching 'instagram'
      if (field.key === 'status' && hLower.includes('website')) return false;
      if (field.key === 'instagram' && hLower.includes('follower')) return false;
      if (field.key === 'mapsUrl' && (hLower.includes('instagram') || hLower.includes('whatsapp'))) return false;

      return aliases.some((alias) => hLower.includes(alias));
    });

    if (partialMatch) {
      mapping[field.key] = partialMatch;
      usedHeaders.add(partialMatch);
    }
  }

  return mapping;
}

export function detectGeminiDailySheet(fileHeaders = []) {
  const joined = fileHeaders.map((h) => String(h).toLowerCase()).join(' | ');
  const signals = ['pitch angle', 'ig followers', 'website status', 'google rating', 'cold-call', 'priority'];
  const matches = signals.filter((s) => joined.includes(s)).length;
  return matches >= 2;
}

function splitMarkdownRow(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((c) => c.trim());
}

export function parsePastedTableText(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return { headers: [], rows: [] };

  // 1. JSON array support
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === 'object') {
        const headers = [...new Set(parsed.flatMap((row) => Object.keys(row || {})))];
        return { headers, rows: parsed };
      }
    } catch {
      // Fall through to tabular parsing
    }
  }

  // 2. Markdown pipe table support
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const pipeLines = lines.filter((l) => (l.match(/\|/g) || []).length >= 2);
  if (pipeLines.length >= 2 && pipeLines.length >= lines.length * 0.7) {
    const cleanLines = pipeLines.filter((l) => !/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(l.trim()));
    if (cleanLines.length >= 2) {
      const firstCells = splitMarkdownRow(cleanLines[0]);
      const hasHeaderRow = firstCells.some((c) => HEADER_HINT_REGEX.test(c));
      const headers = hasHeaderRow
        ? firstCells.map((h, i) => h || `Column ${i + 1}`)
        : (firstCells.length === 15 ? GEMINI_SHEET_FALLBACK_HEADERS : firstCells.map((_, i) => `Column ${i + 1}`));
      const dataLines = hasHeaderRow ? cleanLines.slice(1) : cleanLines;

      const rows = dataLines.map((line) => {
        const cells = splitMarkdownRow(line);
        const obj = {};
        headers.forEach((h, idx) => {
          obj[h] = cells[idx] ?? '';
        });
        return obj;
      });
      return { headers, rows };
    }
  }

  // 3. TSV / CSV pasted from Google Sheets / Excel
  const parsedRaw = Papa.parse(trimmed, {
    header: false,
    skipEmptyLines: 'greedy',
  });

  const matrix = (parsedRaw.data || []).filter((row) => Array.isArray(row) && row.some((c) => String(c || '').trim()));
  if (matrix.length === 0) return { headers: [], rows: [] };

  const firstRow = matrix[0].map((c) => String(c ?? '').trim());
  const firstRowJoined = firstRow.join(' ');
  const looksLikeHeader = firstRow.some((cell) => HEADER_HINT_REGEX.test(cell)) && !/\+91\s*\d{4,}/.test(firstRowJoined);

  let headers;
  let dataMatrix;

  if (looksLikeHeader) {
    const seen = new Map();
    headers = firstRow.map((cell, idx) => {
      const base = cell || `Column ${idx + 1}`;
      const count = seen.get(base) || 0;
      seen.set(base, count + 1);
      return count > 0 ? `${base} (${count + 1})` : base;
    });
    dataMatrix = matrix.slice(1);
  } else if (firstRow.length === 15 && (/^\d+$/.test(firstRow[0]) || /top priority|high|warm|hot/i.test(firstRow[1] || ''))) {
    // User copied rows 1-30 from Gemini Daily Leads Sheet without the header row
    headers = GEMINI_SHEET_FALLBACK_HEADERS;
    dataMatrix = matrix;
  } else if (firstRow.length === 14 && /top priority|high|warm|hot/i.test(firstRow[0] || '')) {
    // User copied columns starting at Priority (without # column)
    headers = GEMINI_SHEET_FALLBACK_HEADERS.slice(1);
    dataMatrix = matrix;
  } else {
    headers = firstRow.map((_, idx) => `Column ${idx + 1}`);
    dataMatrix = matrix;
  }

  const rows = dataMatrix.map((cells) => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = cells[idx] !== undefined && cells[idx] !== null ? String(cells[idx]).trim() : '';
    });
    return obj;
  });

  return { headers, rows };
}

export function parseRatingAndReviews(rawRating, rawReviews) {
  let rating = rawRating !== undefined && rawRating !== null ? String(rawRating).trim() : '';
  let reviews = rawReviews !== undefined && rawReviews !== null ? String(rawReviews).trim() : '';

  if (rating) {
    const combined = rating.match(/(\d+(?:\.\d+)?)\s*(?:★|stars?|\/\s*5)?\s*(?:\(\s*([\d,]+)\s*\))?/i);
    if (combined) {
      rating = combined[1] || rating;
      if (!reviews && combined[2]) {
        reviews = combined[2].replace(/,/g, '');
      }
    }
  }

  if (reviews) {
    const revDigits = reviews.replace(/[^\d]/g, '');
    if (revDigits) reviews = revDigits;
  }

  return { rating, reviews };
}

export function normalizePriorityType(rawType) {
  if (!rawType) return { type: 'Cold', priorityTag: '' };
  const cleaned = String(rawType).trim();
  const lower = cleaned.toLowerCase();

  if (lower === 'top priority' || lower === 'urgent' || lower === 'p1') {
    return { type: 'Hot', priorityTag: 'Top Priority' };
  }
  if (lower === 'high' || lower === 'p2') {
    return { type: 'Warm', priorityTag: 'High Priority' };
  }
  if (lower === 'hot') return { type: 'Hot', priorityTag: '' };
  if (lower === 'warm' || lower === 'medium') return { type: 'Warm', priorityTag: '' };
  if (lower === 'won') return { type: 'Won', priorityTag: '' };
  if (lower === 'lost') return { type: 'Lost', priorityTag: '' };
  return { type: 'Cold', priorityTag: '' };
}

export function normalizeWebsiteField(rawWebsite) {
  const val = rawWebsite !== undefined && rawWebsite !== null ? String(rawWebsite).trim() : '';
  if (!val) return { website: '', websiteTags: [] };

  const lower = val.toLowerCase();
  if (lower === 'none' || lower === 'no' || lower === 'no website' || lower === 'n/a' || lower === 'na' || lower === '-') {
    return { website: '', websiteTags: ['No Website'] };
  }
  if (lower === 'instagram only' || lower === 'ig only') {
    return { website: '', websiteTags: ['Instagram Only'] };
  }
  if (lower === 'wa group only' || lower === 'whatsapp only' || lower === 'wa only') {
    return { website: '', websiteTags: ['WA Group Only'] };
  }
  if (lower === 'yt only' || lower === 'youtube only') {
    return { website: '', websiteTags: ['YT Only'] };
  }
  if (lower.includes('grexa.site') || lower.includes('carshops.app') || lower.includes('linktr.ee')) {
    return { website: val, websiteTags: ['Bio-Link Site'] };
  }
  return { website: val, websiteTags: [] };
}

export function extractWhatsAppMessageValue(rawCell) {
  const val = rawCell !== undefined && rawCell !== null ? String(rawCell).trim() : '';
  if (!val) return '';

  const textParam = val.match(/[?&]text=([^&\s]+)/i);
  if (textParam && textParam[1]) {
    try {
      return decodeURIComponent(textParam[1].replace(/\+/g, ' ')).trim();
    } catch {
      return textParam[1];
    }
  }

  // Google Sheets CSV exports hyperlink labels like 'Open WhatsApp' without the formula URL
  if (/^(open whatsapp|whatsapp|click|wa\.me\/?[\d+]*|n\/a|-)$/i.test(val)) {
    return '';
  }

  return val;
}

export function transformMappedLeadRow(row, mapping, options = {}) {
  if (!row || typeof row !== 'object') return null;

  const getVal = (key) => {
    const col = mapping[key];
    if (!col || row[col] === undefined || row[col] === null) return '';
    return String(row[col]).trim();
  };

  const name = getVal('name');
  const rawMobile = getVal('mobile');
  const cleanDigits = normalizeSinglePhoneDigits(rawMobile);
  if (!name || cleanDigits.length < 5) return null;

  const { type, priorityTag } = normalizePriorityType(getVal('type'));
  const { rating, reviews } = parseRatingAndReviews(getVal('rating'), getVal('reviews'));
  const { website, websiteTags } = normalizeWebsiteField(getVal('website'));

  const mappedTags = getVal('tags')
    ? getVal('tags').split(',').map((t) => t.trim()).filter(Boolean)
    : [];
  const tags = [...new Set([...mappedTags, priorityTag, ...websiteTags].filter(Boolean))].slice(0, 10);

  const summary = getVal('summary');
  const ownerName = getVal('ownerName');
  const businessType = getVal('businessType');
  const city = getVal('city');
  const instagram = getVal('instagram');
  const instagramFollowers = getVal('instagramFollowers');
  const leadOrigin = getVal('leadOrigin') || options.defaultLeadOrigin || '';
  const source = getVal('source') || options.defaultSource || 'Website';
  const status = getVal('status') || options.defaultStatus || 'Pending';

  let whatsappMessage = extractWhatsAppMessageValue(getVal('whatsappMessage'));
  if (!whatsappMessage && options.autoGenerateWhatsAppPitch) {
    whatsappMessage = buildPersonalizedWhatsAppPitch({
      name,
      ownerName,
      businessType,
      city,
      website: getVal('website') || website,
      socials: {
        rating,
        reviews,
        instagramFollowers,
        summary,
      },
    });
  }

  const doc = {
    name,
    ownerName,
    mobile: cleanDigits,
    source,
    leadOrigin,
    type,
    status,
    businessType,
    city,
    address: getVal('address'),
    mapsUrl: getVal('mapsUrl'),
    website,
    tags,
    socials: {
      rating,
      reviews,
      instagram,
      instagramFollowers,
      summary,
      whatsappMessage,
      emails: getVal('emails'),
    },
  };

  if (options.defaultDepartment) {
    doc.department = options.defaultDepartment;
  }

  return doc;
}
