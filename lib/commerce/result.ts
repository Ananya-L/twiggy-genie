// Rule blocks are returned, not thrown, so writes made before them (a stated allergy) still commit.
export type Code =
  | "NOT_FOUND" | "RESTAURANT_CLOSED" | "DIET_VIOLATION" | "ALLERGEN_VIOLATION" | "ALLERGEN_UNVERIFIABLE"
  | "OUT_OF_CITY" | "CART_HAS_OTHER_RESTAURANT" | "CART_EMPTY" | "QUANTITY_LIMIT"
  | "CONFIRMATION_INVALID" | "CONFIRMATION_EXPIRED" | "CONFIRMATION_USED" | "CART_CHANGED" | "CANCEL_TOO_LATE";

const MESSAGES: Record<Code, string> = {
  NOT_FOUND: "Nothing with that id was found.",
  RESTAURANT_CLOSED: "This restaurant is closed and cannot take orders.",
  DIET_VIOLATION: "This dish does not fit your diet.",
  ALLERGEN_VIOLATION: "This dish contains something you are allergic to.",
  ALLERGEN_UNVERIFIABLE: "The menu data cannot prove this dish is free of one of your allergens.",
  OUT_OF_CITY: "This restaurant does not deliver to your city.",
  CART_HAS_OTHER_RESTAURANT: "Your cart has dishes from another restaurant. Ask the user, then retry with replace_cart.",
  CART_EMPTY: "Your cart is empty.",
  QUANTITY_LIMIT: "A dish is limited to 50 per order.",
  CONFIRMATION_INVALID: "That confirmation id is not valid. Call preview_order again.",
  CONFIRMATION_EXPIRED: "That confirmation expired. Call preview_order again.",
  CONFIRMATION_USED: "That confirmation was already used.",
  CART_CHANGED: "Your cart or profile changed after the preview. Call preview_order again.",
  CANCEL_TOO_LATE: "The kitchen has started, so this order can no longer be cancelled.",
};

export type Failure = { ok: false; code: Code; message: string; reasons?: string[]; order_id?: string };

export const fail = (code: Code, extra: Partial<Failure> = {}): Failure =>
  ({ ...extra, ok: false, code, message: MESSAGES[code] });
