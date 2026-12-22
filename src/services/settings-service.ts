'use server';

import crypto from 'crypto';
import { db } from '@/lib/firebase-admin';

const SETTINGS_COLLECTION = 'settings';
const EXCHANGE_RATE_DOC = 'exchange-rates';
const MILEAGE_RATE_DOC = 'mileage-rates';
const REPORTS_DOC = 'reports-config';
const COMMON_ACCOUNTS_DOC = 'common-accounts';
const CALENDAR_FEED_DOC = 'subscription-calendar-feed';
const KEY_ACCOUNTS_DOC = 'key-account-balances';

export interface CalendarFeedSettings {
  token: string;
  reminderDaysMonthly: number;
  reminderDaysIrregular: number;
  updatedAt: string;
}

export async function getExchangeRate(): Promise<number> {
  const doc = await db.collection(SETTINGS_COLLECTION).doc(EXCHANGE_RATE_DOC).get();
  return doc.exists ? doc.data()?.usdToCad || 1.35 : 1.35;
}

export async function updateExchangeRate(rate: number): Promise<void> {
  await db.collection(SETTINGS_COLLECTION).doc(EXCHANGE_RATE_DOC).set({
    usdToCad: rate,
    lastUpdated: new Date().toISOString()
  }, { merge: true });
}

export async function getMileageRate(): Promise<number> {
  const doc = await db.collection(SETTINGS_COLLECTION).doc(MILEAGE_RATE_DOC).get();
  return doc.exists ? doc.data()?.rate || 0.65 : 0.65;
}

export async function updateMileageRate(rate: number): Promise<void> {
  await db.collection(SETTINGS_COLLECTION).doc(MILEAGE_RATE_DOC).set({
    rate,
    lastUpdated: new Date().toISOString()
  }, { merge: true });
}

export async function getCreditCardReportLastRunDate(): Promise<string | null> {
  const doc = await db.collection(SETTINGS_COLLECTION).doc(REPORTS_DOC).get();
  return doc.exists ? doc.data()?.ccReportLastRun || null : null;
}

export async function updateCreditCardReportLastRunDate(date: string): Promise<void> {
  await db.collection(SETTINGS_COLLECTION).doc(REPORTS_DOC).set({
    ccReportLastRun: date
  }, { merge: true });
}

export async function getCommonAccountIds(): Promise<string[]> {
  const doc = await db.collection(SETTINGS_COLLECTION).doc(COMMON_ACCOUNTS_DOC).get();
  return doc.exists ? (doc.data()?.accountIds as string[]) || [] : [];
}

export async function updateCommonAccountIds(ids: string[]): Promise<void> {
  await db.collection(SETTINGS_COLLECTION).doc(COMMON_ACCOUNTS_DOC).set(
    { accountIds: ids },
    { merge: true }
  );
}

export async function getCalendarFeedSettings(): Promise<CalendarFeedSettings | null> {
  const doc = await db.collection(SETTINGS_COLLECTION).doc(CALENDAR_FEED_DOC).get();
  if (!doc.exists) return null;
  const data = doc.data() || {};
  if (!data.token) return null;
  return {
    token: String(data.token),
    reminderDaysMonthly: typeof data.reminderDaysMonthly === 'number' ? data.reminderDaysMonthly : 1,
    reminderDaysIrregular: typeof data.reminderDaysIrregular === 'number' ? data.reminderDaysIrregular : 7,
    updatedAt: data.updatedAt || new Date().toISOString(),
  };
}

export async function getOrCreateCalendarFeedSettings(): Promise<CalendarFeedSettings> {
  const existing = await getCalendarFeedSettings();
  if (existing) return existing;

  const created: CalendarFeedSettings = {
    token: crypto.randomBytes(24).toString('hex'),
    reminderDaysMonthly: 1,
    reminderDaysIrregular: 7,
    updatedAt: new Date().toISOString(),
  };

  await db.collection(SETTINGS_COLLECTION).doc(CALENDAR_FEED_DOC).set(created);
  return created;
}

export async function regenerateCalendarFeedToken(): Promise<CalendarFeedSettings> {
  const existing = await getCalendarFeedSettings();
  const updated: CalendarFeedSettings = {
    token: crypto.randomBytes(24).toString('hex'),
    reminderDaysMonthly: existing?.reminderDaysMonthly ?? 1,
    reminderDaysIrregular: existing?.reminderDaysIrregular ?? 7,
    updatedAt: new Date().toISOString(),
  };
  await db.collection(SETTINGS_COLLECTION).doc(CALENDAR_FEED_DOC).set(updated, { merge: true });
  return updated;
}

export async function updateCalendarFeedReminders(
  reminderDaysMonthly: number,
  reminderDaysIrregular: number
): Promise<CalendarFeedSettings> {
  const existing = await getOrCreateCalendarFeedSettings();
  const updated: CalendarFeedSettings = {
    ...existing,
    reminderDaysMonthly: Math.max(0, Math.min(30, Math.floor(reminderDaysMonthly))),
    reminderDaysIrregular: Math.max(0, Math.min(60, Math.floor(reminderDaysIrregular))),
    updatedAt: new Date().toISOString(),
  };
  await db.collection(SETTINGS_COLLECTION).doc(CALENDAR_FEED_DOC).set(updated, { merge: true });
  return updated;
}

export async function getKeyAccountIds(): Promise<string[] | null> {
  const doc = await db.collection(SETTINGS_COLLECTION).doc(KEY_ACCOUNTS_DOC).get();
  if (!doc.exists) return null;
  const data = doc.data();
  return Array.isArray(data?.accountIds) ? (data.accountIds as string[]) : null;
}

export async function updateKeyAccountIds(ids: string[]): Promise<void> {
  await db.collection(SETTINGS_COLLECTION).doc(KEY_ACCOUNTS_DOC).set(
    { accountIds: ids, updatedAt: new Date().toISOString() },
    { merge: true }
  );
}