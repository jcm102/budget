
import type {Metadata} from 'next';
import { PT_Sans } from 'next/font/google';
import './globals.css';
import { Toaster } from "@/components/ui/toaster";
import { SidebarProvider, Sidebar, SidebarInset, SidebarTrigger, SidebarHeader } from '@/components/ui/sidebar';
import { AppNav } from '@/components/app-nav';
import { FirebaseClientProvider } from '@/firebase/client-provider';
import { AuthGuard } from '@/components/AuthGuard';
import { FloatingCalculator } from '@/components/floating-calculator';

const ptSans = PT_Sans({
  subsets: ['latin'],
  weight: ['400', '700'],
  style: ['normal', 'italic'],
  variable: '--font-pt-sans',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'TaskTrack Budget',
  description: 'Track your daily, weekly, and monthly budgeting tasks.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={ptSans.variable} suppressHydrationWarning>
      <body className="font-body antialiased">
        <FirebaseClientProvider>
          <AuthGuard>
            <SidebarProvider>
                <Sidebar className="[html:has(.mobile-page)_&]:hidden">
                    <AppNav />
                </Sidebar>
                <SidebarInset className="flex flex-col">
                    <SidebarHeader className="[html:has(.mobile-page)_&]:hidden">
                        <SidebarTrigger />
                    </SidebarHeader>
                    <div className="flex-grow overflow-y-auto">
                        {children}
                    </div>
                </SidebarInset>
            </SidebarProvider>
          </AuthGuard>
        </FirebaseClientProvider>
        <FloatingCalculator />
        <Toaster />
      </body>
    </html>
  );
}
