'use client';

import { CodingRound } from '@/components/Round';
import { TabPage } from '@/components/TabPage';
import { BeforeSubmit, LiveCheck, SheetCheck } from '@/components/Checks';
import { Planner } from '@/components/Planner';
import { ErrorTranslator, MergeExplainer, PhotoToCode, RegexLab, ResumeCheck } from '@/components/Toolbox';

const TABS = {
  error: { label: 'Error message', show: <ErrorTranslator /> },
  before: { label: 'Before you submit', show: <BeforeSubmit /> },
  live: { label: 'Check as you type', show: <LiveCheck /> },
  plan: { label: 'Check my plan', show: <Planner key="plan" kind="plan" /> },
  tasks: { label: 'Brief to tasks', show: <Planner key="tasks" kind="tasks" /> },
  edges: { label: 'Tricky inputs', show: <Planner key="edges" kind="edges" /> },
  sheet: { label: 'Spreadsheet', show: <SheetCheck /> },
  round: { label: 'Coding round', show: <CodingRound /> },
  photo: { label: 'Photo to code', show: <PhotoToCode /> },
  merge: { label: 'Merge conflict', show: <MergeExplainer /> },
  regex: { label: 'Regex', show: <RegexLab /> },
  resume: { label: 'Resume check', show: <ResumeCheck /> },
};

export default function ToolsPage() {
  return <TabPage title="Tools" about="Help for things that are not part of one review." path="/tools" tabs={TABS} />;
}
