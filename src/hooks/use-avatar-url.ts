'use client';

import * as React from 'react';
import { ref, getBlob } from 'firebase/storage';
import { useStorage, useAuth } from '@/firebase';

export const ALLOWED_AVATAR_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
] as const;

export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
export const AVATAR_ACCEPT_ATTRIBUTE = ALLOWED_AVATAR_MIME_TYPES.join(',');

export type AvatarValidationResult =
  | { valid: true }
  | { valid: false; title: string; description: string };

/**
 * Client-side pre-upload convenience check matching storage.rules limits.
 * Note: Client validation is NOT a security boundary; storage.rules enforces
 * MIME metadata and size limits server-side.
 */
export function validateAvatarFile(file: File): AvatarValidationResult {
  if (!(ALLOWED_AVATAR_MIME_TYPES as readonly string[]).includes(file.type)) {
    return {
      valid: false,
      title: 'UNSUPPORTED FORMAT',
      description: 'Only JPEG, PNG, WebP, and GIF images are permitted.',
    };
  }
  if (file.size <= 0) {
    return {
      valid: false,
      title: 'EMPTY FILE',
      description: 'Identification image cannot be empty.',
    };
  }
  if (file.size >= MAX_AVATAR_BYTES) {
    return {
      valid: false,
      title: 'ENCRYPTION LIMIT EXCEEDED',
      description: 'File size must be strictly under 5MB.',
    };
  }
  return { valid: true };
}

/**
 * Custom React hook for securely resolving private Firebase Storage avatar paths
 * to temporary, local browser object URLs via authenticated getBlob reads.
 * 
 * Security & Lifecycle Guarantees:
 * 1. Only loads from canonical storage paths ('profile-photos/{uid}').
 * 2. Authenticates reads through Firebase Storage SDK (enforcing storage.rules).
 * 3. Never renders tokenized public download URLs directly.
 * 4. Automatically revokes browser object URLs on unmount or path changes to prevent memory leaks.
 * 5. Handles missing files, unauthenticated sessions, and permission errors safely with null fallback.
 */
export function useAvatarUrl(avatarPath: string | null | undefined): string | null {
  const storage = useStorage();
  const auth = useAuth();
  const [objectUrl, setObjectUrl] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!avatarPath || !storage) {
      setObjectUrl(null);
      return;
    }

    // Resolve canonical Storage path
    let canonicalPath: string | null = null;
    if (avatarPath.startsWith('profile-photos/')) {
      canonicalPath = avatarPath;
    } else if (avatarPath.includes('profile-photos%2F')) {
      // Safely extract canonical path from previously issued tokenized URLs
      const extracted = avatarPath.split('profile-photos%2F')[1]?.split('?')[0];
      if (extracted) {
        canonicalPath = `profile-photos/${extracted}`;
      }
    } else if (avatarPath.includes('/profile-photos/')) {
      const extracted = avatarPath.split('/profile-photos/')[1]?.split('?')[0];
      if (extracted) {
        canonicalPath = `profile-photos/${extracted}`;
      }
    }

    // If not a recognized profile-photos path, fail closed to null (no public fallback)
    if (!canonicalPath) {
      setObjectUrl(null);
      return;
    }

    let isMounted = true;
    let localUrl: string | null = null;

    async function fetchBlob() {
      // Must be authenticated to read private avatar
      if (!auth?.currentUser) {
        if (isMounted) setObjectUrl(null);
        return;
      }

      try {
        const storageRef = ref(storage, canonicalPath!);
        const blob = await getBlob(storageRef);
        
        if (isMounted) {
          localUrl = URL.createObjectURL(blob);
          setObjectUrl(localUrl);
        }
      } catch {
        // Fall back gracefully to null (triggering UI AvatarFallback initials)
        if (isMounted) {
          setObjectUrl(null);
        }
      }
    }

    fetchBlob();

    return () => {
      isMounted = false;
      if (localUrl) {
        URL.revokeObjectURL(localUrl);
      }
    };
  }, [avatarPath, storage, auth?.currentUser]);

  return objectUrl;
}
