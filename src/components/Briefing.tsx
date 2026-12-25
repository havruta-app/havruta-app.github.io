/**
 * "My day": the home dashboard.
 * Four calm cards instead of counters: today on a time axis, what still needs submitting,
 * the latest course messages, grades with study hours; then the courses, each in its own color.
 * Loaded lazily so the first screen stays light.
 */
import "./now.css";
import "./briefing.css";
import { lazy, Suspense, useEffect, useState } from "react";
import { type Course } from "../db/db";
import { newDraft, type PersonalDraft } from "../planner/personal";
import Changes from "./Changes";
import { Hold } from "./settle";
import { type Lens } from "./briefing/shared";
import { DeadlinesWidget } from "./briefing/Deadlines";
import { AgendaWidget } from "./briefing/Agenda";
import { MessagesWidget } from "./briefing/Messages";
import { GradesWidget } from "./briefing/Grades";
import { ExamStrip, CoursesStrip } from "./briefing/Courses";
export { daysOn, daysUntil, urgency } from "./briefing/shared";
export { agendaRows, lookahead, countdown } from "./briefing/Agenda";
export { splitDismissed } from "./briefing/Messages";

const HoursWidget = lazy(() => import("./HoursWidget"));
const PersonalItemDialog = lazy(() => import("./PersonalItemDialog"));

export default function Briefing({ courses, lens }: { courses: Course[]; lens: Lens }) {
  const [draft, setDraft] = useState<PersonalDraft | null>(null);
  useEffect(() => {
    const open = () => setDraft(newDraft(new Date(), undefined, "task"));
    window.addEventListener("havruta:add-task", open);
    return () => window.removeEventListener("havruta:add-task", open);
  }, []);
  return (
    <div className="space-y-3 sm:space-y-4">
      <ExamStrip sees={lens.sees} />
      {/* Three columns on a computer, so the day, the work, the grades, the messages and the courses share one screen;
          two on a small laptop; on a phone the same order from top to bottom. */}
      <div className="dash-cols">
        <div><AgendaWidget onAdd={setDraft} sees={lens.sees} /><Changes sees={lens.sees} /></div>
        <div><DeadlinesWidget lens={lens} /><MessagesWidget sees={lens.sees} /></div>
        <div><GradesWidget lens={lens} /><CoursesStrip courses={courses} /><Suspense fallback={<Hold />}><HoursWidget /></Suspense></div>
      </div>
      {draft && <Suspense fallback={null}><PersonalItemDialog draft={draft} onClose={() => setDraft(null)} /></Suspense>}
    </div>
  );
}
