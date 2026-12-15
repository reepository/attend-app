import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { CreateShiftForm } from '@/components/admin/create-shift-form';
import { buttonVariants } from '@/components/ui/button';

export const metadata: Metadata = {
  title: 'Attend - New Shift Template',
};

export default function NewShiftTemplatePage() {
  return (
    <div className="flex flex-col gap-5 p-5">
      <div>
        <Link
          href="/admin/shifts/templates"
          className={`w-max ${buttonVariants({ variant: 'ghost', size: 'sm' })}`}
        >
          <ArrowLeft className="size-4" />
          <span>Back to shift templates</span>
        </Link>
      </div>

      <CreateShiftForm />
    </div>
  );
}

