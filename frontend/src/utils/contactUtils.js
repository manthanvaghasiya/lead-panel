import { getMatchingPortfolioLinks } from './portfolioLibrary.js';

export const normalizeSinglePhoneDigits = (raw) => {
  if (!raw) return '';
  let digits = String(raw).replace(/\D/g, '');
  if (digits.startsWith('91') && digits.length === 12) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0') && digits.length === 11) {
    digits = digits.slice(1);
  }
  return digits;
};

export const extractMobileNumbers = (mobileStr) => {
  if (!mobileStr) return [];

  const partsByDelimiter = String(mobileStr).split(/[,/&|-]+|\s+and\s+/i);
  const numbers = [];

  partsByDelimiter.forEach((part) => {
    const rawDigits = part.replace(/\D/g, '');

    if (rawDigits.length >= 20) {
      const chunks = rawDigits.match(/.{1,10}/g) || [];
      chunks.forEach((c) => {
        const norm = normalizeSinglePhoneDigits(c);
        if (norm.length >= 10) numbers.push(norm);
      });
    } else {
      const norm = normalizeSinglePhoneDigits(part);
      if (norm.length >= 10) {
        numbers.push(norm);
      }
    }
  });

  return [...new Set(numbers)];
};

const WHATSAPP_MODE_KEY = 'webiox_whatsapp_open_mode_v1';
const WHATSAPP_WEB_TARGET = 'webiox_whatsapp_web';
const CALL_TARGET_DEVICE_KEY = 'webiox_call_target_device_v2';
const THIS_DEVICE_ROLE_KEY = 'webiox_this_device_role_v1';

export function isLikelyMobileDevice() {
  if (typeof window === 'undefined') return false;
  try {
    if (window.Capacitor?.isNativePlatform?.()) return true;
  } catch {
    // ignore
  }
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
}

export function getThisDeviceRole() {
  try {
    const val = localStorage.getItem(THIS_DEVICE_ROLE_KEY);
    if (val === 'mobile' || val === 'laptop') return val;
  } catch {
    // ignore
  }
  return isLikelyMobileDevice() ? 'mobile' : 'laptop';
}

export function saveThisDeviceRole(role) {
  const safe = role === 'mobile' ? 'mobile' : 'laptop';
  try {
    localStorage.setItem(THIS_DEVICE_ROLE_KEY, safe);
  } catch {
    // ignore
  }
  return safe;
}

export function getCallTargetDevice() {
  try {
    const val = localStorage.getItem(CALL_TARGET_DEVICE_KEY);
    if (val === 'mobile' || val === 'laptop') return val;
  } catch {
    // ignore
  }
  return isLikelyMobileDevice() ? 'mobile' : 'laptop';
}

export function saveCallTargetDevice(target) {
  const safe = target === 'mobile' ? 'mobile' : 'laptop';
  try {
    localStorage.setItem(CALL_TARGET_DEVICE_KEY, safe);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('webiox:call-device-changed', { detail: safe }));
    }
  } catch {
    // ignore
  }
  return safe;
}

export function getWhatsAppOpenMode() {
  try {
    const val = localStorage.getItem(WHATSAPP_MODE_KEY);
    if (val === 'app' || val === 'web' || val === 'wa_me') return val;
  } catch {
    // ignore storage errors
  }
  return 'app';
}

export function saveWhatsAppOpenMode(mode) {
  const safeMode = mode === 'web' || mode === 'wa_me' ? mode : 'app';
  try {
    localStorage.setItem(WHATSAPP_MODE_KEY, safeMode);
  } catch {
    // ignore storage errors
  }
  return safeMode;
}

export const buildTelUrl = (mobile) => {
  if (!mobile) return '';
  const numbers = extractMobileNumbers(mobile);
  const digits = numbers[0] || normalizeSinglePhoneDigits(mobile);
  if (!digits || digits.length < 7) return '';
  const e164 = digits.length === 10 ? `+91${digits}` : `+${digits}`;
  return `tel:${e164}`;
};

export const buildMsPhoneUrl = (mobile) => {
  if (!mobile) return '';
  const numbers = extractMobileNumbers(mobile);
  const digits = numbers[0] || normalizeSinglePhoneDigits(mobile);
  if (!digits || digits.length < 7) return '';
  const e164 = digits.length === 10 ? `+91${digits}` : `+${digits}`;
  return `ms-phone:?PhoneNumber=${encodeURIComponent(e164)}`;
};

const triggerProtocolLink = (href) => {
  if (!href || typeof document === 'undefined') return false;
  try {
    if (href.startsWith('tel:') || href.startsWith('ms-phone:')) {
      window.location.assign(href);
      return true;
    }
    const a = document.createElement('a');
    a.href = href;
    a.style.position = 'fixed';
    a.style.opacity = '0';
    a.style.pointerEvents = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try {
        if (a.parentNode) a.parentNode.removeChild(a);
      } catch {
        // ignore
      }
    }, 800);
    return true;
  } catch {
    try {
      window.location.href = href;
      return true;
    } catch {
      return false;
    }
  }
};

export const dialPhoneNumber = (mobile, meta = {}) => {
  const telUrl = buildTelUrl(mobile);
  if (!telUrl) return false;
  try {
    if (typeof window !== 'undefined') {
      const route = `${window.location.pathname}${window.location.search}`;
      localStorage.setItem('webiox_last_route_v1', JSON.stringify({ route, ts: Date.now() }));
    }
  } catch {
    // ignore storage errors
  }

  const thisRole = getThisDeviceRole();
  const targetDevice = getCallTargetDevice();
  if (!meta?.forceLocal && thisRole === 'laptop' && targetDevice === 'mobile') {
    const numbers = extractMobileNumbers(mobile);
    const cleanPhone = numbers[0] || normalizeSinglePhoneDigits(mobile);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('webiox:remote-call-dispatch', {
          detail: {
            phone: cleanPhone,
            telUrl,
            leadName: meta?.leadName || '',
            leadId: meta?.leadId || '',
            targetDevice: 'mobile',
          },
        })
      );
      return true;
    }
  }

  return triggerProtocolLink(telUrl);
};

export const buildWhatsAppUrl = (mobile, message = '', modeOverride = null) => {
  if (!mobile) return '';
  const numbers = extractMobileNumbers(mobile);
  const digits = numbers[0] || normalizeSinglePhoneDigits(mobile);
  if (!digits || digits.length < 10) return '';

  const e164 = digits.length === 10 ? `91${digits}` : digits;
  const query = message && String(message).trim()
    ? `?text=${encodeURIComponent(String(message).trim())}`
    : '';
  const mode = modeOverride || getWhatsAppOpenMode();

  if (mode === 'app') {
    return `whatsapp://send?phone=${e164}${query ? `&${query.slice(1)}` : ''}`;
  }
  if (mode === 'web') {
    return `https://web.whatsapp.com/send?phone=${e164}${query ? `&${query.slice(1)}` : ''}`;
  }
  return `https://wa.me/${e164}${query}`;
};

export const defaultWhatsappMessage = `જય શ્રી કૃષ્ણ, Webiox Digital Solution (https://webiox.tech/) માંથી મંથન. આપણી વાત થઈ હતી એ મુજબ, અમારા પ્રીમિયમ કાર ડીલર પ્રોજેક્ટ્સની ડિટેલ્સ નીચે મુજબ છે.

અમે ટોપ કાર શોરૂમ્સ માટે ડિજિટલ પ્લેટફોર્મ બનાવીએ છીએ, જેથી કસ્ટમર સીધા મોબાઈલમાં જ લાઈવ સ્ટોક જોઈ શકે. તમે અમારા લાઈવ પ્રોજેક્ટ્સ અહીં ચેક કરી શકો છો:

🚘 Hariram Cars: https://hariramcars.com/
🚘 Sadguru Car Surat: https://sadgurucarsurat.com/inventory
📊 Showroom CRM: https://accounting.hariramcars.com/login

સાહેબ, એકવાર શાંતિથી આ શોરૂમની સાઇટ્સ જોજો—એની સ્પીડ અને પ્રીમિયમ લુક ચેક કરજો. તમારા શોરૂમને આવો જ ડિજિટલ લુક આપવો છે. આપના રિપ્લાયની રાહ રહેશે. આભાર!`;

