import { createFileRoute } from "@tanstack/react-router";

import { TaskSplitPage } from "../components/taskSplit/TaskSplitPage";

export const Route = createFileRoute("/_chat/task-split")({
  component: TaskSplitPage,
});
