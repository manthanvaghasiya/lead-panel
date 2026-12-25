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

export const getLeadWhatsAppMessage = (lead) => {
  const custom = lead?.socials?.whatsappMessage;
  if (typeof custom === 'string' && custom.trim()) {
    return formatWhatsAppPointWise(custom.trim());
  }
  if (lead?.businessType && !/car|auto|motor|showroom|driving|vehicle/i.test(lead.businessType)) {
    return buildPersonalizedWhatsAppPitch(lead);
  }
  return defaultWhatsappMessage;
};

export const openWhatsAppChat = (mobile, message = '') => {
  const url = buildWhatsAppUrl(mobile, message);
  if (!url) return false;
  window.open(url, '_blank', 'noopener,noreferrer');
  return true;
};

export const buildPersonalizedWhatsAppPitch = (lead) => {
  const name = (lead?.name || '').trim() || 'your business';
  const rawOwner = (lead?.ownerName || '').trim();
  let greetingName = `${name} team`;
  if (rawOwner) {
    const cleanedOwner = rawOwner
      .replace(/\/\s*management/i, '')
      .trim();
    if (cleanedOwner && !/^(management|owner|n\/a|na|-)$/i.test(cleanedOwner)) {
      greetingName = cleanedOwner;
    }
  }

  const rating = (lead?.socials?.rating ?? lead?.rating ?? '').toString().trim();
  const reviews = (lead?.socials?.reviews ?? lead?.reviews ?? '').toString().trim();
  const rawIgFollowers = (lead?.socials?.instagramFollowers ?? lead?.instagramFollowers ?? '').toString().trim();
  const igFollowers = /unverified|ig blocked|ig link/i.test(rawIgFollowers) ? '' : rawIgFollowers;
  const website = (lead?.website || '').trim();
  const summary = (lead?.socials?.summary ?? lead?.summary ?? '').toString().trim();
  const businessType = (lead?.businessType || '').trim();
  const source = (lead?.source || '').trim();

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
  const wLower = website.toLowerCase();
  if (!website || /^none\b/i.test(wLower) || wLower === 'no website' || wLower === 'instagram only' || wLower === 'wa group only' || wLower === 'yt only') {
    siteGap = proofParts.length ? ', yet no standalone website' : ' doesn\'t have a standalone website yet';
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

  const portfolioMatch = getMatchingPortfolioLinks(businessType, source, summary);
  const sampleLinks = (portfolioMatch.links || []).slice(0, 2);
  const linkLines = [];
  if (sampleLinks.length > 0) {
    const ownLinks = sampleLinks.filter((l) => l.isOwn);
    const refLinks = sampleLinks.filter((l) => !l.isOwn);
    ownLinks.forEach((l) => linkLines.push(`• Live work: ${l.url}`));
    refLinks.forEach((l) => linkLines.push(`• Reference sample: ${l.url}`));
  }
  if (!linkLines.some((l) => l.includes(portfolioMatch.agencyUrl))) {
    linkLines.push(`• Agency: ${portfolioMatch.agencyUrl}`);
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

export const buildDefaultCallingKit = (lead) => {
  if (!lead) {
    return { leadFacts: '', whatToBuild: '', callScript: '', callScriptEnglish: '', callScriptGujarati: '', matchedLinks: [] };
  }
  const owner = getCleanOwnerName(lead.ownerName) || `${lead.name || 'sir'} team`;
  const bizName = lead.name || 'your business';
  const category = lead.businessType || 'business';
  const city = lead.city || 'your city';
  const rating = lead.socials?.rating ? `${String(lead.socials.rating).replace(/(\/.*|out of.*)/gi, '').trim()}★` : '';
  const reviews = lead.socials?.reviews ? `${lead.socials.reviews} reviews` : '';
  const rawIg = lead.socials?.instagramFollowers ? String(lead.socials.instagramFollowers).trim() : '';
  const igFollowers = rawIg && !/unverified|ig blocked|ig link/i.test(rawIg) ? rawIg : '';
  const summary = lead.socials?.summary ? String(lead.socials.summary).trim() : '';
  const hasRealSite = Boolean(lead.website && !/carshops\.app|grexa\.site|sites\.google\.com|wa\.me/i.test(lead.website));

  const portfolioMatch = getMatchingPortfolioLinks(lead.businessType, lead.source, summary);
  const sampleLinks = (portfolioMatch.links || []).slice(0, 2);
  const ownWork = sampleLinks.filter((l) => l.isOwn).map((l) => `${l.title}: ${l.url}`);
  const refWork = sampleLinks.filter((l) => !l.isOwn).map((l) => `${l.title} (sample): ${l.url}`);

  const factLines = [];
  if (rating || reviews) factLines.push(`• Google Proof: ${[rating, reviews].filter(Boolean).join(' • ')} in ${city}`);
  if (igFollowers) factLines.push(`• Instagram Audience: ${igFollowers} followers`);
  else if (lead.socials?.youtubeSubscribers) factLines.push(`• YouTube Audience: ${lead.socials.youtubeSubscribers} subscribers`);
  if (!hasRealSite) {
    factLines.push(
      lead.website
        ? `• Current Link Gap: Relying on ${lead.website} instead of own branded domain`
        : '• Website Gap: No standalone website — inquiries depend on manual calls/DMs'
    );
  }
  if (summary) factLines.push(`• Angle: ${summary}`);

  const buildParts = [];
  if (/car|auto|motor|self.?drive|rental/i.test(category)) {
    buildParts.push(`Custom Next.js Car Website + Live Stock/Fleet Availability + EMI/Date Booking + WhatsApp CRM for ${bizName}.`);
  } else if (/astro|tarot|vastu|jyotish|numerolog/i.test(category)) {
    buildParts.push(`Paid Consultation Portal with Calendar Slot Booking, Razorpay/UPI Checkout & Automated WhatsApp Reminders for ${bizName}.`);
  } else if (/wedding|banquet|event|bridal|saree|ethnic|decor/i.test(category)) {
    buildParts.push(`High-Trust Showcase / Lookbook Website + Date & Budget Qualifier + WhatsApp Inquiry CRM for ${bizName}.`);
  } else {
    buildParts.push(`Fast Mobile-First Business Website + Instant Inquiry/Booking Flow + WhatsApp CRM (${portfolioMatch.categoryLabel}) for ${bizName}.`);
  }
  if (ownWork.length > 0) buildParts.push(`Our Live Work: ${ownWork.join(' | ')}`);
  if (refWork.length > 0) buildParts.push(`Design Reference: ${refWork.join(' | ')}`);

  const proofHook = [rating && `${rating}`, reviews && `${reviews}`, igFollowers && `${igFollowers} IG followers`].filter(Boolean).join(' ');
  const proofDisplay = ownWork.length ? ownWork[0] : (refWork.length ? `${refWork[0]} (design sample)` : portfolioMatch.agencyUrl);

  const gujaratiScript = [
    `1. Trust Open:\n"Namaste ${owner}, kem cho? Hu Manthan bolu chu, Webiox Digital Solution, Surat mathi. Tamne WhatsApp par nano message ane live kaam moklyu tu — khali 1 minute vaat thai sake?"`,
    `2. Local Hook:\n"Me joyu ke ${bizName} ne Google par ${proofHook || 'khub saras reviews'} che ${city} ma — etlo saras bharoso banavyo che tame."`,
    `3. Tell the Problem:\n"${!hasRealSite ? 'Bas ek j gap dekhayu ke potani standalone website nathi — har customer ne call ya WhatsApp par photo, rate ane availability poochhvu pade che, phone busy hoy to inquiry miss thay che.' : 'Tamari haal ni site par fast inquiry ane automated WhatsApp CRM na hova thi ghani leads miss thati hase.'}"`,
    `4. See the Solution:\n"Ame koi marketing ke ads nathi vechta — ame tamara mate ${buildParts[0]} banavi aapiye chiye jethi dhandho smooth ane automatic chale."`,
    `5. Local Proof:\n"Ame aa j type ni live system Gujarat na businesses mate banavi che: ${proofDisplay}."`,
    `6. Easy Close:\n"Hu tamne 2 minute no live demo WhatsApp par mokli dau? Jo kaam nu lage to kaale 5 minute aaram thi vaat kariye — kayo time barabar rahe?"`,
  ].join('\n\n');

  const englishScript = [
    `1. Trust Open:\n"Hello ${owner}, Manthan here from Webiox Digital Solution (${portfolioMatch.agencyUrl}). I shared a brief note on WhatsApp — can I take 45 seconds?"`,
    `2. Local Hook:\n"${bizName} already commands strong local trust in ${city}${proofHook ? ` with ${proofHook}` : ''}."`,
    `3. Tell the Problem:\n"${!hasRealSite ? 'Without a standalone website, high-intent buyers have to call or message repeatedly for details, and inquiries leak when the phone is busy.' : 'Upgrading your current web flow with faster inquiry capture and WhatsApp automation turns existing traffic into direct bookings.'}"`,
    `4. See the Solution:\n"We don't pitch marketing ads — we build ${buildParts[0]}"`,
    `5. Local Proof:\n"You can check our live reference work here: ${proofDisplay}."`,
    `6. Easy Close:\n"Shall I drop a 2-minute live walkthrough link on WhatsApp so you can review it at ease, and we can connect tomorrow?"`,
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

export const buildGentleNudgeWhatsAppMessage = (lead) => {
  const name = (lead?.name || '').trim() || 'your business';
  const owner = getCleanOwnerName(lead?.ownerName) || `${name} team`;
  const city = (lead?.city || '').trim();
  const rating = lead?.socials?.rating ? `${String(lead.socials.rating).replace(/(\/.*|out of.*)/gi, '').trim()}★` : '';
  const portfolioMatch = getMatchingPortfolioLinks(lead?.businessType, lead?.source, lead?.socials?.summary);
  const primaryLink = portfolioMatch.links?.[0]?.url || portfolioMatch.agencyUrl;

  return [
    `Namaste ${owner}, kem cho? Manthan from Webiox${city ? ` (Surat)` : ''}.`,
    '',
    `• Gentle follow-up on the demo concept I shared for ${name}${rating ? ` (${rating} rated)` : ''}.`,
    `• Live reference link: ${primaryLink}`,
    '',
    `Can we do a quick 2-minute call today or tomorrow whenever you are free?`,
    `— Manthan, Webiox`,
  ].join('\n');
};

export const buildPostCallSummaryWhatsAppMessage = (lead) => {
  const name = (lead?.name || '').trim() || 'your business';
  const owner = getCleanOwnerName(lead?.ownerName) || `${name} team`;
  const whatToBuild = (lead?.socials?.whatToBuild || '').trim();
  const portfolioMatch = getMatchingPortfolioLinks(lead?.businessType, lead?.source, lead?.socials?.summary);
  const demoUrl = portfolioMatch.links?.[0]?.url || portfolioMatch.agencyUrl;

  const summaryScope = whatToBuild
    ? whatToBuild.split('\n')[0].trim()
    : `Custom mobile-first website + automated WhatsApp lead flow for ${name}`;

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

export const buildMiniProposalWhatsAppMessage = (lead) => {
  const name = (lead?.name || '').trim() || 'your business';
  const owner = getCleanOwnerName(lead?.ownerName) || `${name} team`;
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
    : [
        `Custom fast Next.js website tailored for ${name}`,
        `Direct WhatsApp & instant inquiry capture`,
        `Google Maps & mobile-first speed optimization`,
      ];

  const linkLines = topLinks.map((l) => `• ${l.title}: ${l.url}`);
  if (linkLines.length === 0) {
    linkLines.push(`• Agency & Work: ${portfolioMatch.agencyUrl}`);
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
