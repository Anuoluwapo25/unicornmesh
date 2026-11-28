import type { GrantStatus, MilestoneStatus } from "@unicornmesh/sdk";
import { Badge, type Tone } from "./ui";

const GRANT: Record<GrantStatus, [string, Tone]> = {
  draft: ["Draft", "neutral"],
  active: ["Active", "accent"],
  completed: ["Completed", "sky"],
  cancelled: ["Cancelled", "danger"],
};

const MILESTONE: Record<MilestoneStatus, [string, Tone]> = {
  pending: ["Not started", "neutral"],
  submitted: ["Awaiting review", "warn"],
  changesRequested: ["Changes requested", "violet"],
  approved: ["Approved · unpaid", "sky"],
  rejected: ["Rejected", "danger"],
  paid: ["Paid", "accent"],
};

export const GrantStatusBadge = ({ status }: { status: GrantStatus }) => (
  <Badge tone={GRANT[status][1]} dot>
    {GRANT[status][0]}
  </Badge>
);

export const MilestoneStatusBadge = ({ status }: { status: MilestoneStatus }) => (
  <Badge tone={MILESTONE[status][1]} dot>
    {MILESTONE[status][0]}
  </Badge>
);
