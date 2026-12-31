/**
 * @file lifeosBridge.js
 * @layer Server-to-Server Outbound Webhook / Webiox Tech CRM -> LifeOS
 * @description Whenever an IMPORTANT Tech follow-up/meeting (`followupImportant: true`)
 * is created, updated, or removed in CRM, notifies LifeOS so it automatically syncs
 * into LifeOS Tasks AND Google Calendar (one unified meeting view across all apps).
 *
 * Security & Reliability:
 * - No-op if `CRM_BRIDGE_SECRET` is not configured.
 * - Strictly Tech department only (`department === 'tech'` and `!isOldData`).
 * - Zero PII sent (no raw mobile numbers or private emails).
 * - Non-blocking with 3.5s timeout so CRM saves never fail or slow down.
 */

const LIFEOS_BASE = (process.env.LIFEOS_BASE_URL || 'https://lifeos-by-manthan.vercel.app').replace(/\/+$/, '');
const CRM_PUBLIC_BASE = (process.env.CRM_PUBLIC_URL || 'https://leads.webiox.tech').replace(/\/+$/, '');

const postToLifeOS = async (body) => {
  const secret = (process.env.CRM_BRIDGE_SECRET || '').trim();
  if (!secret || secret.length < 16) return;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(`${LIFEOS_BASE}/api/crm-bridge/sync-meeting`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-LifeOS-Key': secret,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      console.warn(`[LIFEOS-BRIDGE] HTTP ${res.status} while syncing meeting.`);
    }
  } catch (err) {
    console.warn('[LIFEOS-BRIDGE] Non-fatal sync warning:', err.message);
  } finally {
    clearTimeout(timer);
  }
};

const getIstDateKey = (input) => {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
};

const syncImportantMeetingToLifeOS = (lead) => {
  if (!lead || !lead._id) return;
  const dept = lead.department || 'tech';
  if (dept !== 'tech' || lead.isOldData) return;

  const leadId = String(lead._id);
  const isClosed = lead.type === 'Won' || lead.type === 'Lost';
  const hasDate = Boolean(lead.followupDate);
  const shouldSync = Boolean(lead.followupImportant) && hasDate && !isClosed;

  if (!shouldSync) {
    postToLifeOS({ action: 'cancel', crmLeadId: leadId });
    return;
  }

  postToLifeOS({
    action: 'upsert',
    crmLeadId: leadId,
    name: String(lead.name || 'CRM Lead').trim(),
    businessType: String(lead.businessType || '').trim(),
    city: String(lead.city || '').trim(),
    type: String(lead.type || 'Warm'),
    status: String(lead.status || 'Pending'),
    followupDate: getIstDateKey(lead.followupDate),
    followupTime: String(lead.followupTime || '').trim(),
    followupLabel: String(lead.followupLabel || '').trim(),
    followupImportant: true,
    crmUrl: `${CRM_PUBLIC_BASE}/leads/${leadId}`,
  });
};

const cancelMeetingInLifeOS = (leadId) => {
  if (!leadId) return;
  postToLifeOS({ action: 'cancel', crmLeadId: String(leadId) });
};

module.exports = {
  syncImportantMeetingToLifeOS,
  cancelMeetingInLifeOS,
};
