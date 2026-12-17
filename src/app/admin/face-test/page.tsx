import type { Metadata } from 'next';
import { FaceTestBench } from '@/features/attendance';

export const metadata: Metadata = {
  title: 'Attend - Face Test Mode',
};

export default function AdminFaceTestPage() {
  return (
    <div className="flex min-w-0 flex-col gap-5 p-5">
      <FaceTestBench />
    </div>
  );
}

