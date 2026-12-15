'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import { logoutAdmin } from '@/features/auth/actions/auth';
import { Button } from '@/components/ui/button';

export function LogoutButton() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);

  const handleLogout = async () => {
    setPending(true);
    const { error } = await logoutAdmin();
    if (!error) {
      queryClient.clear();
      router.push('/login');
      router.refresh();
    } else {
      setPending(false);
    }
  };

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label="Log out"
      title="Log out"
      disabled={pending}
      onClick={handleLogout}
    >
      <LogOut className="size-4 stroke-[2.5] shrink-0" />
    </Button>
  );
}

