/** The order total the person typed ("under Rs 300", "300 ke andar"). 0 when they gave none. */
export const statedLimit = (text: string) => Number(
  // "under 30 minutes" and "within 5 km" are not money.
  /(?:under|below|less than)\s*(?:\u20b9|rs\.?)?\s*(\d{2,5})(?!\d|\s*(?:min|km))/i.exec(text)?.[1]
  ?? /(\d{2,5})\s*ke andar/i.exec(text)?.[1] ?? 0);
