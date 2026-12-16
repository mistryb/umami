import type { Metadata } from 'next';
import { SignupsPage } from './SignupsPage';

export default async function Page({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = await params;

  return <SignupsPage websiteId={websiteId} />;
}

export const metadata: Metadata = {
  title: 'Sign-ups',
};
