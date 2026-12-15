import { createFileRoute } from "@tanstack/react-router";

import { ComputerUsePage } from "../components/computerUse/ComputerUsePage";

export const Route = createFileRoute("/_chat/computer-use")({
  component: ComputerUsePage,
});
