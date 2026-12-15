import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { count } from 'drizzle-orm';
import logoColor from '@/assets/logo-color.png';
import { FormIllustration } from '@/components/form-illustration';
import { SetupAccountForm } from '@/components/setup-account-form';
import { buttonVariants } from '@/components/ui/button';
import { db } from '@/db';
import { adminTable } from '@/db/schema';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Attend - Initial System Setup',
  robots: { index: false, follow: false },
};

export default async function SetupPage() {
  const [{ value: adminCount }] = await db.select({ value: count() }).from(adminTable);
  if (adminCount > 0) redirect('/login');

  return (
    <main className="grid grid-cols-1 xl:grid-cols-8 bg-background min-h-dvh">
      <div className="p-5 pr-0 col-span-5 w-full h-full hidden xl:block">
        <FormIllustration />
      </div>

      <div className="flex flex-col justify-center items-center w-full col-span-3 p-5 xl:p-16 xl:pt-10">
        <div className="flex flex-col gap-20 h-full w-full">
          <Link href="/" className={`w-max -ml-4 ${buttonVariants({ variant: 'ghost' })}`}>
            <ArrowLeft className="size-4" />
            <span>Back to home</span>
          </Link>

          <div className="w-full max-w-md space-y-6">
            <Image priority src={logoColor} alt="" width={36} />
            <SetupAccountForm />
          </div>
        </div>
      </div>
    </main>
  );
}

