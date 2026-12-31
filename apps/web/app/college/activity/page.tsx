import { ActivityList } from "../../../components/activity-list";
import { PageTitle } from "../../../components/ui";

export default function ActivityPage() {
  return (
    <>
      <PageTitle title="Activity">The latest 100 things that happened at your college.</PageTitle>
      <ActivityList path="/college/activity" />
    </>
  );
}
