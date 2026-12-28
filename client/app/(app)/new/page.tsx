import { NewReview } from '@/components/NewReview';

export default async function NewReviewPage({ searchParams }: { searchParams: Promise<Record<'from' | 'team' | 'assignment' | 'room' | 'sample' | 'hand', string | string[] | undefined>> }) {
  const given = await searchParams;
  const one = (name: keyof typeof given) => (typeof given[name] === 'string' ? given[name] : undefined);
  const props = { from: one('from'), team: one('team'), assignment: one('assignment'), room: one('room'), sample: one('sample'), hand: one('hand') };
  return <NewReview key={Object.values(props).join()} {...props} />;
}
