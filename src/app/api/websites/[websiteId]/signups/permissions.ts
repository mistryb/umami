import type { Auth } from '@/lib/types';
import { canViewWebsite } from '@/permissions';

/**
 * Sign-ups come from the website's own app: signed-in users who can see the website only,
 * never a share link or board, even one that shows every analytics section.
 */
export async function canViewSignups(auth: Auth | null | undefined, websiteId: string) {
  if (!auth?.user || auth.shareToken) {
    return false;
  }

  return canViewWebsite({ user: auth.user }, websiteId);
}
