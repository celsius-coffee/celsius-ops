/**
 * Minimal WhatsApp Cloud API text sender shared by order + backoffice.
 * Free-form text only works inside the 24-hour customer-service window.
 */

const GRAPH_API_VERSION = "v23.0";

export interface WhatsAppCloudSendResult {
  ok: boolean;
  status: number;
  messageId?: string;
  error?: string;
  errorCode?: number;
}

/**
 * People with a WhatsApp username can write to us without showing a phone
 * number. Meta then sends only a user ID, such as "MY.1564924302354286" or
 * "US.ENT.1181...". It must be kept whole: changing any part breaks sending.
 */
export function isWhatsAppUserId(address: string | null | undefined): boolean {
  return /^[A-Z]{2}\.(ENT\.)?[A-Za-z0-9]+$/.test((address ?? "").trim());
}

/** How a person is stored and looked up: the user ID as it is, or the phone's digits. */
export function whatsAppAddress(raw: string | null | undefined): string {
  const value = (raw ?? "").trim();
  return isWhatsAppUserId(value) ? value : value.replace(/[^0-9]/g, "");
}

/** Meta takes a phone number in `to`, and a user ID in `recipient`. */
export function whatsAppRecipient(address: string): { to: string } | { recipient: string } {
  const value = whatsAppAddress(address);
  return isWhatsAppUserId(value) ? { recipient: value } : { to: value };
}

/** The number a customer typed, as the website enquiry sends it ("Phone: 012-345 6789"). */
export function phoneTypedInMessage(body: string | null | undefined): string | null {
  const typed = (body ?? "").match(/^\s*Phone:[ \t]*(\+?\d[\d \-]{7,18})\s*$/im)?.[1];
  if (!typed) return null;
  const digits = typed.replace(/[^0-9]/g, "");
  if (digits.length < 9 || digits.length > 15) return null;
  return digits.startsWith("0") ? `6${digits}` : digits;
}

/** What the team reads for a person: "+60..." or that no number was shown. */
export function whatsAppContactLabel(address: string, typedPhone?: string | null): string {
  if (!isWhatsAppUserId(address)) return `+${address}`;
  return typedPhone ? `+${typedPhone} (typed by the customer)` : "Number not shown, reply on WhatsApp";
}

export function isWhatsAppCloudConfigured(): boolean {
  return !!(process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN);
}

export function describeWhatsAppSendError(result: WhatsAppCloudSendResult): string {
  if (result.ok) return "";
  if (result.status === 0 && !isWhatsAppCloudConfigured()) {
    return "WhatsApp is not configured. Set WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_ACCESS_TOKEN.";
  }
  if (result.status === 401 || result.status === 403) {
    return `WhatsApp token or permission missing (${result.error || `HTTP ${result.status}`}). Check WHATSAPP_ACCESS_TOKEN has whatsapp_business_messaging.`;
  }
  if (result.errorCode === 131047 || /24.?hour|re-engagement/i.test(result.error || "")) {
    return "Outside the 24-hour WhatsApp reply window. The customer needs to message again before a free-form reply can be delivered.";
  }
  return result.error || `WhatsApp send failed (HTTP ${result.status})`;
}