export const formatWhatsAppPointWise = (rawMessage) => {
  if (!rawMessage || typeof rawMessage !== 'string') return '';
  const text = rawMessage.trim();
  if (!text) return '';

  // Already multi-line structured (e.g. defaultWhatsappMessage or already bulleted)
  if ((text.match(/\n/g) || []).length >= 2) {
    return text;
  }

  let body = text;
  let signature = '';
  const sigMatch = body.match(/\s+[—-]\s*(Manthan[^—\n]*)$/i);
  if (sigMatch) {
    signature = `— ${sigMatch[1].trim()}`;
    body = body.slice(0, sigMatch.index).trim();
  }

  // Extract live work / reference links block if present inline
  let linksSection = '';
  let closingTail = '';
  const workMatch = body.match(/(Relevant live work|Our live work|Live work|Reference style|Live Examples?):\s*(.+)$/i);
  if (workMatch) {
    const beforeWork = body.slice(0, workMatch.index).trim();
    const afterLabel = workMatch[2].trim();
    const splitDash = afterLabel.split(/\s+[—]\s+/);
    const linkChunk = (splitDash[0] || '').trim();
    if (splitDash.length > 1) {
      closingTail = splitDash.slice(1).join(' — ').trim();
    }

    const linkItems = linkChunk
      .split(/\s*\|\s*|\s*•\s*/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (linkItems.length > 0) {
      linksSection = `🔗 ${workMatch[1].trim()}:\n${linkItems.map((u) => `• ${u}`).join('\n')}`;
      body = beforeWork;
    }
  }

  // Split remaining prose cleanly into opening greeting + crisp bullets (preserving Mr., Dr., Pvt., Ltd., etc.)
  const ABBR_TOKEN = '\u0000';
  const protectedBody = body.replace(/\b(Mr|Mrs|Ms|Dr|Sr|Jr|Pvt|Ltd|Inc|Co|St|Rd|No|Ft|Sq)\./gi, `$1${ABBR_TOKEN}`);
  const sentences = protectedBody
    .split(/(?<=[.!?])\s+(?=[A-Z0-9\u0A80-\u0AFF])/)
    .map((s) => s.replaceAll(ABBR_TOKEN, '.').trim())
    .filter(Boolean);

  const lines = [];
  if (sentences.length > 0) {
    lines.push(sentences[0]);
  }
  const middleBullets = [];
  for (let i = 1; i < sentences.length; i++) {
    const s = sentences[i];
    if (!closingTail && i === sentences.length - 1 && /\?/.test(s) && sentences.length >= 3) {
      closingTail = s;
    } else {
      middleBullets.push(`• ${s}`);
    }
  }
  if (middleBullets.length > 0) {
    lines.push('');
    lines.push(...middleBullets);
  }
  if (linksSection) {
    lines.push('');
    lines.push(linksSection);
  }
  if (closingTail) {
    lines.push('');
    lines.push(closingTail);
  }
  if (signature) {
    lines.push(signature);
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
};

export const containsGujaratiScript = (text = '') => /[\u0A80-\u0AFF]/.test(String(text || ''));

export const getLeadWhatsAppMessage = (lead, lang = 'english', customLinks = []) => {
  const targetLang = String(lang || 'english').toLowerCase() === 'gujarati' ? 'gujarati' : 'english';
  if (isSelfDriveCarRentalLead(lead)) {
    return buildCarRentalWhatsAppMessage(lead, targetLang, customLinks);
  }
  const savedEn = typeof lead?.socials?.whatsappMessage === 'string' ? lead.socials.whatsappMessage.trim() : '';
  const savedGu = typeof lead?.socials?.whatsappMessageGujarati === 'string' ? lead.socials.whatsappMessageGujarati.trim() : '';
  const hasCustomLinks = Array.isArray(customLinks) && customLinks.length > 0;

  if (hasCustomLinks) {
    return buildPersonalizedWhatsAppPitch(lead, targetLang, customLinks);
  }

  if (targetLang === 'gujarati') {
    if (savedGu) return formatWhatsAppPointWise(savedGu);
    if (savedEn && containsGujaratiScript(savedEn)) return formatWhatsAppPointWise(savedEn);
    return buildPersonalizedWhatsAppPitch(lead, 'gujarati');
  }

  if (savedEn && !containsGujaratiScript(savedEn)) {
    return formatWhatsAppPointWise(savedEn);
  }
  if (lead?.businessType && !/car|auto|motor|showroom|driving|vehicle/i.test(lead.businessType)) {
    return buildPersonalizedWhatsAppPitch(lead, 'english');
  }
  if (!lead?.businessType) return buildPersonalizedWhatsAppPitch(lead, 'english');
  return buildPersonalizedWhatsAppPitch(lead, 'english');
};

export const openWhatsAppChat = (mobile, message = '', modeOverride = null) => {
  const mode = modeOverride || getWhatsAppOpenMode();
  const url = buildWhatsAppUrl(mobile, message, mode);
  if (!url) return false;

  try {
    if (typeof window !== 'undefined') {
      const route = `${window.location.pathname}${window.location.search}`;
      localStorage.setItem('webiox_last_route_v1', JSON.stringify({ route, ts: Date.now() }));
    }
  } catch {
    // ignore storage errors
  }

  if (mode === 'app') {
    return triggerProtocolLink(url);
  }

  // Reuse a single named WhatsApp Web window so Chrome never spawns 20+ tabs and lags the PC
  window.open(url, WHATSAPP_WEB_TARGET);
  return true;
};

export const detectPreferredLanguageFromLead = (lead, extraNote = '') => {
  const combined = `${extraNote || ''} ${lead?.callLogs?.slice(-1)?.[0]?.note || ''}`;
  if (/[\u0A80-\u0AFF]/.test(combined) || /\b(gujarati|guj|gujrati)\b/i.test(combined)) {
    return 'gujarati';
  }
  if (/\b(english|eng)\b/i.test(combined)) {
    return 'english';
  }
  if (lead?.preferredLanguage === 'gujarati' || lead?.preferredLanguage === 'english') {
    return lead.preferredLanguage;
  }
  if (lead?.socials?.whatsappMessageGujarati && !lead?.socials?.whatsappMessage) {
    return 'gujarati';
  }
  return '';
};

const cleanOwnerGreeting = (lead, isGujarati = false) => {
  const name = (lead?.name || '').trim() || (isGujarati ? 'તમારો બિઝનેસ' : 'your business');
  const rawOwner = (lead?.ownerName || '').trim();
  if (rawOwner) {
    const cleaned = rawOwner.replace(/\/\s*management/i, '').trim();
    if (cleaned && !/^(management|owner|n\/a|na|-|—)$/i.test(cleaned)) {
      return isGujarati && !/sir|bhai|ben|ji|સાહેબ|ભાઈ|બેન/i.test(cleaned)
        ? `${cleaned} જી`
        : cleaned;
    }
  }
  return isGujarati ? `${name} ટીમ` : `${name} team`;
};

const normalizeCustomLinkItems = (customLinks = [], fallbackTitle = 'Reference Example') => {
  if (!Array.isArray(customLinks)) return [];
  return customLinks
    .map((item) => {
      const rawUrl = typeof item === 'string' ? item : item?.url;
      const clean = String(rawUrl || '').trim();
      if (!clean) return null;
      const url = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
      const host = url.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0];
      return {
        title: typeof item === 'object' && item?.title ? item.title : `${fallbackTitle} (${host})`,
        url,
        isOwn: Boolean(typeof item === 'object' && item?.isOwn),
      };
    })
    .filter(Boolean);
};

const formatCleanLinkLines = (portfolioMatch, isGujarati = false, maxLinks = 2, customLinks = [], nicheLabel = '') => {
  const customItems = normalizeCustomLinkItems(customLinks, nicheLabel || 'Reference');
  const pool = customItems.length > 0
    ? [...customItems, ...(portfolioMatch?.links || []).filter((l) => !customItems.some((c) => c.url.toLowerCase() === String(l.url || '').toLowerCase()))]
    : (portfolioMatch?.links || []);
  const sampleLinks = pool.slice(0, Math.max(maxLinks, customItems.length));
  const lines = sampleLinks.map((l) =>
    isGujarati
      ? `${l.isOwn ? '🔗 લાઈવ પ્રોજેક્ટ' : '🎨 ડિઝાઇન સેમ્પલ'} (${l.title}): ${l.url}`
      : `• ${l.isOwn ? 'Live Project' : 'Design Reference'} (${l.title}): ${l.url}`
  );
  if (!lines.some((line) => line.includes(portfolioMatch?.agencyUrl))) {
    lines.push(
      isGujarati
        ? `🌐 Webiox પોર્ટફોલિયો: ${portfolioMatch.portfolioUrl}`
        : `• Portfolio: ${portfolioMatch.portfolioUrl}`
    );
  }
  return lines;
};

export const CAR_DEALER_PROPOSAL_PDFS = {
  gujarati: {
    lang: 'gujarati',
    fileName: 'Webiox-Car-Dealer-Proposal-Gujarati.pdf',
    localPath: '/proposals/Webiox-Car-Dealer-Proposal-Gujarati.pdf',
    publicUrl: 'https://leads.webiox.tech/proposals/Webiox-Car-Dealer-Proposal-Gujarati.pdf',
    label: 'કાર શોરૂમ પ્રપોઝલ PDF (ગુજરાતી • 7 પેજ)',
  },
  english: {
    lang: 'english',
    fileName: 'Webiox-Car-Dealer-Proposal-English.pdf',
    localPath: '/proposals/Webiox-Car-Dealer-Proposal-English.pdf',
    publicUrl: 'https://leads.webiox.tech/proposals/Webiox-Car-Dealer-Proposal-English.pdf',
    label: 'Car Dealership Proposal PDF (English • 7 Pages)',
  },
};

export const SELF_DRIVE_DEMO_URL =
  'https://sites.google.com/d/10VH5fFJLPF-705EPy6ivE2WqmObidyIS/p/1FWoHiKkGH08dQB5jCuS3D5dRDyN-i2Zl/edit';

export const isSelfDriveCarRentalLead = (lead) => {
  if (!lead) return false;
  const combined = `${lead.businessType || ''} ${lead.name || ''} ${lead.source || ''} ${lead.socials?.summary || ''}`;
  return /\b(self[- ]?drive|car[- ]?rental|rental[- ]?car|rent[- ]?a[- ]?car|wedding[- ]?car|cab[- ]?rental|fleet[- ]?rental)\b/i.test(
    combined
  );
};

export const isCarDealerLead = (lead) => {
  if (!lead) return false;
  const combined = `${lead.businessType || ''} ${lead.name || ''} ${lead.source || ''} ${lead.socials?.summary || ''}`;
  if (/\b(solar|overseas|visa|ielts|jewel|gold|modular|kitchen|granite|marble|mehendi)\b/i.test(combined)) {
    return false;
  }
  return /\b(car|cars|auto|motors?|showroom|self[- ]?drive|dealership|used car|pre[- ]?owned|vehicle)\b/i.test(combined);
};

export const buildCarRentalWhatsAppMessage = (lead, lang = 'gujarati', customLinks = [], callDiscussion = '') => {
  const isGujarati = String(lang || 'gujarati').toLowerCase() === 'gujarati';
  const greetingName = cleanOwnerGreeting(lead, isGujarati);
  const customLinkLines = normalizeCustomLinkItems(customLinks, 'Reference')
    .filter((item) => {
      const u = String(item.url || '').toLowerCase();
      return !u.includes('hariramcars.com') && !u.includes('sadgurucarsurat.com') && !u.includes('sites.google.com/d/10vh5ffjlpf');
    })
    .map((item) => `${item.title}: ${item.url}`);

  const cleanCallContext = callDiscussion && !isGenericInternalLog(callDiscussion) && callDiscussion.length >= 12
    ? String(callDiscussion).trim()
    : '';

  if (isGujarati) {
    const intro = cleanCallContext
      ? `જય શ્રી કૃષ્ણ ${greetingName}, હમણાં ફોન પર આપણી વાત થઈ એ મુજબ Webiox Digital Solution (સુરત) માંથી મંથન.`
      : `જય શ્રી કૃષ્ણ ${greetingName}, હું મંથન — Webiox Digital Solution (સુરત) માંથી.`;

    return [
      intro,
      '',
      'ફોન પર પૂછપરછ અને ફેક બુકિંગનો સમય બગડે છે: દરેક કસ્ટમરે ગાડી ખાલી છે કે નહીં તે પૂછવા ફોન કરવો પડે છે, અને એડવાન્સ વગર બુકિંગ કન્ફર્મ થતું નથી.',
      '→ ટેક સોલ્યુશન: કસ્ટમર જાતે તારીખ-ટાઈમ મુજબ ગાડી ચેક કરે, Driving License અને Aadhaar અપલોડ કરે અને ટોકન એડવાન્સ પે કરે—એટલે તમારી પાસે ફક્ત સિરિયસ અને કન્ફર્મ બુકિંગ જ આવે.',
      '',
      'અમારું લાઈવ ઓટોમોબાઈલ કામ:',
      '',
      'https://hariramcars.com',
      '',
      'https://sadgurucarsurat.com',
      '',
      'સેલ્ફ-ડ્રાઈવ બુકિંગ ડેમો (કસ્ટમર કેટલી સરળતાથી ગાડી બુક કરી શકે તે જુઓ):',
      '',
      SELF_DRIVE_DEMO_URL,
      ...(customLinkLines.length ? ['', 'વધુ રેફરન્સ લિંક:', ...customLinkLines] : []),
      '',
      'સાથે તમારી હાલની Meta AI લિંક પણ અહીં મોકલી આપજો, હું ચેક કરીને કહી દઉં કે Google માં કેમ નથી દેખાતી. ડેમો જોઈને જણાવજો સર!',
      '— મંથન, Webiox',
    ].join('\n');
  }

  const enIntro = cleanCallContext
    ? `Hi ${greetingName}, great speaking with you just now — Manthan here from Webiox Digital Solution (Surat).`
    : `Hi ${greetingName}, Manthan here from Webiox Digital Solution (Surat).`;

  return [
    enIntro,
    '',
    'Phone inquiries & fake bookings waste time: Every customer has to call just to ask if a car is available, and without token advance, bookings never stay confirmed.',
    '→ Tech Solution: Customers check car availability by date & time themselves, upload their Driving License & Aadhaar online, and pay a token advance — so you only receive serious, confirmed bookings.',
    '',
    'Our Live Automobile Work:',
    '',
    'https://hariramcars.com',
    '',
    'https://sadgurucarsurat.com',
    '',
    'Self-Drive Booking Demo (see how easily a customer can book a car):',
    '',
    SELF_DRIVE_DEMO_URL,
    ...(customLinkLines.length ? ['', 'Additional Reference:', ...customLinkLines] : []),
    '',
    "Also please share your existing Meta AI link here — I'll check and tell you why it's not showing up on Google. Please review the demo and let me know, Sir!",
    '— Manthan, Webiox',
  ].join('\n');
};

export const getCarDealerProposalPdf = (lang = 'gujarati') => {
  const key = String(lang || 'gujarati').toLowerCase() === 'english' ? 'english' : 'gujarati';
  return CAR_DEALER_PROPOSAL_PDFS[key];
};

export const appendProposalPdfToMessage = (message = '', lang = 'gujarati') => {
  const text = String(message || '').trim();
  if (!text) return '';
  const pdf = getCarDealerProposalPdf(lang);
  if (text.includes(pdf.publicUrl) || text.includes(pdf.fileName)) return text;

  const pdfLine = pdf.lang === 'gujarati'
    ? `📄 *શોરૂમ પ્રપોઝલ PDF (7 પેજ - ગુજરાતી):*\n${pdf.publicUrl}`
    : `📄 *Complete Dealership Proposal PDF (7 Pages):*\n${pdf.publicUrl}`;

  const sigMatch = text.match(/\n(—\s*(?:Manthan|મંથન)[^\n]*)$/i);
  if (sigMatch) {
    const before = text.slice(0, sigMatch.index).trimEnd();
    return `${before}\n\n${pdfLine}\n${sigMatch[1]}`;
  }
  return `${text}\n\n${pdfLine}`;
};

export const removeProposalPdfFromMessage = (message = '') => {
  return String(message || '')
    .replace(/\n*📄\s*\*(?:શોરૂમ પ્રપોઝલ PDF[^*]*|Complete Dealership Proposal PDF[^*]*)\*\s*\nhttps?:\/\/[^\n]+/gi, '')
    .replace(/\n*https:\/\/leads\.webiox\.tech\/proposals\/Webiox-Car-Dealer-Proposal-(?:Gujarati|English)\.pdf\s*/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

export const shareOrDownloadProposalPdf = async (lang = 'gujarati', lead = null, messageText = '') => {
  const pdf = getCarDealerProposalPdf(lang);
  try {
    let response = await fetch(pdf.localPath);
    if (!response.ok) {
      response = await fetch(pdf.publicUrl);
    }
    if (!response.ok) {
      throw new Error('Could not load PDF file.');
    }
    const blob = await response.blob();
    const file = new File([blob], pdf.fileName, { type: 'application/pdf' });

    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] })
    ) {
      await navigator.share({
        files: [file],
        title: lead?.name ? `${lead.name} — Webiox Dealership Proposal` : 'Webiox Car Dealership Proposal',
        text: messageText || undefined,
      });
      return { mode: 'shared', pdf };
    }

    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = pdf.fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
    return { mode: 'downloaded', pdf };
  } catch (err) {
    if (err?.name === 'AbortError') return { mode: 'cancelled', pdf };
    window.open(pdf.publicUrl, '_blank', 'noopener,noreferrer');
    return { mode: 'opened', pdf };
  }
};

