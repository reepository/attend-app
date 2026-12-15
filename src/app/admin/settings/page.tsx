import type { Metadata } from 'next';
import { SettingsClient } from '@/features/settings';

export const metadata: Metadata = {
  title: 'Attend - Settings',
};

export default function AdminSettingsPage() {
  return <SettingsClient />;
}