export async function sendWhatsAppCloudText(
  to: string,
  body: string,
  opts?: { previewUrl?: boolean; replyToWaId?: string },
): Promise<WhatsAppCloudSendResult> {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!phoneNumberId || !token) {
    return {
      ok: false,
      status: 0,
      error: "WhatsApp not configured (WHATSAPP_PHONE_NUMBER_ID / WHATSAPP_ACCESS_TOKEN)",
    };
  }
  const previewUrl = opts?.previewUrl ?? /https?:\/\//i.test(body);
  try {
    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_API_VERSION}/${phoneNumberId}/messages`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          ...whatsAppRecipient(to),
          type: "text",
          ...(opts?.replyToWaId ? { context: { message_id: opts.replyToWaId } } : {}),
          text: { preview_url: previewUrl, body },
        }),
      },
    );
    const json = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id: string }>;
      error?: { message?: string; code?: number };
    };
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: json.error?.message || `HTTP ${res.status}`,
        errorCode: json.error?.code,
      };
    }
    return { ok: true, status: res.status, messageId: json.messages?.[0]?.id };
  } catch (e) {
    return { ok: false, status: 0, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function uploadWhatsAppCloudMedia(
  bytes: Uint8Array,
  mimeType: string,
  filename: string,
): Promise<{ ok: boolean; mediaId?: string; error?: string; status: number }> {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!phoneNumberId || !token) {
    return {
      ok: false,
      status: 0,
      error: "WhatsApp not configured (WHATSAPP_PHONE_NUMBER_ID / WHATSAPP_ACCESS_TOKEN)",
    };
  }
  try {
    const form = new FormData();
    form.append("messaging_product", "whatsapp");
    form.append("type", mimeType);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    form.append("file", new Blob([copy], { type: mimeType }), filename);
    const res = await fetch(`https://graph.facebook.com/${GRAPH_API_VERSION}/${phoneNumberId}/media`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    const json = (await res.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
    if (!res.ok || !json.id) {
      return { ok: false, status: res.status, error: json.error?.message || `HTTP ${res.status}` };
    }
    return { ok: true, status: res.status, mediaId: json.id };
  } catch (e) {
    return { ok: false, status: 0, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function sendWhatsAppCloudDocument(
  to: string,
  opts: { mediaId: string; filename: string; caption?: string; replyToWaId?: string },
): Promise<WhatsAppCloudSendResult> {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!phoneNumberId || !token) {
    return {
      ok: false,
      status: 0,
      error: "WhatsApp not configured (WHATSAPP_PHONE_NUMBER_ID / WHATSAPP_ACCESS_TOKEN)",
    };
  }
  try {
    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_API_VERSION}/${phoneNumberId}/messages`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          ...whatsAppRecipient(to),
          type: "document",
          ...(opts.replyToWaId ? { context: { message_id: opts.replyToWaId } } : {}),
          document: {
            id: opts.mediaId,
            filename: opts.filename,
            ...(opts.caption ? { caption: opts.caption } : {}),
          },
        }),
      },
    );
    const json = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id: string }>;
      error?: { message?: string; code?: number };
    };
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: json.error?.message || `HTTP ${res.status}`,
        errorCode: json.error?.code,
      };
    }
    return { ok: true, status: res.status, messageId: json.messages?.[0]?.id };
  } catch (e) {
    return { ok: false, status: 0, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function sendWhatsAppCloudPdf(
  to: string,
  bytes: Uint8Array,
  filename: string,
  caption?: string,
): Promise<WhatsAppCloudSendResult> {
  const uploaded = await uploadWhatsAppCloudMedia(bytes, "application/pdf", filename);
  if (!uploaded.ok || !uploaded.mediaId) {
    return { ok: false, status: uploaded.status, error: uploaded.error || "WhatsApp media upload failed" };
  }
  return sendWhatsAppCloudDocument(to, { mediaId: uploaded.mediaId, filename, caption });
}

async function sendWhatsAppCloudPayload(
  payload: Record<string, unknown>,
): Promise<WhatsAppCloudSendResult> {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!phoneNumberId || !token) {
    return {
      ok: false,
      status: 0,
      error: "WhatsApp not configured (WHATSAPP_PHONE_NUMBER_ID / WHATSAPP_ACCESS_TOKEN)",
    };
  }
  try {
    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_API_VERSION}/${phoneNumberId}/messages`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
    );
    const json = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id: string }>;
      error?: { message?: string; code?: number };
    };
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: json.error?.message || `HTTP ${res.status}`,
        errorCode: json.error?.code,
      };
    }
    return { ok: true, status: res.status, messageId: json.messages?.[0]?.id };
  } catch (e) {
    return { ok: false, status: 0, error: e instanceof Error ? e.message : String(e) };
  }
}

export function buildWhatsAppCloudFlowPayload(opts: {
  to: string;
  flowId: string;
  body: string;
  cta: string;
  screen?: string;
  flowToken?: string;
  replyToWaId?: string;
  data?: Record<string, string>;
  headerImageUrl?: string;
}): Record<string, unknown> {
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    ...whatsAppRecipient(opts.to),
    type: "interactive",
    ...(opts.replyToWaId ? { context: { message_id: opts.replyToWaId } } : {}),
    interactive: {
      type: "flow",
      ...(opts.headerImageUrl
        ? { header: { type: "image", image: { link: opts.headerImageUrl } } }
        : {}),
      body: { text: opts.body },
      action: {
        name: "flow",
        parameters: {
          flow_message_version: "3",
          flow_token: opts.flowToken || `cart-${Date.now()}`,
          flow_id: opts.flowId,
          flow_cta: opts.cta,
          flow_action: "navigate",
          mode: "published",
          flow_action_payload: {
            screen: opts.screen || "DETAILS",
            ...(opts.data && Object.keys(opts.data).length > 0 ? { data: opts.data } : {}),
          },
        },
      },
    },
  };
}

export function buildWhatsAppCloudLocationRequestPayload(opts: {
  to: string;
  body: string;
  replyToWaId?: string;
}): Record<string, unknown> {
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    ...whatsAppRecipient(opts.to),
    type: "interactive",
    ...(opts.replyToWaId ? { context: { message_id: opts.replyToWaId } } : {}),
    interactive: {
      type: "location_request_message",
      body: { text: opts.body },
      action: { name: "send_location" },
    },
  };
}