export const buildPersonalizedWhatsAppPitch = (lead, lang = 'english', customLinks = []) => {
  const isGujarati = String(lang || 'english').toLowerCase() === 'gujarati';
  if (isSelfDriveCarRentalLead(lead)) {
    return buildCarRentalWhatsAppMessage(lead, isGujarati ? 'gujarati' : 'english', customLinks);
  }
  const name = (lead?.name || '').trim() || (isGujarati ? 'તમારો બિઝનેસ' : 'your business');
  const greetingName = cleanOwnerGreeting(lead, isGujarati);

  const rating = (lead?.socials?.rating ?? lead?.rating ?? '').toString().replace(/(\/.*|out of.*)/gi, '').trim();
  const reviews = (lead?.socials?.reviews ?? lead?.reviews ?? '').toString().trim();
  const rawIgFollowers = (lead?.socials?.instagramFollowers ?? lead?.instagramFollowers ?? '').toString().trim();
  const igFollowers = /unverified|ig blocked|ig link/i.test(rawIgFollowers) ? '' : rawIgFollowers;
  const website = (lead?.website || '').trim();
  const city = (lead?.city || '').trim();
  const summary = (lead?.socials?.summary ?? lead?.summary ?? '').toString().trim();
  const businessType = (lead?.businessType || '').trim();
  const source = (lead?.source || '').trim();
  const catLower = `${businessType} ${summary}`.toLowerCase();

  const wLower = website.toLowerCase();
  const hasNoStandaloneSite = !website || /^none\b/i.test(wLower) || wLower === 'no website' || wLower === 'instagram only' || wLower === 'wa group only' || wLower === 'yt only' || /carshops\.app|grexa\.site|sites\.google\.com|linktr\.ee/i.test(wLower);

  const portfolioMatch = getMatchingPortfolioLinks(businessType, source, summary);
  const linkLines = formatCleanLinkLines(portfolioMatch, isGujarati, 2, customLinks, businessType || name);

  if (isGujarati) {
    const guProof = [];
    if (rating && reviews) guProof.push(`${rating}★ (${reviews} Google રિવ્યુ)`);
    else if (rating) guProof.push(`${rating}★ Google રેટિંગ`);
    if (igFollowers) guProof.push(`${igFollowers} Instagram ફોલોઅર્સ`);

    const noticedLine = guProof.length
      ? `${name}${city ? ` (${city})` : ''} પાસે ${guProof.join(' અને ')} જેવો સરસ વિશ્વાસ છે — ${hasNoStandaloneSite ? 'બસ એક પોતાની અલગ બિઝનેસ વેબસાઇટ નથી.' : 'જેને સ્માર્ટ ઓનલાઈન બુકિંગ સિસ્ટમથી વધુ વધારી શકાય છે.'}`
      : `${name}${city ? ` (${city})` : ''} ની પ્રોફાઇલ જોઈ — ${hasNoStandaloneSite ? 'પોતાની વેબસાઇટ ન હોવાથી ઘણા ગ્રાહકો સીધી ઇન્ક્વાયરી નથી કરી શકતા.' : 'ઓનલાઈન ઇન્ક્વાયરી ઓટોમેશનથી સારો ફાયદો થઈ શકે છે.'}`;

    let guBullets = [
      `• ફાસ્ટ મોબાઈલ વેબસાઇટ અને બિઝનેસ શોકેસ`,
      `• સીધી WhatsApp ઇન્ક્વાયરી અને ઓટોમેટિક લીડ સેવ સિસ્ટમ`,
    ];
    if (/self.?drive|car\s*rental|wedding\s*car/i.test(catLower)) {
      guBullets = [
        `• લાઈવ ગાડી અવેલેબિલિટી કેલેન્ડર અને રેટ કાર્ડ`,
        `• ઓનલાઈન બુકિંગ, લાયસન્સ KYC અને WhatsApp એલર્ટ`,
      ];
    } else if (/car|auto|motor|showroom/i.test(catLower)) {
      guBullets = [
        `• બજેટ અને મોડલ મુજબ લાઈવ કાર સ્ટોક ફિલ્ટર`,
        `• સરળ EMI કેલ્ક્યુલેટર અને સીધી WhatsApp ઇન્ક્વાયરી`,
      ];
    } else if (/astro|tarot|vastu|jyotish|numerolog/i.test(catLower)) {
      guBullets = [
        `• ઓનલાઈન કન્સલ્ટેશન સ્લોટ અને Google કેલેન્ડર સિંક`,
        `• UPI / Razorpay પેમેન્ટ અને ઓટોમેટિક WhatsApp રિમાઈન્ડર`,
      ];
    } else if (/wedding|banquet|mandap|event|decor/i.test(catLower)) {
      guBullets = [
        `• પ્રીમિયમ ઇવેન્ટ ગેલેરી અને ડેટ અવેલેબિલિટી ચેક`,
        `• બજેટ અને મહેમાન મુજબ સીધી WhatsApp બુકિંગ ઇન્ક્વાયરી`,
      ];
    } else if (/solar|rooftop|epc/i.test(catLower)) {
      guBullets = [
        `• PM સૂર્ય ઘર સબસિડી અને kW લોડ કેલ્ક્યુલેટર`,
        `• લીડ ટ્રેકર CRM અને ઓટોમેટિક WhatsApp ક્વોટેશન`,
      ];
    } else if (/study\s*abroad|overseas|visa|ielts|immigrat/i.test(catLower)) {
      guBullets = [
        `• કન્ટ્રી અને વિઝા એલિજિબિલિટી ચેકર ફનલ`,
        `• ઓટોમેટિક કાઉન્સેલિંગ સ્લોટ બુકિંગ અને WhatsApp CRM`,
      ];
    } else if (/jewel|gold|diamond|ornament/i.test(catLower)) {
      guBullets = [
        `• લક્ઝરી ડિજિટલ જ્વેલરી કેટેલોગ અને કેટેગરી ફિલ્ટર`,
        `• વિડિયો-કોલ શોપિંગ અપોઈન્ટમેન્ટ અને WhatsApp ઇન્ક્વાયરી`,
      ];
    } else if (/modular|kitchen|furniture/i.test(catLower)) {
      guBullets = [
        `• L-Shape / U-Shape કિચન બજેટ એસ્ટિમેટર અને ડિઝાઇન ગેલેરી`,
        `• સાઈટ-વિઝિટ બુકિંગ અને સીધું WhatsApp CRM`,
      ];
    } else if (/marble|granite|quartz|stone|tile|ceramic|fabustone/i.test(catLower)) {
      guBullets = [
        `• આર્કિટેક્ટ અને બિલ્ડર માટે Sq.Ft એસ્ટિમેટર અને સ્ટોન કેટેલોગ`,
        `• 1-ટેપ સેમ્પલ રિક્વેસ્ટ અને WhatsApp ડીલર ઇન્ક્વાયરી`,
      ];
    } else if (/bridal|saree|ethnic|boutique|fashion|lehenga|mehendi|mehndi/i.test(catLower)) {
      guBullets = [
        `• કલેક્શન મુજબ ફાસ્ટ ડિજિટલ કેટલોગ અને શોકેસ`,
        `• વિડિયો-કોલ / એકેડેમી અપોઈન્ટમેન્ટ અને સીધું WhatsApp બુકિંગ`,
      ];
    } else if (/interior|architect|turnkey|real\s*estate|property|estate/i.test(catLower)) {
      guBullets = [
        `• પ્રોજેક્ટ પોર્ટફોલિયો અને બજેટ/એરિયા ફિલ્ટર`,
        `• સાઈટ-વિઝિટ બુકિંગ અને ઇન્સ્ટન્ટ WhatsApp એલર્ટ`,
      ];
    }

    const guProposalLines = isCarDealerLead(lead)
      ? ['', `📄 *શોરૂમ પ્રપોઝલ PDF (7 પેજ - ગુજરાતી):*`, getCarDealerProposalPdf('gujarati').publicUrl]
      : [];

    const guLines = [
      `જય શ્રી કૃષ્ણ ${greetingName}, હું મંથન — Webiox Digital Solution (સુરત) માંથી.`,
      '',
      `*ખાસ નોંધ:*`,
      `• ${noticedLine}`,
      '',
      `*અમે તમારા માટે શું બનાવીએ છીએ (કોઈ એડ્સ વગર):*`,
      ...guBullets,
      '',
      `*અમારા લાઈવ ઉદાહરણો જુઓ:*`,
      ...linkLines,
      ...guProposalLines,
      '',
      `શું તમે 2 મિનિટ આ ડેમો જોઈ શકો? અનુકૂળ હોય તો કાલે 5 મિનિટ ફોન પર વાત કરીએ.`,
      `— મંથન, Webiox`,
    ];
    const guMsg = guLines.join('\n');
    return guMsg.length > 1350 ? `${guMsg.slice(0, 1347)}...` : guMsg;
  }

  const proofParts = [];
  if (rating && reviews) {
    proofParts.push(`${rating}★ (${reviews} Google reviews)`);
  } else if (reviews) {
    proofParts.push(`${reviews} Google reviews`);
  }
  if (igFollowers) {
    proofParts.push(`${igFollowers} Instagram followers`);
  }

  let siteGap = '';
  if (hasNoStandaloneSite) {
    siteGap = proofParts.length ? (website ? `currently relying on ${website} instead of an owned website` : 'strong local trust without a standalone website yet') : 'a great opportunity to capture more direct web inquiries';
  } else if (website) {
    siteGap = `an active presence (${website}) that can convert much faster with WhatsApp CRM automation`;
  }

  const noticedBullet = proofParts.length
    ? `${name}${city ? ` (${city})` : ''} has built ${proofParts.join(' and ')} — ${siteGap}.`
    : `${name}${city ? ` (${city})` : ''} has ${siteGap}.`;

  let enBullets = [
    `• Fast mobile-first website showcasing your services & trust`,
    `• Instant inquiry capture routed directly into WhatsApp CRM`,
  ];
  if (/self.?drive|car\s*rental|wedding\s*car/i.test(catLower)) {
    enBullets = [
      `• Live car availability calendar with hourly/daily pricing`,
      `• Online DL/KYC upload & instant WhatsApp booking alerts`,
    ];
  } else if (/car|auto|motor|showroom/i.test(catLower)) {
    enBullets = [
      `• Filterable live car inventory showroom (budget, fuel, model)`,
      `• Built-in EMI calculator & 1-tap WhatsApp buyer inquiries`,
    ];
  } else if (/astro|tarot|vastu|jyotish|numerolog/i.test(catLower)) {
    enBullets = [
      `• Online consultation slot booking synced with Google Calendar`,
      `• Upfront Razorpay/UPI checkout & automated WhatsApp reminders`,
    ];
  } else if (/wedding|banquet|mandap|event|decor/i.test(catLower)) {
    enBullets = [
      `• Curated venue/decor gallery with date-availability inquiry`,
      `• Budget & guest-count qualifier routed straight to WhatsApp`,
    ];
  } else if (/solar|rooftop|epc/i.test(catLower)) {
    enBullets = [
      `• Interactive PM Surya Ghar subsidy & kW savings calculator`,
      `• Automated homeowner lead qualification & WhatsApp CRM`,
    ];
  } else if (/study\s*abroad|overseas|visa|ielts|immigrat/i.test(catLower)) {
    enBullets = [
      `• Instant country/visa eligibility checker funnel for students`,
      `• Counselor slot booking & automated WhatsApp document flow`,
    ];
  } else if (/jewel|gold|diamond|ornament/i.test(catLower)) {
    enBullets = [
      `• Luxury digital jewellery showcase with category & weight filters`,
      `• Video-call showcase booking & direct WhatsApp price inquiry`,
    ];
  } else if (/modular|kitchen|furniture/i.test(catLower)) {
    enBullets = [
      `• Interactive modular kitchen budget estimator (L/U-shape & finishes)`,
      `• 3D project gallery & direct site-visit booking via WhatsApp`,
    ];
  } else if (/marble|granite|quartz|stone|tile|ceramic|fabustone/i.test(catLower)) {
    enBullets = [
      `• Searchable slab/stone catalog for architects & builders`,
      `• Sq.ft estimator & 1-tap WhatsApp sample/quote request`,
    ];
  } else if (/bridal|saree|ethnic|boutique|fashion|lehenga|mehendi|mehndi/i.test(catLower)) {
    enBullets = [
      `• Fast digital lookbook / academy showcase by style & package`,
      `• Direct WhatsApp appointment, rental & enrollment booking`,
    ];
  } else if (/interior|architect|turnkey|real\s*estate|property|estate/i.test(catLower)) {
    enBullets = [
      `• Editorial portfolio & BHK/budget project filter`,
      `• Direct site-visit scheduler with instant WhatsApp alerts`,
    ];
  }

  const enProposalLines = isCarDealerLead(lead)
    ? ['', `📄 *Complete Dealership Proposal PDF (7 Pages):*`, getCarDealerProposalPdf('english').publicUrl]
    : [];

  const lines = [
    `Hi ${greetingName}, Manthan here from Webiox Digital Solution.`,
    '',
    `*Quick Observation for ${name}:*`,
    `• ${noticedBullet}`,
    '',
    `*What We Build (Pure Tech, Zero Ads):*`,
    ...enBullets,
    '',
    `*Live Reference Work:*`,
    ...linkLines,
    ...enProposalLines,
    '',
    `Open to a quick 2-minute look? Happy to connect briefly tomorrow.`,
    `— Manthan, Webiox`,
  ];

  const msg = lines.join('\n');
  return msg.length > 1350 ? `${msg.slice(0, 1347)}...` : msg;
};

export const getOffsetDateStr = (daysOffset = 1) => {
  const d = new Date();
  d.setDate(d.getDate() + Number(daysOffset || 0));
  return d.toISOString().split('T')[0];
};

export const CALL_OUTCOME_PRESETS = [
  {
    label: "Didn't Pick Up",
    note: "Called — no response, try again tomorrow.",
    status: 'Pending',
    type: null,
    days: 1,
  },
  {
    label: 'Call Back Later',
    note: 'Spoke briefly — busy right now, asked for a follow-up call.',
    status: 'Follow-up Letter',
    type: 'Warm',
    days: 1,
  },
  {
    label: 'Sent WhatsApp Details',
    note: 'Shared Webiox demo links & solution details on WhatsApp.',
    status: 'Send Detail',
    type: 'Warm',
    days: 2,
  },
  {
    label: 'Interested (Quote)',
    note: 'Interested in custom website/CRM — requested quote & timeline.',
    status: 'In Process',
    type: 'Hot',
    days: 2,
  },
  {
    label: 'Lost (Not Pickup)',
    note: 'Lost (Not Pickup) — 3+ unanswered call attempts.',
    status: 'Lost',
    type: 'Lost',
    days: null,
  },
  {
    label: 'Not Interested',
    note: 'Not looking for a website/CRM right now.',
    status: 'Lost',
    type: 'Lost',
    days: null,
  },
];

export const isNoPickupNote = (text = '') =>
  /no\s*response|didn'?t\s*pick|did\s*not\s*pick|not\s*pick(?:ed)?\s*up|not\s*pickup|no\s*answer|unanswered|not\s*reachable|switched\s*off|call\s*not\s*received|ringing\s*only/i.test(
    String(text || '')
  );

export const countNoPickupLogs = (callLogs = []) => {
  if (!Array.isArray(callLogs)) return 0;
  return callLogs.reduce((acc, log) => {
    const combined = `${log?.note || ''} ${log?.outcome || ''}`;
    return acc + (isNoPickupNote(combined) ? 1 : 0);
  }, 0);
};

export const isLostNotPickupLead = (lead) => {
  if (!lead) return false;
  const s = String(lead.status || '').toLowerCase();
  const t = String(lead.type || '').toLowerCase();
  if (s !== 'lost' && s !== 'permanently lost' && t !== 'lost') return false;
  if (countNoPickupLogs(lead.callLogs) >= 3) return true;
  const logs = Array.isArray(lead.callLogs) ? lead.callLogs : [];
  return logs.some((l) => /lost\s*\(not\s*pickup\)|not\s*pickup/i.test(`${l?.note || ''} ${l?.outcome || ''}`));
};

