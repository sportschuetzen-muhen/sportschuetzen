// supabase/functions/_shared/bank-mail-parser.ts
// ==============================================================================
// Reine Parser- & Klassifikations-Helfer fuer process-bank-mails
// Ausgelagert fuer seiteneffektfreie Deno-Fixture-Tests (B-10, T44).
// ==============================================================================

import type { ParsedEmailMessage } from "./imap-client.ts";

export interface ParsedPaymentInfo {
  contractNumber: string | null;
  amount: number | null;
  bookingDate: string | null;
  payerName: string | null;
  payerAddress: string | null;
  rentDate: string | null;
  rawSender: string;
  subject: string;
  dateStr: string;
}

export const FOLDER_ROOT = "Vermietungen";
export const FOLDER_QUEUE = "Vermietungen/Raiffeisen";
export const FOLDER_DONE = "Vermietungen/Raiffeisen/Verarbeitet";
export const FOLDER_ERROR = "Vermietungen/Raiffeisen/Fehler";
export const FOLDER_INQUIRIES = "Vermietungen/Anfragen";
export const FOLDER_CONTRACTS = "Vermietungen/Mietverträge";
export const FOLDER_PAID = "Vermietungen/Zahlung erhalten";
export const FOLDER_CANCELLED = "Vermietungen/Stornierungen";
export const FOLDER_WIRTSCHAFT = "Vermietungen/Info Wirtschaftsteam";
export const FOLDER_REMINDERS = "Vermietungen/Mahnungen";
export const LEGACY_FOLDER_QUEUE = "Raiffeisen";
export const ARCHIVE_AFTER_DAYS = 7;

export const ALL_RENTAL_FOLDERS = [
  FOLDER_ROOT,
  FOLDER_QUEUE,
  FOLDER_DONE,
  FOLDER_ERROR,
  FOLDER_INQUIRIES,
  FOLDER_CONTRACTS,
  FOLDER_PAID,
  FOLDER_CANCELLED,
  FOLDER_WIRTSCHAFT,
  FOLDER_REMINDERS,
];

export function parseRaiffeisenMail(msg: Pick<ParsedEmailMessage, "from" | "subject" | "dateStr" | "plainText">): ParsedPaymentInfo {
  const fullText = (msg.subject + "\n" + msg.plainText)
    .replace(/&#35;/g, "#")
    .replace(/\r/g, "");

  let contractNumber: string | null = null;
  const matchV = fullText.match(/V-(\d{4}-N?\d{3,4})/i);
  if (matchV) {
    contractNumber = `V-${matchV[1].toUpperCase()}`;
  } else {
    const matchHash = fullText.match(/##(\d{4}-N?\d{3,4})##/i);
    if (matchHash) contractNumber = `V-${matchHash[1].toUpperCase()}`;
  }

  let amount: number | null = null;
  const matchAmt1 = fullText.match(/Betrag:\s*([\d']+[.,]\d{2})\s*CHF/i);
  if (matchAmt1) {
    amount = parseFloat(matchAmt1[1].replace(/'/g, "").replace(",", "."));
  } else {
    const matchAmt2 = fullText.match(/([\d']+[.,]\d{2})\s*CHF/i);
    if (matchAmt2) {
      amount = parseFloat(matchAmt2[1].replace(/'/g, "").replace(",", "."));
    } else {
      const matchAmt3 = fullText.match(/(?:Betrag:\s*)?CHF\s*([\d']+[.,]\d{2})/i);
      if (matchAmt3) {
        amount = parseFloat(matchAmt3[1].replace(/'/g, "").replace(",", "."));
      }
    }
  }

  let bookingDate: string | null = null;
  const matchDate = fullText.match(/Buchungsdatum:\s*(\d{2})\.(\d{2})\.(\d{4})/i);
  if (matchDate) {
    bookingDate = `${matchDate[3]}-${matchDate[2]}-${matchDate[1]}`;
  }

  let payerName: string | null = null;
  const matchName1 = fullText.match(/Bezahlt für:\s*([^\n\r,;/]+)/i);
  if (matchName1) {
    payerName = matchName1[1].trim();
  } else {
    const matchName2 = fullText.match(/Gutschrift\s+([A-ZÄÖÜ][a-zäöüß]+(?:\s+[A-ZÄÖÜ][a-zäöüß]+)+)/);
    if (matchName2) {
      payerName = matchName2[1].trim();
    }
  }

  let payerAddress: string | null = null;
  const matchAddr = fullText.match(/-\s*([^,\n\r]+,\s*\d{4}\s+[^,\n\r]+)/);
  if (matchAddr) {
    payerAddress = matchAddr[1].trim();
  }

  let rentDate: string | null = null;
  const matchRentDate = fullText.match(/Miete(?:\s+vom|\s+am)?\s*(\d{2})\.(\d{2})\.(\d{4})/i);
  if (matchRentDate) {
    rentDate = `${matchRentDate[3]}-${matchRentDate[2]}-${matchRentDate[1]}`;
  }

  return {
    contractNumber,
    amount,
    bookingDate,
    payerName,
    payerAddress,
    rentDate,
    rawSender: msg.from,
    subject: msg.subject,
    dateStr: msg.dateStr,
  };
}

export function formatImapDate(d: Date): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const day = String(d.getUTCDate()).padStart(2, "0");
  const mon = months[d.getUTCMonth()];
  const year = d.getUTCFullYear();
  return `${day}-${mon}-${year}`;
}

export function classifyRentalInboxMail(rawSubject: string): string | null {
  const s = String(rawSubject || "").replace(/\s+/g, " ").trim();
  if (!s || /^(re|aw|fwd|wg)\s*:/i.test(s)) return null;

  const ALERT_SYMBOLS = ["\u26A0", "\u274C", "\u2753", "\uD83D\uDEA8"];
  if (
    ALERT_SYMBOLS.some((sym) => s.includes(sym)) ||
    /\b(Dringend|Fehler|Systemfehler|NOTFALL-SYSTEM|Zahlung zu niedrig|Keine passende Reservation|stornierten Vertrag)\b/i.test(s)
  ) {
    return null;
  }

  if (/Bank-Mail/i.test(s) && (/Zahlung bestätigt/i.test(s) || /Bereits bezahlt/i.test(s))) {
    return FOLDER_DONE;
  }
  if (/Terminanfrage.*Schützenstube/i.test(s) || /Neue Vorab-Terminanfrage/i.test(s)) {
    return FOLDER_INQUIRIES;
  }
  if (/Mietvertrag\s+Schützenstube/i.test(s)) {
    return FOLDER_CONTRACTS;
  }
  if (/Zahlung erhalten.*Schützenstube/i.test(s) || /Schlüsselübergabe\s+Schützenstube/i.test(s)) {
    return FOLDER_PAID;
  }
  if (/Reservation storniert.*Schützenstube/i.test(s)) {
    return FOLDER_CANCELLED;
  }
  if (/Schützenhaus-Reservation bezahlt/i.test(s)) {
    return FOLDER_WIRTSCHAFT;
  }
  if (/Zahlungserinnerung.*Schützenstube/i.test(s)) {
    return FOLDER_REMINDERS;
  }

  return null;
}
