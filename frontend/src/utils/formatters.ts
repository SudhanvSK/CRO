/**
 * Formatting utilities for timestamps and metrics.
 * Explicitly formats all times in 24-hour Indian Standard Time (Asia/Kolkata),
 * without displaying the literal label "IST".
 */

export const formatTime24IST = (dateInput: string | Date | null | undefined): string => {
  if (!dateInput) return '-';
  try {
    let date: Date;
    if (typeof dateInput === 'string') {
      const normalized = (!dateInput.endsWith('Z') && !dateInput.includes('+') && !dateInput.includes('-'))
        ? dateInput + 'Z'
        : dateInput;
      date = new Date(normalized);
    } else {
      date = dateInput;
    }
    if (isNaN(date.getTime())) return '-';

    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return '-';
  }
};

export const formatDateTime24IST = (dateInput: string | Date | null | undefined): string => {
  if (!dateInput) return '-';
  try {
    let date: Date;
    if (typeof dateInput === 'string') {
      const normalized = (!dateInput.endsWith('Z') && !dateInput.includes('+') && !dateInput.includes('-'))
        ? dateInput + 'Z'
        : dateInput;
      date = new Date(normalized);
    } else {
      date = dateInput;
    }
    if (isNaN(date.getTime())) return '-';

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
    return '-';
  }
};
