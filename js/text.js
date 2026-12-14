/** Exact Punyānumodana wording, identical to the Android ReceiptTextBuilder. */

/**
 * Honorifics used in the main receipt and the extra PDF pages.
 * adult male: මහතාටත් / එතුමාගේ / මහත්මයාණෙනි
 * adult female: මහත්මියටත් / එතුමියගේ / මහත්මියනි
 * boy: පුතණුවන්ටත් / ඔහුගේ / පුතණුවනි
 * girl: දියණියන්ටත් / ඇයගේ / දියණියනි
 */
export function personTerms({ female = false, child = false } = {}) {
  if (child) {
    return female
      ? { honorific: "දියණියන්ටත්", possessive: "ඇයගේ", address: "දියණියනි" }
      : { honorific: "පුතණුවන්ටත්", possessive: "ඔහුගේ", address: "පුතණුවනි" };
  }
  return female
    ? { honorific: "මහත්මියටත්", possessive: "එතුමියගේ", address: "මහත්මියනි" }
    : { honorific: "මහතාටත්", possessive: "එතුමාගේ", address: "මහත්මයාණෙනි" };
}

export function buildReceiptText({ name, donation, female, child, manualParagraph }) {
  const safeName = String(name || "").trim();
  const safeDonation = String(donation || "").trim();
  const { honorific, possessive } = personTerms({ female, child });
  const manual = String(manualParagraph || "").trim();

  let text = "මෙම උතුම් පින්කම උදෙසා " + safeDonation +
    " කින් දායක වූ " + safeName + " " + honorific + ", " + possessive +
    " පවුලේ සියලුම දෙනාටත් මෙම උතුම් කුසල කර්මයේ ආනිශංස අත්වේවා!" +
    "\n\n" +
    "මේ සාදුකාර දී අනුමෝදන් වන සියලු පින්කම්වල පුණ්‍යානුභාවයෙන් " +
    "සියලු දෙනාටම මෙලොව යහපතත්, පරලොව සුගතියත් උදා වේවා! " +
    "සියලු දුක් දොම්නස් දුරුවී, නිදුක් නිරෝගී සුවය, සිත් සැනසීම හා " +
    "සෞභාග්‍යය උදා වේවා!" +
    "\n\n" +
    "මේ උතුම් කුසලය නිවන් අවබෝධය පිණිසම හේතු වාසනා වේවා!" +
    "\n\n" +
    "සාධු! සාධු!! සාධු!!!";

  if (manual) text += "\n\n" + manual;
  return text;
}

export function donationExamples() {
  return [
    "මූල්‍යමය දායකත්වයක් නම් : රුපියල් 5000/=",
    "ද්‍රව්‍යමය දායකත්වයක් නම් : ගඩොල් 200",
    "ආධාර කිහිපයක් ලබා දෙනවානම්, රුපියල් 5000 කින් සහ ගඩොල් 200"
  ];
}
