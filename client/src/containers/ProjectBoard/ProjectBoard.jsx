import React, { useState, useEffect } from "react";
import { Outlet, useLocation, useParams } from "react-router";
import { Alert, Button } from "@heroui/react";

import { getProject, changeActiveProject, getProjects } from "../../slices/project.rune";
import { getTeam, getTeamMembers, selectTeam } from "../../slices/team.rune";
import { getChart, setCharts } from "../../slices/chart.rune";
import LoadingScreen from "../../components/LoadingScreen";

function ProjectBoard() {
  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(0);
  const team = selectTeam();
  const { projectId, chartId } = useParams();
  const location = useLocation();
  const refreshKey = location.state?.refreshDashboard ? location.key : "";
  const requestKey = `${team?.id}:${projectId}:${chartId || ""}:${refreshKey}`;

  useEffect(() => {
    if (!projectId || !team?.id) return undefined;

    let cancelled = false;
    const controller = new AbortController();
    const { signal } = controller;

    const load = async () => {
      try {
        await Promise.all([
          getTeam.unwrap(team.id),
          getTeamMembers.unwrap({ team_id: team.id }),
          getProjects.unwrap({ team_id: team.id, signal }),
        ]);
        if (cancelled) return;
        const project = await getProject.unwrap({ project_id: projectId, configurationOnly: true, signal });
        if (cancelled) return;
        const charts = project.Charts || [];
        setCharts(charts.map((chart) => ({
          ...chart,
          initialDataPending: chart.type !== "markdown",
        })));
        if (chartId) {
          await getChart.unwrap({ project_id: projectId, chart_id: Number(chartId), signal });
          if (cancelled) return;
        }
        changeActiveProject(projectId);
        window.localStorage.setItem("__cb_active_team", team.id);
        setResult({ key: requestKey, error: false });

      } catch (error) {
        if (!cancelled) setResult({ key: requestKey, error: true });
      }
    };

    load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [projectId, chartId, team?.id, requestKey, retry]);

  if (result?.key !== requestKey) {
    return <LoadingScreen label="Loading dashboard" />;
  }

  if (result.error) {
    return (
      <Alert status="danger">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>Could not load this dashboard</Alert.Title>
          <Alert.Description>Check your connection and try again.</Alert.Description>
        </Alert.Content>
        <Button
          variant="secondary"
          onPress={() => {
            setResult(null);
            setRetry((value) => value + 1);
          }}
        >
          Try again
        </Button>
      </Alert>
    );
  }

  return (
    <div className="w-full bg-background">
      <Outlet />
    </div>
  );
}

export default ProjectBoard;
