'use client';

import NextLink from 'next/link';
import { useLowData } from '@/lib/lowdata';

// Next loads the pages behind links ahead of time. In low-data mode it does not.
export default function Link(props: React.ComponentProps<typeof NextLink>) {
  const low = useLowData();
  return <NextLink {...props} prefetch={low ? false : props.prefetch} />;
}
