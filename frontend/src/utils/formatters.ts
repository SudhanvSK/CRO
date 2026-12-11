/**
 * Formatting utilities for timestamps and metrics.
 * Normalizes UTC ISO strings (with or without 'Z') and formats them
 * in 24-hour time synced with the user's local system time (Asia/Kolkata / system clock),
 * without displaying the literal label "IST" or AM/PM.
 */

export const normalizeDate = (input: string | Date | null | undefined): Date | null => {
  if (!input) return null;
  if (input instanceof Date) return isNaN(input.getTime()) ? null : input;

  let s = String(input).trim();
  if (!s) return null;

  // If already ends with Z or z, it is explicitly UTC
  if (s.endsWith('Z') || s.endsWith('z')) {
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  }

  // Check if string contains timezone offset in the time component (after 'T' or space)
  const tIndex = s.indexOf('T') !== -1 ? s.indexOf('T') : s.indexOf(' ');
  let hasOffset = false;
  if (tIndex !== -1) {
    const timePart = s.substring(tIndex + 1);
    hasOffset = timePart.includes('+') || timePart.includes('-');
  }

  // If naive string with no timezone offset, it is UTC from SQLite/backend -> append Z
  const iso = hasOffset ? s : `${s.replace(' ', 'T')}Z`;
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : d;
};

export const formatTime24IST = (dateInput: string | Date | null | undefined): string => {
  const date = normalizeDate(dateInput);
  if (!date) return '-';

  try {
    // 24-hour format (HH:mm:ss) strictly synchronized with the user's system time (Asia/Kolkata),
    // without appending "IST" or AM/PM.
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return date.toTimeString().slice(0, 8) || '-';
  }
};

export const formatDateTime24IST = (dateInput: string | Date | null | undefined): string => {
  const date = normalizeDate(dateInput);
  if (!date) return '-';

  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return date.toLocaleDateString() || '-';
  }
};

export const formatClientIp = (ip: string | null | undefined): string => {
  if (!ip) return '127.0.0.1';
  let cleaned = String(ip).trim();
  if (!cleaned) return '127.0.0.1';
  if (cleaned.includes('%')) {
    cleaned = cleaned.split('%')[0];
  }
  if (cleaned.toLowerCase().startsWith('::ffff:')) {
    cleaned = cleaned.slice(7);
  }
  if (cleaned === '::1') {
    return '127.0.0.1';
  }
  return cleaned;
};