export async function sendWhatsAppCloudFlow(
  to: string,
  opts: {
    flowId: string;
    body: string;
    cta: string;
    screen?: string;
    flowToken?: string;
    replyToWaId?: string;
    data?: Record<string, string>;
    headerImageUrl?: string;
  },
): Promise<WhatsAppCloudSendResult> {
  return sendWhatsAppCloudPayload(buildWhatsAppCloudFlowPayload({ to, ...opts }));
}

export function buildWhatsAppCloudCtaUrlPayload(opts: {
  to: string;
  body: string;
  displayText: string;
  url: string;
  replyToWaId?: string;
}): Record<string, unknown> {
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    ...whatsAppRecipient(opts.to),
    type: "interactive",
    ...(opts.replyToWaId ? { context: { message_id: opts.replyToWaId } } : {}),
    interactive: {
      type: "cta_url",
      body: { text: opts.body },
      action: {
        name: "cta_url",
        parameters: {
          display_text: opts.displayText,
          url: opts.url,
        },
      },
    },
  };
}

export async function sendWhatsAppCloudCtaUrl(
  to: string,
  opts: { body: string; displayText: string; url: string; replyToWaId?: string },
): Promise<WhatsAppCloudSendResult> {
  return sendWhatsAppCloudPayload(buildWhatsAppCloudCtaUrlPayload({ to, ...opts }));
}

export function buildWhatsAppCloudReplyButtonsPayload(opts: {
  to: string;
  body: string;
  buttons: Array<{ id: string; title: string }>;
  replyToWaId?: string;
  headerDocument?: { mediaId: string; filename: string };
}): Record<string, unknown> {
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    ...whatsAppRecipient(opts.to),
    type: "interactive",
    ...(opts.replyToWaId ? { context: { message_id: opts.replyToWaId } } : {}),
    interactive: {
      type: "button",
      ...(opts.headerDocument
        ? {
            header: {
              type: "document",
              document: {
                id: opts.headerDocument.mediaId,
                filename: opts.headerDocument.filename,
              },
            },
          }
        : {}),
      body: { text: opts.body },
      action: {
        buttons: opts.buttons.slice(0, 3).map((button) => ({
          type: "reply",
          reply: { id: button.id, title: button.title },
        })),
      },
    },
  };
}

export async function sendWhatsAppCloudReplyButtons(
  to: string,
  opts: {
    body: string;
    buttons: Array<{ id: string; title: string }>;
    replyToWaId?: string;
    headerDocument?: { mediaId: string; filename: string };
  },
): Promise<WhatsAppCloudSendResult> {
  return sendWhatsAppCloudPayload(buildWhatsAppCloudReplyButtonsPayload({ to, ...opts }));
}

export function buildWhatsAppCloudImagePayload(opts: {
  to: string;
  link: string;
  caption?: string;
  replyToWaId?: string;
}): Record<string, unknown> {
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    ...whatsAppRecipient(opts.to),
    type: "image",
    ...(opts.replyToWaId ? { context: { message_id: opts.replyToWaId } } : {}),
    image: {
      link: opts.link,
      ...(opts.caption ? { caption: opts.caption } : {}),
    },
  };
}

export async function sendWhatsAppCloudImage(
  to: string,
  opts: { link: string; caption?: string; replyToWaId?: string },
): Promise<WhatsAppCloudSendResult> {
  return sendWhatsAppCloudPayload(buildWhatsAppCloudImagePayload({ to, ...opts }));
}

export async function sendWhatsAppCloudLocationRequest(
  to: string,
  body: string,
  opts?: { replyToWaId?: string },
): Promise<WhatsAppCloudSendResult> {
  return sendWhatsAppCloudPayload(
    buildWhatsAppCloudLocationRequestPayload({ to, body, replyToWaId: opts?.replyToWaId }),
  );
}

export async function sendWhatsAppCloudTemplate(
  to: string,
  templateName: string,
  languageCode = "en",
  components?: unknown[],
): Promise<WhatsAppCloudSendResult> {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!phoneNumberId || !token) {
    return {
      ok: false,
      status: 0,
      error: "WhatsApp not configured (WHATSAPP_PHONE_NUMBER_ID / WHATSAPP_ACCESS_TOKEN)",
    };
  }
  try {
    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_API_VERSION}/${phoneNumberId}/messages`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          ...whatsAppRecipient(to),
          type: "template",
          template: {
            name: templateName,
            language: { code: languageCode },
            ...(components && components.length ? { components } : {}),
          },
        }),
      },
    );
    const json = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id: string }>;
      error?: { message?: string; code?: number };
    };
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: json.error?.message || `HTTP ${res.status}`,
        errorCode: json.error?.code,
      };
    }
    return { ok: true, status: res.status, messageId: json.messages?.[0]?.id };
  } catch (e) {
    return { ok: false, status: 0, error: e instanceof Error ? e.message : String(e) };
  }
}
