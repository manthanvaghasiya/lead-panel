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

export const buildWhatsAppUrl = (mobile, message = '') => {
  if (!mobile) return '';
  const numbers = extractMobileNumbers(mobile);
  const digits = numbers[0] || normalizeSinglePhoneDigits(mobile);
  if (!digits || digits.length < 10) return '';

  const e164 = digits.length === 10 ? `91${digits}` : digits;
  const query = message && String(message).trim()
    ? `?text=${encodeURIComponent(String(message).trim())}`
    : '';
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

export const getLeadWhatsAppMessage = (lead, lang = 'english') => {
  const targetLang = String(lang || 'english').toLowerCase() === 'gujarati' ? 'gujarati' : 'english';
  const savedEn = typeof lead?.socials?.whatsappMessage === 'string' ? lead.socials.whatsappMessage.trim() : '';
  const savedGu = typeof lead?.socials?.whatsappMessageGujarati === 'string' ? lead.socials.whatsappMessageGujarati.trim() : '';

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

export const openWhatsAppChat = (mobile, message = '') => {
  const url = buildWhatsAppUrl(mobile, message);
  if (!url) return false;
  window.open(url, '_blank', 'noopener,noreferrer');
  return true;
};

export const buildPersonalizedWhatsAppPitch = (lead, lang = 'english') => {
  const isGujarati = String(lang || 'english').toLowerCase() === 'gujarati';
  const name = (lead?.name || '').trim() || (isGujarati ? 'તમારો બિઝનેસ' : 'your business');
  const rawOwner = (lead?.ownerName || '').trim();
  let greetingName = isGujarati ? `${name} ટીમ` : `${name} team`;
  if (rawOwner) {
    const cleanedOwner = rawOwner
      .replace(/\/\s*management/i, '')
      .trim();
    if (cleanedOwner && !/^(management|owner|n\/a|na|-)$/i.test(cleanedOwner)) {
      greetingName = cleanedOwner;
    }
  }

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
  const sampleLinks = (portfolioMatch.links || []).slice(0, 2);
  const linkLines = [];
  if (sampleLinks.length > 0) {
    sampleLinks.forEach((l) => {
      if (isGujarati) {
        linkLines.push(`• ${l.isOwn ? 'અમારું લાઈવ કામ' : 'ડિઝાઇન રેફરન્સ'} (${l.title}): ${l.url}`);
      } else {
        linkLines.push(`• ${l.isOwn ? 'Live work' : 'Reference sample'}: ${l.url}`);
      }
    });
  }
  if (!linkLines.some((l) => l.includes(portfolioMatch.agencyUrl))) {
    linkLines.push(isGujarati ? `• અમારી વેબસાઇટ: ${portfolioMatch.agencyUrl}` : `• Agency: ${portfolioMatch.agencyUrl}`);
  }

  if (isGujarati) {
    const guProof = [];
    if (rating && reviews) guProof.push(`${rating}★ (${reviews} Google રિવ્યુ)`);
    else if (rating) guProof.push(`${rating}★ Google રેટિંગ`);
    if (igFollowers) guProof.push(`${igFollowers} Instagram ફોલોઅર્સ`);

    const noticedLine = guProof.length
      ? `${name}${city ? ` (${city})` : ''} પાસે ${guProof.join(' અને ')} છે — ${hasNoStandaloneSite ? 'પણ પોતાની અલગ બિઝનેસ વેબસાઇટ નથી.' : 'અને તેને વધુ ફાસ્ટ ઓનલાઈન સિસ્ટમથી ડબલ કરી શકાય છે.'}`
      : `${name}${city ? ` (${city})` : ''} ની પ્રોફાઇલ જોઈ — ${hasNoStandaloneSite ? 'પોતાની વેબસાઇટ ન હોવાથી ઘણી ઇન્ક્વાયરી મિસ થાય છે.' : 'બિઝનેસ માટે સ્માર્ટ ઓનલાઈન ઓટોમેશનની સારી તક છે.'}`;

    let guBuildLine = `અમે કોઈ એડ્સ કે માર્કેટિંગ નથી વેચતા — અમે ${name} માટે ફાસ્ટ મોબાઈલ વેબસાઇટ અને ઓટોમેટિક WhatsApp ઇન્ક્વાયરી CRM બનાવી આપીએ છીએ.`;
    if (/self.?drive|car\s*rental|wedding\s*car/i.test(catLower)) {
      guBuildLine = `અમે ${name} માટે લાઈવ ગાડી અવેલેબિલિટી કેલેન્ડર, ઓનલાઈન બુકિંગ અને ઓટોમેટિક WhatsApp એલર્ટ વાળી વેબસાઇટ બનાવી આપીએ છીએ.`;
    } else if (/car|auto|motor|showroom/i.test(catLower)) {
      guBuildLine = `અમે ટોપ કાર શોરૂમ્સ માટે લાઈવ સ્ટોક ફિલ્ટર, EMI કેલ્ક્યુલેટર અને WhatsApp CRM વાળું ડિજિટલ શોરૂમ બનાવીએ છીએ.`;
    } else if (/astro|tarot|vastu|jyotish|numerolog/i.test(catLower)) {
      guBuildLine = `અમે એપોઈન્ટમેન્ટ સ્લોટ બુકિંગ, ઓનલાઈન પેમેન્ટ (Razorpay/UPI) અને ઓટોમેટિક WhatsApp રિમાઈન્ડર વાળું કન્સલ્ટેશન પોર્ટલ બનાવીએ છીએ.`;
    } else if (/wedding|banquet|mandap|event|decor/i.test(catLower)) {
      guBuildLine = `અમે પ્રીમિયમ ઇવેન્ટ ગેલેરી, ડેટ અવેલેબિલિટી ચેક અને બજેટ-ફિલ્ટર્ડ WhatsApp ઇન્ક્વાયરી સિસ્ટમ બનાવી આપીએ છીએ.`;
    } else if (/bridal|saree|ethnic|boutique|fashion|lehenga/i.test(catLower)) {
      guBuildLine = `અમે ફાસ્ટ ડિજિટલ કેટલોગ, વિડિયો-કોલ એપોઈન્ટમેન્ટ બુકિંગ અને WhatsApp ઓર્ડર ફ્લો બનાવી આપીએ છીએ.`;
    } else if (/interior|architect|real\s*estate|property|estate/i.test(catLower)) {
      guBuildLine = `અમે પ્રોજેક્ટ પોર્ટફોલિયો, બજેટ/લોકેશન ફિલ્ટર અને સીધી સાઈટ-વિઝિટ WhatsApp બુકિંગ સિસ્ટમ બનાવી આપીએ છીએ.`;
    }

    const guLines = [
      `જય શ્રી કૃષ્ણ / નમસ્તે ${greetingName}, હું મંથન — Webiox Digital Solution (સુરત) માંથી.`,
      '',
      `• ખાસ નોંધ: ${noticedLine}`,
      `• અમે શું બનાવીએ છીએ: ${guBuildLine}`,
      '',
      `🔗 અમારા લાઈવ ઉદાહરણો:`,
      ...linkLines,
      '',
      `શું તમે 2 મિનિટ આ લાઈવ ડેમો જોઈ શકો? અનુકૂળ હોય તો કાલે 5 મિનિટ ફોન પર વાત કરીએ.`,
      `— મંથન, Webiox`,
    ];
    const guMsg = guLines.join('\n');
    return guMsg.length > 980 ? `${guMsg.slice(0, 977)}...` : guMsg;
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
    siteGap = proofParts.length ? (website ? ` (currently on ${website}, no own domain)` : ', yet no standalone website') : ' doesn\'t have a standalone website yet';
  } else if (website) {
    siteGap = ` (currently on ${website})`;
  }

  const proofSentence = proofParts.length
    ? `I noticed ${name} has ${proofParts.join(' and ')}${siteGap}.`
    : `I came across ${name}${businessType ? ` (${businessType})` : ''}${siteGap}.`;

  let solutionLine = 'We build fast custom websites & WhatsApp CRM workflows tailored for growth.';
  if (summary) {
    const pitchMatch = summary.match(/pitch\s+(.+)/i);
    if (pitchMatch && pitchMatch[1]) {
      const cleanedPitch = pitchMatch[1].replace(/\.$/, '').trim();
      solutionLine = `We build ${cleanedPitch}.`;
    } else {
      solutionLine = summary.length > 180 ? `${summary.slice(0, 177).trim()}...` : summary;
    }
  }

  const lines = [
    `Hi ${greetingName}, Manthan here from Webiox Digital Solution.`,
    '',
    `• What I noticed: ${proofSentence}`,
    `• What we build: ${solutionLine}`,
    '',
    `🔗 Examples:`,
    ...linkLines,
    '',
    `Worth a quick 2-min look? Happy to follow up on a short call tomorrow.`,
    `— Manthan, Webiox`,
  ];

  const msg = lines.join('\n');
  return msg.length > 980 ? `${msg.slice(0, 977)}...` : msg;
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
    label: 'Not Interested',
    note: 'Not looking for a website/CRM right now.',
    status: 'Lost',
    type: 'Lost',
    days: null,
  },
];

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
  } else if (/interior|architect|modular|kitchen|property|real\s*estate|estate/i.test(catLower)) {
    buildSummary = buildSummary || `Editorial Portfolio / Filterable Listing Portal + Budget & BHK Qualifier + Site-Visit Scheduling + WhatsApp CRM for ${bizName}.`;
    gujProblem = isIgOnly
      ? `Tame Maps thi loko ne Instagram par moklo cho — pan high-ticket client project photos, floor plans ane budget qualifier ek clean website par jova maange che.`
      : `High-budget clients Google par search kare tyare proper project showcase ane site-visit booking form na male to trust build thato nathi ane leads miss thay che.`;
    engProblem = `High-ticket prospects in ${locality} expect a credible project portfolio with structured BHK/budget filtering and direct site-visit scheduling — not scattered social links.`;
    gujSolution = `Ame ${bizName} mate clean project showcase + budget/requirement intake website banaviye chiye, jethi verified site-visit leads seedha CRM ma save thay.`;
    engSolution = `We build a crisp portfolio & project-inquiry platform for ${bizName} with budget/location filtering and instant WhatsApp site-visit alerts.`;
  } else if (/bridal|saree|ethnic|boutique|fashion|lehenga|closet|apparel|wear/i.test(catLower)) {
    buildSummary = buildSummary || `Online Bridal/Ethnic Lookbook & Catalog + Custom Inquiry / Video-Call Appointment + WhatsApp Order Flow for ${bizName}.`;
    gujProblem = isIgOnly
      ? `Instagram par ${igFollowers || 'saru'} audience hova chhata customers ne category, price range ke bridal appointment mate DM ma wait karvo pade che.`
      : `Bahar gaam ke NRI brides Google par search kare tyare proper digital catalog ke video-call styling booking na hova thi showroom sudhi pahochta nathi.`;
    engProblem = `Customers and NRI shoppers searching Google can't browse your latest collections by category/price or book a bridal video-call appointment without waiting on Instagram DMs.`;
    gujSolution = `Ame ${bizName} mate fast digital lookbook + WhatsApp catalog & bridal appointment site banaviye chiye jethi showroom visit ane online orders banne vadhe.`;
    engSolution = `We engineer a sleek digital catalog & appointment site for ${bizName} that turns Google and Instagram lookers into booked showroom visits and WhatsApp orders.`;
  } else if (/ceramic|tile|marble|granite|wholesale|hardware/i.test(catLower)) {
    buildSummary = buildSummary || `B2B / Architect Digital Product Catalog + Sq.Ft Area Estimator + Sample Request & Dealer WhatsApp CRM for ${bizName}.`;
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

  // Dynamic personalized proof & hooks seeded per lead so every script reads distinctly
  const seed = `${lead._id || ''}:${bizName}:${lead.mobile || ''}`;
  const proofPieces = [];
  if (rating && reviewsNum) proofPieces.push(`${rating} (${reviewsNum} reviews)`);
  else if (rating) proofPieces.push(`${rating} Google rating`);
  if (igFollowers) proofPieces.push(`${igFollowers} IG followers`);
  if (ytSubs) proofPieces.push(`${ytSubs} YouTube subscribers`);
  const proofHook = proofPieces.join(' + ');
  const proofDisplay = ownWork.length ? ownWork[0] : (refWork.length ? `${refWork[0]}` : portfolioMatch.agencyUrl);

  const gujOpen = pickVariant(seed + 'go', [
    `"Namaste ${owner}, kem cho? Hu Manthan bolu chu, Webiox Surat mathi. Kaale ${bizName} mate WhatsApp par ek nano reference moklyu tu — khali 45 second vaat thai sake?"`,
    `"Jay Shree Krishna ${owner}! Hu Manthan vaat karu chu Webiox Digital Solution mathi. Tamari ${locality} wali ${bizName} vishe ek kaam no idea share karvo hato — 1 minute free cho?"`,
    `"Hello ${owner}, Manthan here from Webiox Digital Solution. Tamari ${category} business ${bizName} mate ek quick technical observation hati — 1 minute aapi sako?"`,
  ]);

  const gujHook = proofHook
    ? pickVariant(seed + 'gh', [
        `"Me check karyu ke ${locality} ma ${bizName} ne ${proofHook} che — customer bharoso etlo jabardast banavyo che tame!"`,
        `"Google Maps par ${bizName} no record joyo (${proofHook}) — aa level ni reputation ${city} ma bau ocha loko pase hoy che."`,
      ])
    : `"Me haal j ${locality} ma ${bizName} ni profile joi — tamaru ${category} kaam saru chali rahyu che."`;

  const gujProof = ownWork.length
    ? `"Ame aa j line ma Gujarat na clients mate live system banavi che — jem ke ${proofDisplay}."`
    : `"Aa j type no clean experience tame ${proofDisplay} (reference design) par pan check kari sako cho."`;

  const gujClose = pickVariant(seed + 'gc', [
    `"Hu tamne WhatsApp par 2-minute no live demo link moklu? Jo kaam nu lage to kaale 5 minute call par discuss kariye — sawar ke saanje kayo time barabar rahe?"`,
    `"Bas 2 minute tamara phone ma aa live example kholi ne joo — pasand aave to aapde ${bizName} mate exact cost & timeline share karu, chalશે?"`,
  ]);

  const engOpen = pickVariant(seed + 'eo', [
    `"Hello ${owner}, Manthan calling from Webiox Digital Solution (${portfolioMatch.agencyUrl}). I noticed ${bizName} in ${locality} and dropped a quick note — can I take 45 seconds?"`,
    `"Hi ${owner}, this is Manthan from Webiox. I was reviewing top ${category} businesses in ${city} and had a specific tech upgrade idea for ${bizName} — got a quick minute?"`,
    `"Good day ${owner}, Manthan here from Webiox Digital Solution. We build custom systems for ${portfolioMatch.categoryLabel} — may I share one quick gap I spotted for ${bizName}?"`,
  ]);

  const engHook = proofHook
    ? `"${bizName} already stands out in ${locality} with ${proofHook} — you've clearly earned strong organic customer trust."`
    : `"${bizName} has built a solid presence in ${locality} for ${category}."`;

  const engProof = ownWork.length
    ? `"We engineered this exact live setup for clients like ${proofDisplay}."`
    : `"You can preview a live benchmark of this exact flow at ${proofDisplay}."`;

  const engClose = pickVariant(seed + 'ec', [
    `"Can I send a 2-minute live walkthrough link on WhatsApp right now so you can check it between calls, and we connect tomorrow for 5 minutes?"`,
    `"If you're open, I'll text you the live demo link + a 3-point plan for ${bizName} on WhatsApp — would morning or evening work better for a quick chat?"`,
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
  return d.toISOString().split('T')[0];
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

export const buildCallBasedWhatsAppMessage = (lead, callDiscussion = '', lang = 'english') => {
  const isGujarati = String(lang || 'english').toLowerCase() === 'gujarati';
  const name = (lead?.name || '').trim() || (isGujarati ? 'તમારો બિઝનેસ' : 'your business');
  const owner = getCleanOwnerName(lead?.ownerName) || (isGujarati ? `${name} ટીમ` : `${name} team`);
  const logs = Array.isArray(lead?.callLogs) ? lead.callLogs : [];
  const latestNote = logs.length > 0 ? String(logs[logs.length - 1]?.note || '').trim() : '';
  const discussion = String(callDiscussion || latestNote || '').trim();
  const whatToBuild = String(lead?.socials?.whatToBuild || '').trim();

  const portfolioMatch = getMatchingPortfolioLinks(
    lead?.businessType,
    lead?.source,
    `${lead?.socials?.summary || ''} ${discussion}`
  );
  const sampleLinks = (portfolioMatch.links || []).slice(0, 2);
  const linkLines = sampleLinks.map((l) =>
    isGujarati
      ? `• ${l.isOwn ? 'અમારું લાઈવ કામ' : 'રેફરન્સ ડેમો'} (${l.title}): ${l.url}`
      : `• ${l.isOwn ? 'Live Work' : 'Reference Demo'} (${l.title}): ${l.url}`
  );
  if (!linkLines.some((line) => line.includes(portfolioMatch.agencyUrl))) {
    linkLines.push(isGujarati ? `• વેબસાઇટ / પોર્ટફોલિયો: ${portfolioMatch.portfolioUrl}` : `• Portfolio: ${portfolioMatch.portfolioUrl}`);
  }

  const nextSchedule = lead?.followupDate
    ? `${new Date(lead.followupDate).toLocaleDateString()}${lead.followupTime ? ` ${formatReminderTimeDisplay(lead.followupTime)}` : ''}`
    : '';

  const points = [];
  if (discussion) {
    points.push(
      isGujarati
        ? `• આપણી કોલ પર થયેલી વાત મુજબ: ${discussion}`
        : `• As discussed on our call: ${discussion}`
    );
  } else {
    points.push(
      isGujarati
        ? `• આપણી ફોન પર થયેલી વાત મુજબ ${name} માટે આગળની જરૂરી ડિટેલ્સ શેર કરી રહ્યો છું.`
        : `• Following up on our phone call with the extra details discussed for ${name}.`
    );
  }

  if (whatToBuild) {
    const cleanScope = whatToBuild.split('\n')[0].trim();
    if (cleanScope) {
      points.push(
        isGujarati
          ? `• તમારા માટે સૂચવેલું સોલ્યુશન: ${cleanScope}`
          : `• Tailored Solution: ${cleanScope}`
      );
    }
  }

  if (/price|cost|quote|budget|rate|charge|rupee|fees/i.test(discussion)) {
    points.push(
      isGujarati
        ? `• કોટેશન અને ટાઈમલાઈન: રિક્વાયરમેન્ટ ફાઈનલ થતા 5–10 દિવસમાં કમ્પ્લીટ સેટઅપ આપીશું.`
        : `• Pricing & Timeline: Fast 5–10 day setup once scope is locked — happy to share exact quote on call.`
    );
  }

  if (nextSchedule) {
    points.push(
      isGujarati
        ? `• આગામી કોલ / મીટિંગ: ${nextSchedule}${lead.followupLabel ? ` (${lead.followupLabel})` : ''}`
        : `• Next Call / Follow-up: ${nextSchedule}${lead.followupLabel ? ` (${lead.followupLabel})` : ''}`
    );
  }

  if (isGujarati) {
    return [
      `નમસ્તે ${owner}, હમણાં ફોન પર વાત થઈ એ મુજબ Webiox Digital Solution માંથી મંથન.`,
      '',
      ...points,
      '',
      `🔗 સંબંધિત લિંક્સ / ડેમો:`,
      ...linkLines,
      '',
      `આ ચેક કરીને કોઈ ફેરફાર કે વધુ ડિટેલ્સ જોઈએ તો જણાવશો — આપણે આગળ ફાઈનલ કરીએ.`,
      `— મંથન, Webiox`,
    ].join('\n');
  }

  return [
    `Hi ${owner}, Manthan here from Webiox following up right after our phone call.`,
    '',
    ...points,
    '',
    `🔗 Relevant Links & Demos:`,
    ...linkLines,
    '',
    `Please take a look and let me know if you need any extra details or changes before we finalize!`,
    `— Manthan, Webiox`,
  ].join('\n');
};
