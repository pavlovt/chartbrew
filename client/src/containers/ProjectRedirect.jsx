import React, { useEffect, useRef } from "react";
import { useNavigate, useParams } from "react-router";

import LoadingScreen from "../components/LoadingScreen";
import { getProject } from "../slices/project.rune";

function ProjectRedirect() {
  const params = useParams();
  const navigate = useNavigate();

  const initRef = useRef(false);

  useEffect(() => {
    if (params.projectId && !initRef.current) {
      getProject.run({ project_id: params.projectId, active: true })
        .then((project) => {
          if (project) {
            navigate(`/${project.team_id}/${project.id}/dashboard`);
          } else {
            navigate("/");
          }
        })
        .catch(() => {
          navigate("/");
        });
      initRef.current = true;
    }
  }, [params]);

  return <LoadingScreen label="Loading dashboard" />;

}

export default ProjectRedirect;
