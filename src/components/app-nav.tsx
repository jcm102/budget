
'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Banknote,
  PiggyBank,
  Settings,
  Users,
  Wallet,
  LayoutGrid,
  Landmark,
  Calculator,
  LogOut,
  Receipt,
  Repeat,
  Wrench,
  ChevronRight,
} from 'lucide-react';
import {
  SidebarContent,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarMenuSub,
  SidebarMenuSubItem,
  SidebarMenuSubButton,
  SidebarFooter,
  SidebarHeader,
} from '@/components/ui/sidebar';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { useAuth } from '@/firebase';
import { signOut } from 'firebase/auth';
import { useFloatingCalculator } from '@/hooks/use-floating-calculator';
import { cn } from '@/lib/utils';

const navItems = [
  { href: '/budget', icon: Banknote, label: 'Budget Overview' },
  { href: '/accounts', icon: Landmark, label: 'Accounts' },
  { href: '/transactions', icon: Receipt, label: 'Transaction Ledger' },
  { href: '/debt', icon: Wallet, label: 'Debt Worksheet' },
  { href: '/monthly-budget', icon: LayoutGrid, label: 'Monthly Budget' },
  { href: '/savings', icon: PiggyBank, label: 'Sinking Funds' },
  { href: '/subscriptions', icon: Repeat, label: 'Subscriptions' },
];

export function AppNav() {
  const pathname = usePathname();
  const router = useRouter();
  const auth = useAuth();
  const { toggle: toggleCalculator } = useFloatingCalculator();
  const [toolsOpen, setToolsOpen] = useState(() => pathname === '/split');

  const handleSignOut = async () => {
    await signOut(auth);
    router.push('/login');
  };

  return (
    <>
      <SidebarHeader className="p-4">
        <h2 className="text-2xl font-bold text-sidebar-primary">TaskTrack Budget</h2>
      </SidebarHeader>
      <SidebarContent>
        <SidebarMenu>
          {navItems.map((item) => (
            <SidebarMenuItem key={item.href}>
              <Link href={item.href}>
                <SidebarMenuButton isActive={pathname === item.href} tooltip={item.label}>
                  <item.icon />
                  <span>{item.label}</span>
                </SidebarMenuButton>
              </Link>
            </SidebarMenuItem>
          ))}

          <Collapsible open={toolsOpen} onOpenChange={setToolsOpen} asChild>
            <SidebarMenuItem>
              <CollapsibleTrigger asChild>
                <SidebarMenuButton isActive={pathname === '/split' && !toolsOpen} tooltip="Tools">
                  <Wrench />
                  <span>Tools</span>
                  <ChevronRight
                    className={cn(
                      'ml-auto h-4 w-4 transition-transform duration-200',
                      toolsOpen && 'rotate-90'
                    )}
                  />
                </SidebarMenuButton>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <SidebarMenuSub>
                  <SidebarMenuSubItem>
                    <SidebarMenuSubButton asChild isActive={pathname === '/split'}>
                      <Link href="/split">
                        <Users />
                        <span>Split Calculator</span>
                      </Link>
                    </SidebarMenuSubButton>
                  </SidebarMenuSubItem>
                  <SidebarMenuSubItem>
                    <SidebarMenuSubButton asChild>
                      <button type="button" onClick={toggleCalculator} className="w-full">
                        <Calculator />
                        <span>Calculator</span>
                      </button>
                    </SidebarMenuSubButton>
                  </SidebarMenuSubItem>
                </SidebarMenuSub>
              </CollapsibleContent>
            </SidebarMenuItem>
          </Collapsible>
        </SidebarMenu>
      </SidebarContent>
      <SidebarFooter className="flex-col !items-stretch gap-2">
        <Link href="/settings">
          <SidebarMenuButton isActive={pathname === '/settings'} tooltip="Settings">
            <Settings />
            <span>Settings</span>
          </SidebarMenuButton>
        </Link>
        <SidebarMenuButton onClick={handleSignOut} tooltip="Sign Out">
          <LogOut />
          <span>Sign Out</span>
        </SidebarMenuButton>
      </SidebarFooter>
    </>
  );
}