export const resolveNotPickupLostPrompt = ({
  lead,
  note = '',
  status = 'Pending',
  type = 'Cold',
  nextFollowup = '',
  outcome = '',
}) => {
  const cleanNote = String(note || '').trim();
  const statusLower = String(status || '').toLowerCase();
  const typeLower = String(type || '').toLowerCase();
  const alreadyClosed =
    statusLower === 'lost' ||
    statusLower === 'permanently lost' ||
    statusLower === 'won' ||
    typeLower === 'lost' ||
    typeLower === 'won';

  if (alreadyClosed || !isNoPickupNote(cleanNote)) {
    return {
      note: cleanNote,
      status,
      type,
      nextFollowup,
      outcome,
      markedLostNotPickup: false,
    };
  }

  const nextNoPickupCount = countNoPickupLogs(lead?.callLogs) + 1;
  if (nextNoPickupCount < 3 || typeof window === 'undefined') {
    return {
      note: cleanNote,
      status,
      type,
      nextFollowup,
      outcome,
      markedLostNotPickup: false,
    };
  }

  const confirmed = window.confirm(
    `📵 ${lead?.name || 'This lead'} now has ${nextNoPickupCount} "No Response / Not Pickup" attempts.\n\nMark this lead as Lost (Not Pickup)?\n\n• Click OK → Mark Lost (Not Pickup)\n• Click Cancel → Keep active & schedule retry`
  );

  if (!confirmed) {
    return {
      note: cleanNote,
      status,
      type,
      nextFollowup,
      outcome,
      markedLostNotPickup: false,
    };
  }

  const finalNote = /not\s*pickup/i.test(cleanNote)
    ? cleanNote
    : `Lost (Not Pickup) — Called ${nextNoPickupCount} times, no response.`;

  return {
    note: finalNote,
    status: 'Lost',
    type: 'Lost',
    nextFollowup: '',
    outcome: 'Lost (Not Pickup)',
    markedLostNotPickup: true,
  };
};

export const shouldShowDeptBadge = (userRole, leadDepartment) => {
  if (!leadDepartment) return false;
  if (userRole === 'admin' || userRole === 'oldata') return true;
  if (userRole && leadDepartment === userRole) return false;
  return Boolean(userRole && leadDepartment !== userRole);
};

export const getCleanOwnerName = (ownerName) => {
  if (!ownerName || typeof ownerName !== 'string') return '';
  const trimmed = ownerName.trim();
  if (!trimmed || /^(n\/a|na|none|-|—)$/i.test(trimmed)) return '';
  return trimmed;
};

const SCRIPT_STEP_MAP = [
  { match: /^(trust\s*open|vip\s*open|warm\s*opener|opener)/i, title: 'Trust Open' },
  { match: /^(local\s*hook|authority\s*hook|hook)/i, title: 'Local Hook' },
  { match: /^(tell\s*(?:the\s*)?problem|dhandho\s*problem|roi\s*gap|problem|gap)/i, title: 'Tell the Problem' },
  { match: /^(see\s*(?:to\s*)?(?:the\s*)?solution|show\s*(?:the\s*)?solution|seedhu\s*solution|tech\s*asset|what\s*we\s*build|solution)/i, title: 'See the Solution' },
  { match: /^(local\s*proof|proof)/i, title: 'Local Proof' },
  { match: /^(easy\s*close|low-?friction\s*close|whatsapp\s*demo\s*close|close)/i, title: 'Easy Close' },
];

const normalizeStepTitle = (rawTag) => {
  const cleaned = String(rawTag || '').replace(/[:\-\]]+$/g, '').trim();
  const found = SCRIPT_STEP_MAP.find((item) => item.match.test(cleaned));
  return found ? found.title : cleaned;
};

export const formatCallScriptSections = (rawScript) => {
  if (!rawScript || typeof rawScript !== 'string') return [];
  const text = rawScript.trim();
  if (!text) return [];

  // Format 1: [TRUST OPEN] ... [LOCAL HOOK] ...
  const tagRegex = /\[([A-Z0-9\s\-/]+)\]\s*/g;
  const tagMatches = [...text.matchAll(tagRegex)];
  if (tagMatches.length >= 2) {
    const sections = [];
    for (let i = 0; i < tagMatches.length; i++) {
      const m = tagMatches[i];
      const start = m.index + m[0].length;
      const end = i + 1 < tagMatches.length ? tagMatches[i + 1].index : text.length;
      const body = text.slice(start, end).trim();
      if (body) {
        sections.push({
          step: sections.length + 1,
          title: normalizeStepTitle(m[1]),
          body,
        });
      }
    }
    if (sections.length > 0) return sections;
  }

  // Format 2: "1. Trust Open: ..." or "1) Opener: ..."
  const numberedRegex = /(?:^|\n)\s*(\d+)\s*[.)]\s*([^:\n]+?)\s*:\s*/g;
  const numMatches = [...text.matchAll(numberedRegex)];
  if (numMatches.length >= 2) {
    const sections = [];
    for (let i = 0; i < numMatches.length; i++) {
      const m = numMatches[i];
      const start = m.index + m[0].length;
      const end = i + 1 < numMatches.length ? numMatches[i + 1].index : text.length;
      const body = text.slice(start, end).trim();
      if (body) {
        sections.push({
          step: Number(m[1]) || sections.length + 1,
          title: normalizeStepTitle(m[2]),
          body,
        });
      }
    }
    if (sections.length > 0) return sections;
  }

  return [{ step: 1, title: 'Call Script', body: text }];
};

export const formatCallScriptPointWiseText = (rawScript) => {
  const sections = formatCallScriptSections(rawScript);
  if (sections.length === 0) return '';
  if (sections.length === 1 && sections[0].title === 'Call Script') {
    return sections[0].body;
  }
  return sections.map((s) => `${s.step}. ${s.title}:\n${s.body}`).join('\n\n');
};

const pickVariant = (seedStr, options = []) => {
  if (!options.length) return '';
  let h = 0;
  for (let i = 0; i < seedStr.length; i++) {
    h = ((h << 5) - h) + seedStr.charCodeAt(i);
    h |= 0;
  }
  return options[Math.abs(h) % options.length];
};

const extractLocalityHint = (address = '', city = '') => {
  if (!address) return city || 'your area';
  const cleanParts = String(address)
    .split(/[,|]+/)
    .map((p) => p.trim())
    .filter((p) => p && p.length > 2 && !/^\d{5,6}$/.test(p));
  if (cleanParts.length >= 2) {
    const first = cleanParts[0];
    const second = cleanParts[1];
    if (second.toLowerCase() !== String(city || '').toLowerCase() && second.length < 28) {
      return `${second}, ${city || first}`;
    }
  }
  return cleanParts[0] || city || 'your area';
};

