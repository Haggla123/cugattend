import { Suspense } from 'react';
import { CheckInFlow } from '@/components/student/check-in-flow';
import { LoadingState } from '@/components/ui/states';

async function CheckInResolver({
  params,
}: {
  params: Promise<{ sessionToken: string }>;
}) {
  const { sessionToken } = await params;
  return <CheckInFlow sessionToken={sessionToken} />;
}

export default function CheckInPage({
  params,
}: {
  params: Promise<{ sessionToken: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-md px-4 py-10">
          <LoadingState label="Opening CUG Attend session..." />
        </div>
      }
    >
      <CheckInResolver params={params} />
    </Suspense>
  );
}
