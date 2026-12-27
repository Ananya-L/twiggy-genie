/** The order total the person typed ("under Rs 1,500", "300 ke andar"). 0 when they gave none. */
export function statedLimit(text: string) {
  const plain = text.replace(/(\d),(?=\d{3})/g, "$1");
  const found = Number(
    // "under 30 minutes", "within 5 km" and "under 500 calories" are not money.
    /(?:under|below|less than|within|up ?to|max)\s*(?:\u20b9|rs\.?|inr)?\s*(\d{2,5})(?!\d|\s*(?:-|min|km|k?cal|years?))/i.exec(plain)?.[1]
    ?? /(\d{2,5})\s*(?:rs\.?|rupaye|rupees)?\s*ke andar/i.exec(plain)?.[1] ?? 0);
  // No order costs under Rs 50: a smaller number is an age or a count.
  return found >= 50 ? found : 0;
}
