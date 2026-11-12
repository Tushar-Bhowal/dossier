import { Suspense } from 'react';
import { ProfileHome } from '@/components/profile/ProfileHome';
import { Skeleton } from '@/components/ui/skeleton';

export default function ProfilePage() {
  return (
    <Suspense fallback={<Skeleton className="h-80 w-full" />}>
      <ProfileHome />
    </Suspense>
  );
}
