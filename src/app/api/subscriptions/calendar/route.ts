import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import * as SettingsService from '@/services/settings-service';
import * as SubscriptionService from '@/services/subscription-service';
import * as AccountDetailsService from '@/services/account-details-service';
import * as BudgetCategoryService from '@/services/budget-category-service';
import { generateSubscriptionsIcs } from '@/lib/subscription-calendar';

export const dynamic = 'force-dynamic';

function timingSafeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function GET(request: NextRequest) {
  try {
    const token = request.nextUrl.searchParams.get('token') || '';
    const settings = await SettingsService.getCalendarFeedSettings();

    if (!settings || !token || !timingSafeCompare(token, settings.token)) {
      return new NextResponse('Unauthorized: Invalid or missing calendar token.', {
        status: 401,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }

    const [subscriptions, accounts, categories, exchangeRate] = await Promise.all([
      SubscriptionService.getSubscriptions('all'),
      AccountDetailsService.getAccounts(),
      BudgetCategoryService.getCategories(),
      SettingsService.getExchangeRate(),
    ]);

    const accountMap = accounts.reduce((acc, item) => {
      acc[item.id] = item.name;
      return acc;
    }, {} as Record<string, string>);

    const budgetCategoryMap = categories.reduce((acc, item) => {
      acc[item.id] = item.name;
      return acc;
    }, {} as Record<string, string>);

    const icsContent = generateSubscriptionsIcs({
      subscriptions,
      accountMap,
      budgetCategoryMap,
      exchangeRate,
      reminderDaysMonthly: settings.reminderDaysMonthly,
      reminderDaysIrregular: settings.reminderDaysIrregular,
    });

    const isDownload = request.nextUrl.searchParams.get('download') === '1';

    return new NextResponse(icsContent, {
      status: 200,
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': `${isDownload ? 'attachment' : 'inline'}; filename="tasktrack-subscriptions.ics"`,
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
    });
  } catch (error) {
    console.error('Failed to generate subscriptions calendar feed:', error);
    return new NextResponse('Failed to generate calendar feed.', {
      status: 500,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}
