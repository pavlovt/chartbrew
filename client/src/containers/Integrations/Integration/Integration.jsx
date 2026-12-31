import React, { useEffect, useRef } from "react"
import { useSelector } from "react-redux";
import { useParams } from "react-router";
import { Spinner } from "@heroui/react";

import { getIntegration, selectIntegrations } from "../../../slices/integration.rune";
import SlackIntegration from "./SlackIntegration";
import WebhookIntegration from "./WebhookIntegration";
import { selectUser } from "../../../slices/user";
import { selectTeam } from "../../../slices/team";

function Integration() {
  const integrations = selectIntegrations();

  const params = useParams();
  const team = useSelector(selectTeam);
  const user = useSelector(selectUser);
  const integration = integrations.find((i) => i.id === params.integrationId);
  const initRef = useRef(false);

  useEffect(() => {
    if (team?.id && !initRef.current) {
      initRef.current = true;
      getIntegration.run({ team_id: team?.id, integration_id: params.integrationId });
    }
  }, [team?.id]);

  if (!team?.TeamRoles?.some((role) => role.user_id === user.id && ["teamOwner", "teamAdmin"].includes(role.role))) {
    return <p>Only team owners and admins can manage integrations.</p>;
  }

  if (!integration?.id) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 h-full">
        <Spinner variant="simple" size="lg" />
        <div className="text-sm text-foreground-500">Loading integration...</div>
      </div>
    );
  }

  return (
    <>
      {integration?.type === "slack" && <SlackIntegration integration={integration} />}
      {integration?.type === "webhook" && <WebhookIntegration integration={integration} />}
    </>
  )
}

export default Integration
