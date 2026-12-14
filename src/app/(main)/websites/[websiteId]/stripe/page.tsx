import type { Metadata } from 'next';
import { StripePage } from './StripePage';

export default async function Page({ params }: { params: Promise<{ websiteId: string }> }) {
  const { websiteId } = await params;

  return <StripePage websiteId={websiteId} />;
}

export const metadata: Metadata = {
  title: 'Stripe',
};