export const buildDefaultCallingKit = (lead) => {
  if (!lead) {
    return { leadFacts: '', whatToBuild: '', callScript: '', callScriptEnglish: '', callScriptGujarati: '', matchedLinks: [] };
  }
  const ownerRaw = getCleanOwnerName(lead.ownerName);
  const hasNamedOwner = Boolean(ownerRaw && !/^(owner|team|sir|management)$/i.test(ownerRaw));
  const owner = ownerRaw || `${lead.name || 'sir'} team`;
  const bizName = (lead.name || 'your business').trim();
  const category = (lead.businessType || 'business').trim();
  const city = (lead.city || 'your city').trim();
  const locality = extractLocalityHint(lead.address, city);
  const ratingNum = lead.socials?.rating ? String(lead.socials.rating).replace(/(\/.*|out of.*)/gi, '').trim() : '';
  const rating = ratingNum ? `${ratingNum}★` : '';
  const reviewsNum = lead.socials?.reviews ? String(lead.socials.reviews).trim() : '';
  const reviews = reviewsNum ? `${reviewsNum} Google reviews` : '';
  const rawIg = lead.socials?.instagramFollowers ? String(lead.socials.instagramFollowers).trim() : '';
  const igFollowers = rawIg && !/unverified|ig blocked|ig link/i.test(rawIg) ? rawIg : '';
  const ytSubs = lead.socials?.youtubeSubscribers ? String(lead.socials.youtubeSubscribers).trim() : '';
  const summary = lead.socials?.summary ? String(lead.socials.summary).trim() : '';
  const customWhatToBuild = lead.socials?.whatToBuild ? String(lead.socials.whatToBuild).trim() : '';
  const website = (lead.website || '').trim();
  const thirdPartySiteMatch = website.match(/(carshops\.app|grexa\.site|sites\.google\.com|linktr\.ee|bio\.link|justdial|indiamart)/i);
  const isThirdParty = Boolean(thirdPartySiteMatch);
  const isIgOnly = /instagram\s*only|ig\s*only/i.test(website) || (!website && Boolean(lead.socials?.instagram));
  const hasRealSite = Boolean(website && !isThirdParty && !isIgOnly && !/^(none|no\s*website|na|n\/a|-|—|wa\.me)/i.test(website));

  const portfolioMatch = getMatchingPortfolioLinks(lead.businessType, lead.source, summary);
  const sampleLinks = (portfolioMatch.links || []).slice(0, 2);
  const ownWork = sampleLinks.filter((l) => l.isOwn).map((l) => `${l.title}: ${l.url}`);
  const refWork = sampleLinks.filter((l) => !l.isOwn).map((l) => `${l.title} (sample): ${l.url}`);

  // Personalized Facts
  const factLines = [];
  if (rating || reviews) factLines.push(`• Google Proof: ${[rating, reviews].filter(Boolean).join(' • ')} in ${locality}`);
  if (igFollowers) factLines.push(`• Instagram Audience: ${igFollowers} followers${lead.socials?.instagram ? ` (${lead.socials.instagram})` : ''}`);
  else if (ytSubs) factLines.push(`• YouTube Channel: ${ytSubs} subscribers`);
  if (hasNamedOwner) factLines.push(`• Decision Maker: ${owner}`);
  if (!hasRealSite) {
    factLines.push(
      isThirdParty
        ? `• Link Bottleneck: Using third-party ${thirdPartySiteMatch[1]} instead of own branded domain`
        : isIgOnly
        ? '• Website Gap: Traffic sent only to Instagram DMs — no direct web booking/catalog'
        : '• Website Gap: Zero standalone website — high-intent Google searchers have to call manually'
    );
  } else {
    factLines.push(`• Existing Site: ${website} — upgrade opportunity for speed & WhatsApp CRM capture`);
  }
  if (summary) factLines.push(`• Opportunity Angle: ${summary}`);

  // Niche-specific problem, solution & build plan
  const catLower = `${category} ${summary}`.toLowerCase();
  let buildSummary = customWhatToBuild;
  let gujProblem = '';
  let engProblem = '';
  let gujSolution = '';
  let engSolution = '';

  if (/self.?drive|car\s*rental|wedding\s*car/i.test(catLower)) {
    buildSummary = buildSummary || `Custom Next.js Fleet Booking Website + Live Car Availability Calendar + Hourly/Daily Tariff + Online KYC Upload + WhatsApp Alerts for ${bizName}.`;
    gujProblem = isThirdParty
      ? `Tame haal ${thirdPartySiteMatch[1]} jevi third-party link par depend cho — renter ne car free che ke nai, tariff su che, ane DL/KYC photo mokalva mate vaar-vaar phone karvo pade che.`
      : `Aatla sara Google trust pachi pan customer ne 'kayi gaadi free che?' ane 'bhav su che?' e puchhva call ke DM karvo pade che — phone busy hoy to instant booking competitor pase chali jaay che.`;
    engProblem = `When renters in ${locality} can't see real-time car availability, transparent tariffs, or upload their DL/KYC online, bookings leak the moment calls go unanswered.`;
    gujSolution = `Ame koi ads ke marketing nathi vechta — ame ${bizName} mate potani fleet booking website banaviye chiye jema live car calendar, direct tariff ane WhatsApp booking alert automatic chale.`;
    engSolution = `Instead of ads, we engineer an owned Next.js fleet booking site for ${bizName} with live date availability, tariff calculation, KYC upload, and instant WhatsApp booking alerts.`;
  } else if (/car|auto|motor|showroom|insurance/i.test(catLower)) {
    buildSummary = buildSummary || `Owned Used-Car Showroom Website + Filterable Live Stock Catalog + EMI Calculator + Car PDF Brochure + WhatsApp Lead CRM for ${bizName}.`;
    gujProblem = isThirdParty
      ? `Me joyu ke ${bizName} haal ${thirdPartySiteMatch[1]} link par depend che — customer tamara brand par aave che pan stock filter, EMI check ke branded car brochure share karvani suvidha nathi.`
      : `Buyer gaadi leva maange to photo, KM, model ane EMI puchhva WhatsApp ma chat karvi pade che — website na hova thi serious buyer ek j click ma aakho stock nathi joi sakto.`;
    engProblem = isThirdParty
      ? `Relying on ${thirdPartySiteMatch[1]} means you don't own your search brand — buyers can't properly filter your budget/fuel stock or calculate EMIs directly on your domain.`
      : `Without a standalone showroom site, serious buyers in ${city} have to request car photos and EMI numbers manually on chat instead of browsing your live inventory 24/7.`;
    gujSolution = `Ame ${bizName} mate fast mobile inventory showroom banavi aapiye chiye — buyer budget/brand filter kari gaadi juve, EMI gane ane seedhu WhatsApp par inquiry aave.`;
    engSolution = `We build a fast Next.js digital showroom for ${bizName} with smart stock filters, built-in EMI calculator, shareable car PDFs, and automated WhatsApp CRM capture.`;
  } else if (/astro|tarot|vastu|jyotish|numerolog|horoscope|kundli/i.test(catLower)) {
    buildSummary = buildSummary || `Paid Consultation Booking Website + Two-Way Google Calendar Sync + Razorpay/UPI Slot Payment + NRI Timezone & Automated WhatsApp Reminders for ${bizName}.`;
    gujProblem = isThirdParty
      ? `Haal ${thirdPartySiteMatch[1]} par profile che pan client jaate slot book kari payment kari sake evi automated system nathi — team no ghano samay time fix karva ma jaay che.`
      : `Outstation ane NRI clients WhatsApp par 'time kya che?' ane 'fees ketli che?' puchhva ma atakata hoy che — manual slot confirmation ma roz no 1-2 kalak time waste thay che.`;
    engProblem = `Manually confirming slots, quoting fees, and chasing UPI/NRI payments over WhatsApp eats up hours every week and drops high-intent consultation bookings.`;
    gujSolution = `Ame ${bizName} mate potani consultation booking site banaviye chiye — client jaate calendar slot select kare, Razorpay/UPI payment kare ane automatically WhatsApp reminder jai jaay.`;
    engSolution = `We build a branded consultation portal for ${bizName} with two-way Google Calendar sync, upfront Razorpay/NRI payments, and automated WhatsApp appointment reminders.`;
  } else if (/wedding|banquet|mandap|event|decor/i.test(catLower)) {
    buildSummary = buildSummary || `Bespoke Venue / Event Showcase + Live Wedding Date Availability Inquiry + Budget & Guest Qualifier + WhatsApp CRM for ${bizName}.`;
    gujProblem = `Lagna ni season ma families date ane capacity puchhva call kare che pan venue/mandap no premium gallery portfolio na hova thi serious ane time-pass inquiry alag nathi padti.`;
    engProblem = `During peak wedding season in ${city}, families can't view full decor galleries or pre-check date/guest capacity online — flooding your phone with unqualified inquiries.`;
    gujSolution = `Ame ${bizName} mate premium visual showcase website + event date & budget qualifier banaviye chiye, jethi filter thayeli solid wedding leads seedhi tamara WhatsApp par aave.`;
    engSolution = `We craft a high-trust wedding portfolio for ${bizName} with curated event galleries, date & budget pre-qualification, and direct WhatsApp lead routing.`;
  } else if (/solar|rooftop|epc/i.test(catLower)) {
    buildSummary = buildSummary || `Solar EPC Website + PM Surya Ghar Subsidy & kW Calculator + Installation Lead Tracker CRM for ${bizName}.`;
    gujProblem = `Homeowners ane factory owners ne subsidy ketli malse ane ketla kW ni system lagavi e samjava call par vaar-vaar samjavu pade che — bina calculator site na hova thi leads leak thay che.`;
    engProblem = `Without an online subsidy & rooftop kW calculator, prospects hesitate to inquire and your team wastes time filtering low-intent calls instead of closing installations.`;
    gujSolution = `Ame ${bizName} mate smart PM Surya Ghar subsidy calculator + kW savings estimator + WhatsApp lead tracker CRM banaviye chiye.`;
    engSolution = `We engineer a high-converting Solar EPC website for ${bizName} with an interactive subsidy/kW calculator and automated WhatsApp lead tracking.`;
  } else if (/study\s*abroad|overseas|visa|ielts|immigrat/i.test(catLower)) {
    buildSummary = buildSummary || `Study Abroad & Visa Portal + Country/Course Eligibility Checker + Counseling Slot Booking & Student CRM for ${bizName}.`;
    gujProblem = `Students ane parents pehla Google par check kare che ke USA/UK/Canada eligibility che ke nai — purani HTTP site ke eligibility checker na hova thi serious inquiries competitor pase chali jaay che.`;
    engProblem = `Students want quick country/IELTS eligibility answers online — an outdated HTTP site without an eligibility checker loses qualified visa inquiries before they ever call.`;
    gujSolution = `Ame ${bizName} mate fast HTTPS Overseas Education portal + 60-second eligibility checker + counseling booking CRM banaviye chiye.`;
    engSolution = `We upgrade ${bizName} to a fast Study Abroad & Visa portal featuring a 60-second eligibility checker, IELTS batch booking, and WhatsApp student CRM.`;
  } else if (/jewel|gold|diamond|ornament/i.test(catLower)) {
    buildSummary = buildSummary || `Luxury Digital Jewellery Lookbook + Collection/Purity Filter + Video-Call Appointment & WhatsApp Inquiry for ${bizName}.`;
    gujProblem = `Instagram par ${igFollowers || 'saru'} audience hova chhata NRI ane bridal buyers Google par purity, bridal sets ane collection ek luxury website par jova maange che.`;
    engProblem = `Even with strong Instagram trust, high-ticket jewellery and bridal buyers search Google to browse collections and book private video/showroom visits cleanly.`;
    gujSolution = `Ame ${bizName} mate premium digital jewellery lookbook + bridal appointment booking + direct WhatsApp inquiry flow banaviye chiye.`;
    engSolution = `We craft an ultra-clean digital jewellery showcase for ${bizName} with collection filters, private appointment booking, and direct WhatsApp buyer capture.`;
  } else if (/interior|architect|modular|kitchen|furniture|turnkey|property|real\s*estate|estate/i.test(catLower)) {
    buildSummary = buildSummary || (/modular|kitchen|furniture/i.test(catLower)
      ? `Modular Kitchen & Turnkey Showcase + Interactive Sq.Ft / L-Shape Budget Estimator + Site-Visit Booking & WhatsApp CRM for ${bizName}.`
      : `Editorial Portfolio / Filterable Listing Portal + Budget & BHK Qualifier + Site-Visit Scheduling + WhatsApp CRM for ${bizName}.`);
    gujProblem = isIgOnly
      ? `Tame Maps thi loko ne Instagram par moklo cho — pan high-ticket client project photos, floor plans ane budget qualifier ek clean website par jova maange che.`
      : `High-budget clients Google par search kare tyare proper project showcase, budget estimator ane site-visit booking form na male to trust build thato nathi ane leads miss thay che.`;
    engProblem = `High-ticket homeowners in ${locality} expect a credible project showcase with an instant budget estimator and site-visit booking — legacy HTTP sites drop mobile trust.`;
    gujSolution = `Ame ${bizName} mate clean project showcase + budget estimator + site-visit intake website banaviye chiye, jethi verified leads seedha CRM ma save thay.`;
    engSolution = `We build a crisp modern showcase & budget-estimator platform for ${bizName} with instant WhatsApp site-visit alerts.`;
  } else if (/bridal|saree|ethnic|boutique|fashion|lehenga|closet|apparel|wear|mehendi|mehndi/i.test(catLower)) {
    buildSummary = buildSummary || `Online Bridal Lookbook / Academy Portal + Package & Date Qualifier + Video-Call Appointment & WhatsApp Booking for ${bizName}.`;
    gujProblem = isIgOnly
      ? `Instagram par ${igFollowers || 'saru'} audience hova chhata customers ne category, package range ke bridal/academy appointment mate DM ma wait karvo pade che.`
      : `Bahar gaam ke NRI brides Google par search kare tyare proper digital lookbook ke booking portal na hova thi inquiry finalize nathi thati.`;
    engProblem = `Brides and academy students searching Google can't browse your packages, check date availability, or book directly without getting buried in Instagram DMs.`;
    gujSolution = `Ame ${bizName} mate fast digital lookbook + WhatsApp package & appointment booking site banaviye chiye jethi confirmed bookings vadhe.`;
    engSolution = `We engineer a sleek digital lookbook & booking site for ${bizName} that converts Google and Instagram fans into paid bookings over WhatsApp.`;
  } else if (/ceramic|tile|marble|granite|quartz|stone|fabustone|wholesale|hardware/i.test(catLower)) {
    buildSummary = buildSummary || `B2B / Architect Digital Stone & Slab Catalog + Sq.Ft Area Estimator + Sample Request & Dealer WhatsApp CRM for ${bizName}.`;
    gujProblem = `Builders ane interior designers ne PDF catalogue mangava ke size/stock check karva phone karvo pade che — online searchable catalog na hova thi B2B orders slow pade che.`;
    engProblem = `Architects, builders, and bulk buyers waste time waiting for static PDFs over WhatsApp instead of filtering sizes/finishes and requesting samples instantly online.`;
    gujSolution = `Ame ${bizName} mate searchable B2B product catalog + sample/quote WhatsApp flow banaviye chiye jethi builders ane architects fatafat select kari sake.`;
    engSolution = `We build a fast digital B2B catalog for ${bizName} with size/finish filters, sq.ft estimators, and 1-tap WhatsApp sample requests.`;
  } else if (/dental|clinic|skin|derma|hair|ivf|hospital|doctor|medical/i.test(catLower)) {
    buildSummary = buildSummary || `Patient Trust & Treatment Portal + Online Appointment Booking + Doctor Credibility Showcase + Automated WhatsApp Reminders for ${bizName}.`;
    gujProblem = `Patients treatments, doctor profile ane slot timings Google par check kare che — clean appointment website na hova thi ghana new patients biji clinic select kari le che.`;
    engProblem = `High-intent patients searching treatments in ${city} want clear doctor credentials, treatment breakdowns, and instant slot booking — without website trust, inquiries drop.`;
    gujSolution = `Ame ${bizName} mate high-trust treatment website + automatic appointment booking ane WhatsApp patient reminders ni system banaviye chiye.`;
    engSolution = `We build a medical-grade clinic portal for ${bizName} featuring treatment pages, doctor credibility, and automated WhatsApp appointment reminders.`;
  } else {
    buildSummary = buildSummary || `Custom Mobile-First Business Website + Service Showcase + Instant Inquiry & Automated WhatsApp CRM (${portfolioMatch.categoryLabel}) for ${bizName}.`;
    gujProblem = isIgOnly
      ? `${bizName} Google thi direct Instagram par mokle che — pan website na hova thi customer services, pricing clarity ane quick inquiry nathi kari sakto.`
      : `${hasRealSite ? `Haal ni site par fast mobile inquiry ane automated WhatsApp follow-up missing hova thi leads leak thay che.` : `${locality} ma website na hova thi customer ne nani-nani vigat mate call par rely karvu pade che, phone busy hoy to dhandho miss thay che.`}`;
    engProblem = hasRealSite
      ? `Your current website lacks instant inquiry qualification and WhatsApp CRM automation, causing warm local leads in ${city} to drop off.`
      : `Without a standalone website in ${locality}, interested buyers have to hunt for details on calls and DMs — leaking warm leads whenever your team is busy.`;
    gujSolution = `Ame koi ads ke marketing nathi vechta — ame ${bizName} mate potani fast website + automated WhatsApp inquiry flow banaviye chiye.`;
    engSolution = `We don't sell ads — we build a tailored high-speed website with instant inquiry capture and WhatsApp CRM automation for ${bizName}.`;
  }

  const buildParts = [buildSummary];
  if (ownWork.length > 0 && !customWhatToBuild.includes('http')) buildParts.push(`Our Live Work: ${ownWork.join(' | ')}`);
  if (refWork.length > 0 && !customWhatToBuild.includes('http')) buildParts.push(`Design Reference: ${refWork.join(' | ')}`);

  // Inspect call logs to build a fresh Follow-up Call #N script instead of repeating Call #1
  const logs = Array.isArray(lead.callLogs) ? lead.callLogs : [];
  const callCount = logs.length;
  const isFollowupCall = callCount > 0;
  const callNumber = callCount + 1;
  const latestLog = isFollowupCall ? logs[logs.length - 1] : null;
  const prevNoteRaw = String(latestLog?.note || '').trim();
  const prevOutcome = String(latestLog?.outcome || '').trim();
  const followupLabel = String(lead.followupLabel || latestLog?.followupLabel || '').trim();
  const cleanFollowupTopic = prevNoteRaw
    .replace(/^(hot|warm|cold|lost|pending|contacted|send detail|follow-up letter|in process|called|callback)\b[\s\-:–—]*/i, '')
    .trim();

  // Dynamic personalized proof & hooks seeded per lead + call count so every stage reads distinctly
  const seed = `${lead._id || ''}:${bizName}:${lead.mobile || ''}:call${callNumber}`;
  const proofPieces = [];
  if (rating && reviewsNum) proofPieces.push(`${rating} (${reviewsNum} reviews)`);
  else if (rating) proofPieces.push(`${rating} Google rating`);
  if (igFollowers) proofPieces.push(`${igFollowers} IG followers`);
  if (ytSubs) proofPieces.push(`${ytSubs} YouTube subscribers`);
  const proofHook = proofPieces.join(' + ');
  const proofDisplay = ownWork.length ? ownWork[0] : (refWork.length ? `${refWork[0]}` : portfolioMatch.agencyUrl);

  if (isFollowupCall) {
    const combinedCtx = `${prevNoteRaw} ${prevOutcome} ${followupLabel} ${lead.status || ''}`.toLowerCase();
    const isNoAnswer = /didn'?t pick|not picked|no answer|busy|not reachable|switched off|ringing|unanswered|try again|retry/.test(combinedCtx);
    const isPricing = /price|pricing|rate|cost|budget|quote|quotation|estimate|package|charge|discount|kitna|bhav/.test(combinedCtx);
    const isDemoReview = /demo|link|sample|example|portfolio|website|whatsapp|sent|detail|check|joyu|dekha/.test(combinedCtx);
    const isMeeting = /meeting|meet|zoom|gmeet|office|visit|partner|tomorrow|monday|scheduled|final|confirm/.test(combinedCtx);

    const lastDateStr = latestLog?.date ? new Date(latestLog.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : 'last call';
    const shortTopic = cleanFollowupTopic && cleanFollowupTopic.length > 4
      ? (cleanFollowupTopic.length > 110 ? `${cleanFollowupTopic.slice(0, 107)}...` : cleanFollowupTopic)
      : (followupLabel || `Follow-up after ${lastDateStr}`);

    const followupFacts = [
      `• Stage: Follow-up Call #${callNumber} (${lead.status || 'Active'} • ${lead.type || 'Warm'})`,
      `• Last Call (${lastDateStr}): ${prevNoteRaw || 'Logged follow-up'}`,
      ...(followupLabel ? [`• Reminder Goal: ${followupLabel}${lead.followupTime ? ` at ${lead.followupTime}` : ''}`] : []),
      ...(factLines.slice(0, 2)),
    ];

    let fGujOpen = '';
    let fGujHook = '';
    let fGujProblem = '';
    let fGujSolution = '';
    let fGujProof = '';
    let fGujClose = '';

    let fEngOpen = '';
    let fEngHook = '';
    let fEngProblem = '';
    let fEngSolution = '';
    let fEngProof = '';
    let fEngClose = '';

    if (isNoAnswer) {
      fGujOpen = pickVariant(seed + 'fgo', [
        `"Namaste ${owner}, Manthan bolu chu Webiox Surat mathi. Chhele ${lastDateStr} na try karyo hato pan lagyu ke tame busy hata — atyare 1 minute vaat thai sake?"`,
        `"Jay Shree Krishna ${owner}! Hu Manthan Webiox mathi — ${bizName} mate WhatsApp par reference moklyo hato, call connect navto thayo etle quick check-in mate phone karyo."`,
      ]);
      fGujHook = `"Me tamara ${bizName} (${locality}) mate ${proofHook || category} joyi ne ek short live demo ready rakhyo che."`;
      fGujProblem = `Aapno time bagadva nathi mangto — bas etlu jaanvu tu ke tame WhatsApp par mokleli live link joi ke haju jovanu baki che?`;
      fGujSolution = `Jo haal ${bizName} ma inquiries WhatsApp/call par manually handle thati hoy, to ${buildSummary.split('+')[0].trim()} thi badhu automatic thai jaay che.`;
      fGujProof = `"Aa system tame live ${proofDisplay} par 30 second ma check kari sako cho."`;
      fGujClose = `"Jo atyare busy ho to kai vandho nai — hu WhatsApp par 2-minute no quick video mokli dau? Kayo time tamara mate best rahe call mate?"`;

      fEngOpen = pickVariant(seed + 'feo', [
        `"Hi ${owner}, Manthan calling from Webiox. Tried reaching you on ${lastDateStr} — caught you at a better 60-second window right now?"`,
        `"Hello ${owner}, quick follow-up from Manthan at Webiox regarding ${bizName}. Didn't want to spam — just checking if you saw the reference I shared?"`,
      ]);
      fEngHook = `"I kept your ${bizName} benchmark (${proofHook || category}) aside so we don't repeat anything unnecessary."`;
      fEngProblem = `Most ${category} owners miss warm leads simply because replying to every inquiry manually on calls gets hectic during peak hours.`;
      fEngSolution = `Our setup automates that into ${buildSummary.split('+')[0].trim()} — zero ad spend needed.`;
      fEngProof = `"You can verify the exact speed and flow right on ${proofDisplay}."`;
      fEngClose = `"Should I resend the 2-minute preview link on WhatsApp now, or lock a quick 5-minute callback at 4 PM / tomorrow morning?"`;
    } else if (isPricing) {
      fGujOpen = pickVariant(seed + 'fgp', [
        `"Namaste ${owner}, Manthan bolu chu Webiox mathi! Aapni chheli vaat '${shortTopic}' par thai hati — tamara requirement mujab crystal-clear plan ane budget ready kari lidho che."`,
        `"Jay Shree Krishna ${owner}, Call #${callNumber} mate connect karyu — tame ${bizName} mate budget/package ni vigat puchhi hati, e exact breakdown share karvu hatu."`,
      ]);
      fGujHook = `"${bizName} mate tame je custom features mangya che (${lastDateStr} call mujab), eni sathe tamari ${proofHook || category} brand value seedhi double thai sake."`;
      fGujProblem = `Sasti generic template site ma speed ane WhatsApp conversion nathi maltu — pachhi paisa kharchya pachi pan inquiry nathi vadhti.`;
      fGujSolution = `Ame Webiox ma clean milestone-wise structure rakhiye chiye: custom design + automated WhatsApp flow, ek vaar setup ane lifetime ownership (koi monthly commission nai).`;
      fGujProof = `"Aa j quality level par ame ${proofDisplay} delivery karyu che — speed ane mobile UX tamari same che."`;
      fGujClose = `"Hu tamne WhatsApp par 2 package option (Standard vs Complete Automation) ane exact delivery days mokli dau? Aaje saanj sudhi review kariye?"`;

      fEngOpen = pickVariant(seed + 'fep', [
        `"Hello ${owner}, Manthan from Webiox following up on '${shortTopic}' from our ${lastDateStr} call. I've put together the exact scope and milestone breakdown for ${bizName}."`,
        `"Hi ${owner}, circling back on the pricing & scope we discussed for ${bizName} — got two minutes to lock the best option for your budget?"`,
      ]);
      fEngHook = `"Because ${bizName} already has strong trust (${proofHook || locality}), we don't need bloated extras — only high-ROI features that convert inquiries fast."`;
      fEngProblem = `Cheap cookie-cutter templates slow down on mobile and force clients to message back-and-forth without converting.`;
      fEngSolution = `We structure ${buildSummary.split('+')[0].trim()} cleanly in two milestone phases with full source ownership and WhatsApp lead routing.`;
      fEngProof = `"Delivered with the same production quality seen on ${proofDisplay}."`;
      fEngClose = `"I'll send the crisp 2-option proposal with timeline right now on WhatsApp — shall we target kickoff this week?"`;
    } else if (isDemoReview) {
      fGujOpen = pickVariant(seed + 'fgd', [
        `"Namaste ${owner}, Manthan bolu chu Webiox Surat mathi! Chheli vaat mujab me tamne WhatsApp par live demo moklyo hato — ${bizName} mate e flow kevo lagyo?"`,
        `"Hello ${owner}, Follow-up Call #${callNumber} — aapni '${shortTopic}' vaat pachi me live samples share karya hata, e check karvano time malyo?"`,
      ]);
      fGujHook = `"Khas kari ne ${proofDisplay} ma mobile par je speed ane direct WhatsApp inquiry button che — e tamara ${bizName} na customers mate best kaam kare."`;
      fGujProblem = `Ghana clients demo juve che pan samajhta nathi ke emna dhandha ma exact kayo change aavse — etle decision delay thay che.`;
      fGujSolution = `Tamara ${bizName} mate aapde e j design ni andar tamaru branding, ${locality} nu focus ane direct customer intake form custom set karishu.`;
      fGujProof = `"Aa benchmark par j other Gujarat clients nu conversion vadhyu che (${proofDisplay})."`;
      fGujClose = `"Demo ma tamne sabthi vadhu su pasand aavyu — ane ${bizName} mate ema su add karavu che? Aaje 5 minute ma final scope lock kariye?"`;

      fEngOpen = pickVariant(seed + 'fed', [
        `"Hi ${owner}, Manthan from Webiox following up after sharing the live examples for ${bizName}. Did you get a quick glance at the flow?"`,
        `"Hello ${owner}, touching base after our ${lastDateStr} conversation ('${shortTopic}') — curious which part of the live demo stood out most for ${bizName}?"`,
      ]);
      fEngHook = `"Specifically on ${proofDisplay}, notice how fast pages open on mobile and route buyers straight into WhatsApp with full context."`;
      fEngProblem = `Without customizing that flow specifically around ${bizName}'s services and ${locality} audience, visitors drop off before messaging.`;
      fEngSolution = `We adapt that exact architecture for ${bizName} with ${buildSummary.split('+')[0].trim()} and zero third-party clutter.`;
      fEngProof = `"Backed by live deployments like ${proofDisplay}."`;
      fEngClose = `"What's one thing you'd like added or adjusted for ${bizName} so I can send the final timeline and kickoff plan today?"`;
    } else if (isMeeting) {
      fGujOpen = pickVariant(seed + 'fgm', [
        `"Namaste ${owner}, Manthan bolu chu Webiox mathi! Aapdo ${followupLabel || 'scheduled call / meeting'} fix hato ('${shortTopic}') — aaje ${bizName} mate final blueprint discuss karva ready cho?"`,
        `"Jay Shree Krishna ${owner}, aapni scheduled vaat mujab call karyo che — ${bizName} na next step mate 3-4 minute vaat kari laiye?"`,
      ]);
      fGujHook = `"Chheli vaatchit pachi me ${bizName} mate exact architecture plan taiyar rakhvama aavyo che (${proofHook || category})."`;
      fGujProblem = `Aapde vaat kari hati e pramane, delay thava thi roz ni local inquiries compete karta loko pase shift thai rahi che.`;
      fGujSolution = `Aaje aapde decide kariye to 7-10 divas ma ${buildSummary.split('+')[0].trim()} live thai jaay — ane tamaro staff zero tension sathe lead handle kari sake.`;
      fGujProof = `"Live proof tarike ${proofDisplay} tamari same che j."`;
      fGujClose = `"To ${owner}, aa week ma project start karva mate kayo step baki che — partner discussion ke quick Zoom walkthrough?"`;

      fEngOpen = pickVariant(seed + 'fem', [
        `"Hello ${owner}, Manthan calling as scheduled for ${followupLabel || 'our follow-up'} regarding '${shortTopic}'. Ready for a focused 3-minute walkthrough for ${bizName}?"`,
        `"Hi ${owner}, following up on our scheduled discussion for ${bizName} — I have the execution plan ready based on our last talk."`,
      ]);
      fEngHook = `"Since our last conversation on ${lastDateStr}, I aligned the exact deliverables around ${bizName}'s workflow in ${locality}."`;
      fEngProblem = `Every week delayed leaves high-intent buyers in ${city} bouncing to competitors or stuck in unorganized DMs.`;
      fEngSolution = `We can ship ${buildSummary.split('+')[0].trim()} in a fast sprint and connect every inquiry directly to your phone.`;
      fEngProof = `"Same proven build quality as ${proofDisplay}."`;
      fEngClose = `"Shall we finalize the milestone scope today and lock your launch slot for this week?"`;
    } else {
      fGujOpen = pickVariant(seed + 'fgc', [
        `"Namaste ${owner}, Manthan bolu chu Webiox Surat mathi! Chhele ${lastDateStr} na aapni '${shortTopic}' par vaat thai hati — eno next step check karva Follow-up Call #${callNumber} karyo che."`,
        `"Jay Shree Krishna ${owner}, kem cho? Hu Manthan Webiox mathi — tamari sathe ${lastDateStr} na ${bizName} vishe vaat thai hati, tena par ek navo update ane clear plan layi ne aavyo chu."`,
        `"Hello ${owner}, Manthan here from Webiox! Aapni pichhli vaat ('${shortTopic}') pachi ${bizName} mate me ek bespoke setup note ready kari che — 2 minute free cho?"`,
      ]);
      fGujHook = `"${bizName} mate aapde je discuss karyu tu — '${shortTopic}' — tena par focus kari ne tamara ${proofHook || category} trust ne direct booking ma badalvanu che."`;
      fGujProblem = `Aapne khabar che ke ${locality} ma competition vadhi rahyu che — jo customer ne turant clean info ane instant booking na male to lead thandi padi jaay che.`;
      fGujSolution = `Pichhli vaat pramane, ${bizName} mate ${buildSummary.split('+')[0].trim()} mukhyatvethi kaam karse — saral interface ane WhatsApp automation sathe.`;
      fGujProof = `"Aa j type no live benchmark tame ${proofDisplay} par joi sako cho."`;
      fGujClose = pickVariant(seed + 'fgcl', [
        `"Aapni aaj ni vaat par thi hu WhatsApp par custom 3-point blueprint mokli dau? Paachhu call kyare karu — aaje saanje ke kaale?"`,
        `"Ek nano 5-minute demo screen-share kariye athva WhatsApp par crisp checklist moklu — tamare su easy padse?"`,
      ]);

      fEngOpen = pickVariant(seed + 'fec', [
        `"Hello ${owner}, Manthan from Webiox following up on our ${lastDateStr} call regarding '${shortTopic}' for ${bizName}. Got 2 quick minutes?"`,
        `"Hi ${owner}, circling back for Follow-up #${callNumber} on ${bizName} — after our talk about '${shortTopic}', I refined a sharper rollout plan for you."`,
        `"Good day ${owner}, Manthan here from Webiox Digital Solution. Touching base right after '${shortTopic}' so we keep momentum moving on ${bizName}."`,
      ]);
      fEngHook = `"Building directly on what you shared ('${shortTopic}'), ${bizName} has an immediate win in ${locality} given your ${proofHook || category} traction."`;
      fEngProblem = `Right now without resolving that workflow gap, warm prospects still end up waiting on manual replies or drifting away.`;
      fEngSolution = `Tailored directly to our last conversation: we implement ${buildSummary.split('+')[0].trim()} with fast mobile UX and automated WhatsApp follow-through.`;
      fEngProof = `"We've proven this exact architecture live at ${proofDisplay}."`;
      fEngClose = pickVariant(seed + 'fecl', [
        `"I'll drop this tailored summary on WhatsApp right after our call — would you prefer reviewing timeline details tomorrow morning or later today?"`,
        `"Let's lock the next small step: 5-minute live walkthrough or a tailored quote PDF on WhatsApp — which helps you decide faster?"`,
      ]);
    }

    const gujFollowupScript = [
      `1. Trust Open:\n${fGujOpen}`,
      `2. Local Hook:\n${fGujHook}`,
      `3. Tell the Problem:\n"${fGujProblem}"`,
      `4. See the Solution:\n"${fGujSolution}"`,
      `5. Local Proof:\n${fGujProof}`,
      `6. Easy Close:\n${fGujClose}`,
    ].join('\n\n');

    const engFollowupScript = [
      `1. Trust Open:\n${fEngOpen}`,
      `2. Local Hook:\n${fEngHook}`,
      `3. Tell the Problem:\n"${fEngProblem}"`,
      `4. See the Solution:\n"${fEngSolution}"`,
      `5. Local Proof:\n${fEngProof}`,
      `6. Easy Close:\n${fEngClose}`,
    ].join('\n\n');

    return {
      leadFacts: followupFacts.join('\n'),
      whatToBuild: buildParts.join('\n'),
      callScript: gujFollowupScript,
      callScriptEnglish: engFollowupScript,
      callScriptGujarati: gujFollowupScript,
      matchedLinks: sampleLinks,
      isFollowupScript: true,
      callNumber,
      stageLabel: `Follow-up Call #${callNumber}`,
    };
  }

  const gujOpen = pickVariant(seed + 'go', [
    `"Namaste ${owner}, kem cho? Hu Manthan bolu chu, Webiox Surat mathi. Kaale ${bizName} mate WhatsApp par ek nano reference moklyu tu — khali 45 second vaat thai sake?"`,
    `"Jay Shree Krishna ${owner}! Hu Manthan vaat karu chu Webiox Digital Solution mathi. Tamari ${locality} wali ${bizName} vishe ek kaam no idea share karvo hato — 1 minute free cho?"`,
    `"Hello ${owner}, Manthan here from Webiox Digital Solution. Tamari ${category} business ${bizName} mate ek quick technical observation hati — 1 minute aapi sako?"`,
    `"Namaste ${owner}, Surat thi Manthan bolu chu Webiox Digital Solution mathi. Me ${bizName} ni online presence check kari — ek nano suggestion aapvu hatu, free cho?"`,
  ]);

  const gujHook = proofHook
    ? pickVariant(seed + 'gh', [
        `"Me check karyu ke ${locality} ma ${bizName} ne ${proofHook} che — customer bharoso etlo jabardast banavyo che tame!"`,
        `"Google Maps par ${bizName} no record joyo (${proofHook}) — aa level ni reputation ${city} ma bau ocha loko pase hoy che."`,
        `"Tamari ${category} category ma ${bizName} pase ${proofHook} che — e clear batave che ke client tamara kaam thi khush che."`,
      ])
    : `"Me haal j ${locality} ma ${bizName} ni profile joi — tamaru ${category} kaam saru chali rahyu che."`;

  const gujProof = ownWork.length
    ? `"Ame aa j line ma Gujarat na clients mate live system banavi che — jem ke ${proofDisplay}."`
    : `"Aa j type no clean experience tame ${proofDisplay} (reference design) par pan check kari sako cho."`;

  const gujClose = pickVariant(seed + 'gc', [
    `"Hu tamne WhatsApp par 2-minute no live demo link moklu? Jo kaam nu lage to kaale 5 minute call par discuss kariye — sawar ke saanje kayo time barabar rahe?"`,
    `"Bas 2 minute tamara phone ma aa live example kholi ne joo — pasand aave to aapde ${bizName} mate exact cost & timeline share karu, chalse?"`,
    `"Tamara free time ma ek vaar live demo link WhatsApp par check kari jojo — kaale 11 vage ke 4 vage call par vaat kariye?"`,
  ]);

  const engOpen = pickVariant(seed + 'eo', [
    `"Hello ${owner}, Manthan calling from Webiox Digital Solution (${portfolioMatch.agencyUrl}). I noticed ${bizName} in ${locality} and dropped a quick note — can I take 45 seconds?"`,
    `"Hi ${owner}, this is Manthan from Webiox. I was reviewing top ${category} businesses in ${city} and had a specific tech upgrade idea for ${bizName} — got a quick minute?"`,
    `"Good day ${owner}, Manthan here from Webiox Digital Solution. We build custom systems for ${portfolioMatch.categoryLabel} — may I share one quick gap I spotted for ${bizName}?"`,
    `"Hello ${owner}, Manthan from Webiox reaching out directly. I checked ${bizName}'s digital presence in ${locality} and spotted an easy conversion upgrade — free for 45 seconds?"`,
  ]);

  const engHook = proofHook
    ? pickVariant(seed + 'eh', [
        `"${bizName} already stands out in ${locality} with ${proofHook} — you've clearly earned strong organic customer trust."`,
        `"Having ${proofHook} in ${city} puts ${bizName} ahead of most local ${category} competitors on credibility."`,
      ])
    : `"${bizName} has built a solid presence in ${locality} for ${category}."`;

  const engProof = ownWork.length
    ? `"We engineered this exact live setup for clients like ${proofDisplay}."`
    : `"You can preview a live benchmark of this exact flow at ${proofDisplay}."`;

  const engClose = pickVariant(seed + 'ec', [
    `"Can I send a 2-minute live walkthrough link on WhatsApp right now so you can check it between calls, and we connect tomorrow for 5 minutes?"`,
    `"If you're open, I'll text you the live demo link + a 3-point plan for ${bizName} on WhatsApp — would morning or evening work better for a quick chat?"`,
    `"Let me send one live demo link on WhatsApp so you can inspect the mobile speed yourself — shall we reconnect briefly tomorrow?"`,
  ]);

  const gujaratiScript = [
    `1. Trust Open:\n${gujOpen}`,
    `2. Local Hook:\n${gujHook}`,
    `3. Tell the Problem:\n"${gujProblem}"`,
    `4. See the Solution:\n"${gujSolution}"`,
    `5. Local Proof:\n${gujProof}`,
    `6. Easy Close:\n${gujClose}`,
  ].join('\n\n');

  const englishScript = [
    `1. Trust Open:\n${engOpen}`,
    `2. Local Hook:\n${engHook}`,
    `3. Tell the Problem:\n"${engProblem}"`,
    `4. See the Solution:\n"${engSolution}"`,
    `5. Local Proof:\n${engProof}`,
    `6. Easy Close:\n${engClose}`,
  ].join('\n\n');

  return {
    leadFacts: factLines.join('\n'),
    whatToBuild: buildParts.join('\n'),
    callScript: gujaratiScript,
    callScriptEnglish: englishScript,
    callScriptGujarati: gujaratiScript,
    matchedLinks: sampleLinks,
    isFollowupScript: false,
    callNumber: 1,
    stageLabel: 'First Call',
  };
};

export const formatReminderTimeDisplay = (timeStr = '') => {
  const match = String(timeStr || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return '';
  let h = parseInt(match[1], 10);
  const m = match[2];
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${m} ${suffix}`;
};

export const getNextMondayDateStr = () => {
  const d = new Date();
  const day = d.getDay();
  const daysUntilMonday = ((8 - day) % 7) || 7;
  d.setDate(d.getDate() + daysUntilMonday);
  return d.toLocaleDateString('en-CA');
};

export const parseScheduleFromNoteText = (rawText = '') => {
  const text = String(rawText || '').trim();
  if (!text) {
    return { followupDate: '', followupTime: '', followupLabel: '', followupImportant: false, matched: false };
  }

  let followupTime = '';
  // Match "7 pm", "7:30 pm", "7pm", "10:15 am", "7 o'clock", or "19:00"
  const amPmMatch = text.match(/\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)\b/i);
  if (amPmMatch) {
    let h = parseInt(amPmMatch[1], 10);
    const m = amPmMatch[2] || '00';
    const mer = amPmMatch[3].replace(/\./g, '').toLowerCase();
    if (mer === 'pm' && h < 12) h += 12;
    if (mer === 'am' && h === 12) h = 0;
    followupTime = `${String(h).padStart(2, '0')}:${m}`;
  } else {
    const milMatch = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    if (milMatch) {
      followupTime = `${String(parseInt(milMatch[1], 10)).padStart(2, '0')}:${milMatch[2]}`;
    } else {
      const contextualHour = text.match(/\b(?:at|@|around|on|by)\s+(1[0-2]|[1-9])\b/i);
      if (contextualHour) {
        let h = parseInt(contextualHour[1], 10);
        if (/evening|night|saanje|pm/i.test(text) || (h >= 1 && h <= 7 && !/morning|saware|am/i.test(text))) {
          if (h < 12) h += 12;
        }
        followupTime = `${String(h).padStart(2, '0')}:00`;
      }
    }
  }

  let followupDate = '';
  const toLocalYmd = (dateObj) => dateObj.toLocaleDateString('en-CA');
  const now = new Date();

  if (/\btoday\b|\baaje\b|\baaj\b|\btonight\b|\bthis evening\b/i.test(text)) {
    followupDate = toLocalYmd(now);
  } else if (/\btomorrow\b|\bkaale\b|\bkal\b/i.test(text)) {
    const d = new Date(now);
    d.setDate(d.getDate() + 1);
    followupDate = toLocalYmd(d);
  } else if (/\bday after tomorrow\b|\bparame\b|\bparso\b/i.test(text)) {
    const d = new Date(now);
    d.setDate(d.getDate() + 2);
    followupDate = toLocalYmd(d);
  } else {
    const offsetMatch = text.match(/\b(?:in|after|\+)\s*(\d{1,2})\s*days?\b/i);
    if (offsetMatch) {
      const d = new Date(now);
      d.setDate(d.getDate() + parseInt(offsetMatch[1], 10));
      followupDate = toLocalYmd(d);
    } else {
      const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
      const dayMatch = text.match(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i);
      if (dayMatch) {
        const targetDay = weekdays.indexOf(dayMatch[1].toLowerCase());
        const d = new Date(now);
        const diff = ((targetDay - d.getDay() + 7) % 7) || 7;
        d.setDate(d.getDate() + diff);
        followupDate = toLocalYmd(d);
      } else {
        const ymdMatch = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
        if (ymdMatch) {
          followupDate = ymdMatch[0];
        }
      }
    }
  }

  // If user typed a specific time like "call at 7 pm" without a date word, default date to Today
  if (followupTime && !followupDate) {
    followupDate = toLocalYmd(now);
  }

  const isMeetingCue = /\b(meeting|meet|demo|visit|zoom|gmeet|office)\b/i.test(text);
  const isUrgentCue = /\b(urgent|emergency|important|priority|critical|must call)\b/i.test(text);
  const isScheduledTimeCall = Boolean(followupTime);

  let followupLabel = '';
  if (isMeetingCue) {
    followupLabel = isUrgentCue ? 'Urgent Client Meeting' : 'Client Meeting';
  } else if (isUrgentCue) {
    followupLabel = followupTime ? `Urgent Call (${formatReminderTimeDisplay(followupTime)})` : 'Urgent Call';
  } else if (isScheduledTimeCall) {
    followupLabel = `Scheduled Call (${formatReminderTimeDisplay(followupTime)})`;
  }

  const followupImportant = Boolean(isMeetingCue || isUrgentCue || isScheduledTimeCall);
  const matched = Boolean(followupDate || followupTime || followupImportant);

  return {
    followupDate,
    followupTime,
    followupLabel,
    followupImportant,
    matched,
  };
};

export const isNoWebsiteLead = (lead) => {
  const raw = String(lead?.website || '').trim().toLowerCase();
  if (!raw) return true;
  if (/^(none|no\s*website|na|n\/a|-|—|instagram\s*only|ig\s*only|wa\s*group\s*only|yt\s*only)$/i.test(raw)) {
    return true;
  }
  return /carshops\.app|grexa\.site|sites\.google\.com|linktr\.ee|bio\.link/i.test(raw);
};

export const buildDemoLinksWhatsAppMessage = (lead) => {
  const name = (lead?.name || '').trim() || 'your business';
  const owner = getCleanOwnerName(lead?.ownerName) || `${name} team`;
  const portfolioMatch = getMatchingPortfolioLinks(
    lead?.businessType,
    lead?.source,
    lead?.socials?.summary
  );
  const links = (portfolioMatch.links || []).slice(0, 3);
  const linkLines = links.map((l) => `• ${l.title}: ${l.url}`);
  if (!linkLines.some((line) => line.includes(portfolioMatch.agencyUrl))) {
    linkLines.push(`• Webiox Agency: ${portfolioMatch.agencyUrl}`);
  }

  return [
    `Namaste ${owner}, Manthan here from Webiox Digital Solution.`,
    '',
    `Sharing live ${portfolioMatch.categoryLabel} demos for ${name}:`,
    ...linkLines,
    '',
    `Please check speed and mobile look — let me know which layout fits ${name} best!`,
    `— Manthan, Webiox`,
  ].join('\n');
};

export const buildGentleNudgeWhatsAppMessage = (lead, lang = 'english') => {
  const isGujarati = String(lang || 'english').toLowerCase() === 'gujarati';
  const name = (lead?.name || '').trim() || (isGujarati ? 'તમારો બિઝનેસ' : 'your business');
  const owner = getCleanOwnerName(lead?.ownerName) || (isGujarati ? `${name} ટીમ` : `${name} team`);
  const city = (lead?.city || '').trim();
  const rating = lead?.socials?.rating ? `${String(lead.socials.rating).replace(/(\/.*|out of.*)/gi, '').trim()}★` : '';
  const portfolioMatch = getMatchingPortfolioLinks(lead?.businessType, lead?.source, lead?.socials?.summary);
  const primaryLink = portfolioMatch.links?.[0]?.url || portfolioMatch.agencyUrl;

  if (isGujarati) {
    return [
      `નમસ્તે ${owner}, કેમ છો? હું મંથન — Webiox સુરત માંથી.`,
      '',
      `• ${name}${rating ? ` (${rating} રેટિંગ)` : ''} માટે મોકલેલા ડેમો કોન્સેપ્ટ પર એક નાનું ફોલો-અપ.`,
      `• લાઈવ રેફરન્સ લિંક: ${primaryLink}`,
      '',
      `આજે કે કાલે જ્યારે ફ્રી હોય ત્યારે માત્ર 2 મિનિટ વાત કરી શકીએ?`,
      `— મંથન, Webiox`,
    ].join('\n');
  }

  return [
    `Namaste ${owner}, Manthan here from Webiox${city ? ` (Surat)` : ''}.`,
    '',
    `• Gentle follow-up on the demo concept I shared for ${name}${rating ? ` (${rating} rated)` : ''}.`,
    `• Live reference link: ${primaryLink}`,
    '',
    `Can we do a quick 2-minute call today or tomorrow whenever you are free?`,
    `— Manthan, Webiox`,
  ].join('\n');
};

export const buildPostCallSummaryWhatsAppMessage = (lead, lang = 'english') => {
  const isGujarati = String(lang || 'english').toLowerCase() === 'gujarati';
  const name = (lead?.name || '').trim() || (isGujarati ? 'તમારો બિઝનેસ' : 'your business');
  const owner = getCleanOwnerName(lead?.ownerName) || (isGujarati ? `${name} ટીમ` : `${name} team`);
  const whatToBuild = (lead?.socials?.whatToBuild || '').trim();
  const portfolioMatch = getMatchingPortfolioLinks(lead?.businessType, lead?.source, lead?.socials?.summary);
  const demoUrl = portfolioMatch.links?.[0]?.url || portfolioMatch.agencyUrl;

  const summaryScope = whatToBuild
    ? whatToBuild.split('\n')[0].trim()
    : (isGujarati ? `${name} માટે કસ્ટમ મોબાઈલ વેબસાઇટ + WhatsApp CRM સિસ્ટમ` : `Custom mobile-first website + automated WhatsApp lead flow for ${name}`);

  if (isGujarati) {
    return [
      `નમસ્તે ${owner}, હમણાં ફોન પર વાત કરવા બદલ ખૂબ આભાર!`,
      '',
      `આપણી વાત મુજબ ${name} માટેનો પ્લાન:`,
      `• પ્લાન: ${summaryScope}`,
      `• લાઈવ ડેમો લિંક: ${demoUrl}`,
      `• પોર્ટફોલિયો: ${portfolioMatch.portfolioUrl}`,
      '',
      `એકવાર ડેમો ચેક કરીને "Yes" રિપ્લાય કરશો એટલે હું આગળનું કોટેશન અને ટાઈમલાઈન મોકલું.`,
      `— મંથન, Webiox`,
    ].join('\n');
  }

  return [
    `Namaste ${owner}, thank you for speaking with me just now!`,
    '',
    `As discussed for ${name}, quick recap:`,
    `• Plan: ${summaryScope}`,
    `• Live Demo Reference: ${demoUrl}`,
    `• Portfolio: ${portfolioMatch.portfolioUrl}`,
    '',
    `Reply "Yes" when you've seen the demo and I'll share exact timeline & quote.`,
    `— Manthan, Webiox`,
  ].join('\n');
};

export const buildMiniProposalWhatsAppMessage = (lead, lang = 'english') => {
  const isGujarati = String(lang || 'english').toLowerCase() === 'gujarati';
  const name = (lead?.name || '').trim() || (isGujarati ? 'તમારો બિઝનેસ' : 'your business');
  const owner = getCleanOwnerName(lead?.ownerName) || (isGujarati ? `${name} ટીમ` : `${name} team`);
  const category = (lead?.businessType || '').trim();
  const whatToBuild = (lead?.socials?.whatToBuild || '').trim();
  const portfolioMatch = getMatchingPortfolioLinks(category, lead?.source, lead?.socials?.summary);
  const topLinks = (portfolioMatch.links || []).slice(0, 2);

  const scopeItems = whatToBuild
    ? whatToBuild
        .split(/\n|\s*\+\s*/)
        .map((s) => s.replace(/^[•\-*]\s*/, '').trim())
        .filter((s) => s && !/^(Our Live Work|Design Reference):/i.test(s))
        .slice(0, 4)
    : (isGujarati
      ? [
          `${name} માટે કસ્ટમ ફાસ્ટ વેબસાઇટ`,
          `સીધું WhatsApp અને ઓનલાઈન ઇન્ક્વાયરી કેપ્ચર`,
          `Google Maps અને મોબાઈલ સ્પીડ ઓપ્ટિમાઇઝેશન`,
        ]
      : [
          `Custom fast Next.js website tailored for ${name}`,
          `Direct WhatsApp & instant inquiry capture`,
          `Google Maps & mobile-first speed optimization`,
        ]);

  const linkLines = topLinks.map((l) => `• ${l.title}: ${l.url}`);
  if (linkLines.length === 0) {
    linkLines.push(`• Agency & Work: ${portfolioMatch.agencyUrl}`);
  }

  if (isGujarati) {
    return [
      `*WEBIOX ટેક પ્રપોઝલ — ${name.toUpperCase()}*`,
      `બિઝનેસ / ઓનર: ${owner}${category ? ` (${category})` : ''}`,
      '',
      `*અમે શું બનાવી આપીશું:*`,
      ...scopeItems.map((item) => `• ${item}`),
      '',
      `*લાઈવ ક્લાયન્ટ પ્રૂફ:*`,
      ...linkLines,
      `• વેબસાઇટ: ${portfolioMatch.agencyUrl}`,
      '',
      `*ડિલિવરી અને સેટઅપ:*`,
      `• ફાસ્ટ ડિલિવરી: 5–10 દિવસ (ફુલ સેટઅપ + મોબાઈલ CRM તૈયાર)`,
      `• કોઈ એડ્સ પિચ નહીં — માત્ર પ્યોર ટેક અને ઓટોમેશન`,
      '',
      `ફાઈનલ સ્કોપ અને બજેટ નક્કી કરવા 5 મિનિટ કોલ પર વાત કરીએ?`,
      `— મંથન, Webiox Digital Solution`,
    ].join('\n');
  }

  return [
    `*WEBIOX TECH PROPOSAL — ${name.toUpperCase()}*`,
    `Prepared for: ${owner}${category ? ` (${category})` : ''}`,
    '',
    `*What We Will Build:*`,
    ...scopeItems.map((item) => `• ${item}`),
    '',
    `*Live Client Proof:*`,
    ...linkLines,
    `• Agency: ${portfolioMatch.agencyUrl}`,
    '',
    `*Delivery & Setup:*`,
    `• Fast turnaround: 5–10 days (full setup + mobile CRM ready)`,
    `• Zero ads pitch — pure tech & customer automation`,
    '',
    `Shall we lock a quick 5-min call to finalize scope & exact budget?`,
    `— Manthan, Webiox Digital Solution`,
  ].join('\n');
};

export const CALL_FOLLOWUP_TOPICS = [
  { key: 'pricing', label: '💰 Pricing & Timeline' },
  { key: 'demos', label: '🎯 Matching Demos' },
  { key: 'features', label: '⚙️ Custom Features' },
  { key: 'payment', label: '💳 Booking & Payment' },
  { key: 'meeting', label: '📅 Next Call / Meeting' },
];

const isGenericInternalLog = (text = '') => {
  const lower = String(text || '').trim().toLowerCase();
  if (!lower) return true;
  return /^(called\s*[—-]?\s*no response|didn'?t pick|busy right now|not interested|sent webiox demo|contacted on whatsapp|we talk with sir|send detail|follow-?up)/i.test(lower);
};

export const buildCallBasedWhatsAppMessage = (lead, callDiscussion = '', lang = 'english', selectedTopics = [], customLinks = []) => {
  const isGujarati = String(lang || 'english').toLowerCase() === 'gujarati';
  const logs = Array.isArray(lead?.callLogs) ? lead.callLogs : [];
  const latestNote = logs.length > 0 ? String(logs[logs.length - 1]?.note || '').trim() : '';
  const discussion = String(callDiscussion || latestNote || '').trim();
  if (isSelfDriveCarRentalLead(lead)) {
    return buildCarRentalWhatsAppMessage(lead, isGujarati ? 'gujarati' : 'english', customLinks, discussion);
  }
  const name = (lead?.name || '').trim() || (isGujarati ? 'તમારો બિઝનેસ' : 'your business');
  const owner = cleanOwnerGreeting(lead, isGujarati);
  const catLower = `${lead?.businessType || ''} ${discussion}`.toLowerCase();
  const topicSet = new Set(Array.isArray(selectedTopics) ? selectedTopics : []);

  // Auto-detect topics from natural keywords inside callDiscussion (never paste raw CRM tags)
  if (/price|cost|quote|budget|rate|charge|rupee|fees|timeline|day|week|ખર્ચ|ભાવ|કેટલા/i.test(discussion)) {
    topicSet.add('pricing');
  }
  if (/demo|sample|example|portfolio|link|work|site|website|ડેમો|લિંક/i.test(discussion)) {
    topicSet.add('demos');
  }
  if (/emi|filter|catalog|stock|inventory|calendar|booking|slot|crm|whatsapp|custom|feature|ફીચર|બુકિંગ/i.test(discussion)) {
    topicSet.add('features');
  }
  if (/pay|upi|razorpay|advance|token|nri|પેમેન્ટ/i.test(discussion)) {
    topicSet.add('payment');
  }
  if (/call|meet|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|pm|am|time|મીટિંગ|કોલ/i.test(discussion) || lead?.followupDate) {
    topicSet.add('meeting');
  }
  if (topicSet.size === 0) {
    topicSet.add('features');
    topicSet.add('demos');
  }

  const portfolioMatch = getMatchingPortfolioLinks(
    lead?.businessType,
    lead?.source,
    `${lead?.socials?.summary || ''} ${discussion}`
  );
  const linkLines = formatCleanLinkLines(portfolioMatch, isGujarati, 2, customLinks, lead?.businessType || name);

  const nextSchedule = lead?.followupDate
    ? `${new Date(lead.followupDate).toLocaleDateString()}${lead.followupTime ? ` (${formatReminderTimeDisplay(lead.followupTime)})` : ''}`
    : '';

  const points = [];

  if (topicSet.has('features')) {
    if (/emi/i.test(catLower)) {
      points.push(
        isGujarati
          ? `• સ્માર્ટ ફિલ્ટર સાથે સરળ EMI કેલ્ક્યુલેટર અને લાઈવ સ્ટોક શોકેસ`
          : `• Smart inventory filters paired with a built-in EMI calculator`
      );
    }
    if (/car|auto|motor|self.?drive|rental/i.test(catLower)) {
      points.push(
        isGujarati
          ? `• ગ્રાહક સીધા મોબાઈલમાં ગાડીની ઉપલબ્ધતા અને ડિટેલ્સ જોઈ WhatsApp કરી શકે`
          : `• Mobile-first showroom view so buyers check availability & inquire in 1 tap`
      );
    } else if (/astro|tarot|vastu|jyotish|numerolog/i.test(catLower)) {
      points.push(
        isGujarati
          ? `• ઓનલાઈન સ્લોટ બુકિંગ, Google કેલેન્ડર સિંક અને ઓટોમેટિક WhatsApp રિમાઈન્ડર`
          : `• Automated consultation slot booking synced with Calendar & WhatsApp alerts`
      );
    } else {
      points.push(
        isGujarati
          ? `• ${name} માટે કસ્ટમ ફાસ્ટ વેબસાઇટ અને સીધું WhatsApp ઇન્ક્વાયરી ઓટોમેશન`
          : `• Custom fast website built specifically for ${name}'s inquiry & booking flow`
      );
    }
  }

  if (topicSet.has('payment')) {
    points.push(
      isGujarati
        ? `• ઓનલાઈન UPI / Razorpay પેમેન્ટ અને ટોકન બુકિંગની સુવિધા`
        : `• Direct Razorpay / UPI payment integration for instant paid bookings`
    );
  }

  if (topicSet.has('pricing')) {
    points.push(
      isGujarati
        ? `• સ્કોપ ફાઈનલ થતા માત્ર 5–10 દિવસમાં કમ્પ્લીટ સેટઅપ અને લાઈવ ટ્રેનિંગ`
        : `• Complete custom build & mobile CRM setup delivered in 5–10 days`
    );
  }

  if (topicSet.has('meeting') && nextSchedule) {
    points.push(
      isGujarati
        ? `• આગામી કોલ / મીટિંગ: ${nextSchedule}${lead.followupLabel ? ` — ${lead.followupLabel}` : ''}`
        : `• Next Call / Meeting: ${nextSchedule}${lead.followupLabel ? ` — ${lead.followupLabel}` : ''}`
    );
  }

  // Only include clean client-safe discussion snippet if user typed real details in matching language
  const hasCleanCustomDetails = discussion && !isGenericInternalLog(discussion) && discussion.length >= 12;
  if (hasCleanCustomDetails && (!isGujarati || containsGujaratiScript(discussion))) {
    points.unshift(
      isGujarati
        ? `• ખાસ નોંધ: ${discussion}`
        : `• Discussed Point: ${discussion}`
    );
  }

  const isCarDealer = isCarDealerLead(lead);

  if (isGujarati) {
    const guPdfBlock = isCarDealer
      ? ['', `📄 *શોરૂમ પ્રપોઝલ PDF (7 પેજ - ગુજરાતી):*`, getCarDealerProposalPdf('gujarati').publicUrl]
      : [];
    return [
      `જય શ્રી કૃષ્ણ ${owner}, હમણાં ફોન પર આપણી સરસ વાત થઈ એ મુજબ Webiox (સુરત) માંથી મંથન.`,
      '',
      `*આપની જરૂરિયાત મુજબ વિગત:*`,
      ...points,
      '',
      `*લાઈવ પ્રોજેક્ટ્સ અને રેફરન્સ જુઓ:*`,
      ...linkLines,
      ...guPdfBlock,
      '',
      `એકવાર શાંતિથી ચેક કરીને જણાવશો — કોઈ ફેરફાર કે વધુ ડિટેલ્સ જોઈએ તો કહેજો.`,
      `— મંથન, Webiox`,
    ].join('\n');
  }

  const enPdfBlock = isCarDealer
    ? ['', `📄 *Complete Dealership Proposal PDF (7 Pages):*`, getCarDealerProposalPdf('english').publicUrl]
    : [];

  return [
    `Hi ${owner}, great speaking with you just now — Manthan here from Webiox Digital Solution.`,
    '',
    `*Key Takeaways & Plan for ${name}:*`,
    ...points,
    '',
    `*Live Reference Links:*`,
    ...linkLines,
    ...enPdfBlock,
    '',
    `Please take a look whenever free and let me know if you'd like any adjustments before we finalize!`,
    `— Manthan, Webiox`,
  ].join('\n');
};
