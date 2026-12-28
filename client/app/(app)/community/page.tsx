'use client';

import { BugHunt, MentorBoard, OpenSource, PeerExchange } from '@/components/Community';
import { TabPage } from '@/components/TabPage';

const TABS = {
  hunt: { label: 'Bug of the week', show: <BugHunt /> },
  exchange: { label: 'Review exchange', show: <PeerExchange /> },
  mentors: { label: 'Mentors', show: <MentorBoard /> },
  opensource: { label: 'Open source', show: <OpenSource /> },
};

export default function CommunityPage() {
  return <TabPage title="Community" about="People helping each other, and one hidden bug a week for everybody." path="/community" tabs={TABS} />;
}
