// How an order the Buyer agent suggested is told apart: its clientRequestId.
// "buyer:<uuid>" is still as the Buyer wrote it, so tomorrow's run may refresh
// it; "buyer-edited:<uuid>" was changed or approved by a person and is theirs.
export const BUYER_TAG = "buyer:";
const EDITED_TAG = "buyer-edited:";

export const isBuyerDraft = (id: string | null | undefined): id is `buyer:${string}` => !!id?.startsWith(BUYER_TAG);
export const isBuyerOrder = (id: string | null | undefined): boolean => isBuyerDraft(id) || !!id?.startsWith(EDITED_TAG);
export const markEdited = (id: string): string => (isBuyerDraft(id) ? EDITED_TAG + id.slice(BUYER_TAG.length) : id);
