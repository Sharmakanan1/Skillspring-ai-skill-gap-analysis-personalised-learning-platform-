"""Build a career-specific learning roadmap from skill gaps and prerequisites."""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from recommender import LearningResourceRecommender


PREREQUISITE_COLUMNS = {"career_role", "skill", "prerequisite_skill"}
STAGES = (
    {
        "key": "foundation",
        "title": "Foundation",
        "description": "Build the core concepts needed for later skills.",
    },
    {
        "key": "intermediate",
        "title": "Intermediate",
        "description": "Connect foundational knowledge to role-specific methods.",
    },
    {
        "key": "advanced",
        "title": "Advanced",
        "description": "Develop the advanced skills required for this career.",
    },
    {
        "key": "project",
        "title": "Practical Project",
        "description": "Combine your roadmap skills in a portfolio-ready project.",
    },
)
SCORE_STAGE = {1: 0, 2: 0, 3: 1, 4: 2, 5: 2}


def load_skill_prerequisites(
    path: Path,
    career_dataset: pd.DataFrame,
) -> dict[str, dict[str, list[str]]]:
    """Load and validate role-specific prerequisite edges from CSV."""
    data = pd.read_csv(path, dtype=str, keep_default_na=False)
    missing_columns = PREREQUISITE_COLUMNS.difference(data.columns)
    if missing_columns:
        raise ValueError(
            f"Prerequisite dataset is missing columns: {', '.join(sorted(missing_columns))}"
        )
    if data.empty:
        raise ValueError("Prerequisite dataset must contain at least one relationship.")
    if data[list(PREREQUISITE_COLUMNS)].apply(
        lambda column: column.str.strip().eq("")
    ).any().any():
        raise ValueError("Prerequisite relationships must not contain empty fields.")
    if data.duplicated(["career_role", "skill", "prerequisite_skill"]).any():
        raise ValueError("Prerequisite relationships must be unique.")

    role_skills = {}
    role_names = {}
    for role, records in career_dataset.groupby("career_role"):
        role_key = str(role).casefold()
        role_names[role_key] = str(role)
        role_skills[role_key] = {
            str(skill).casefold(): str(skill)
            for skill in records["skill"].unique()
        }

    prerequisites: dict[str, dict[str, list[str]]] = {}
    for record in data.itertuples(index=False):
        role_key = record.career_role.strip().casefold()
        skill_key = record.skill.strip().casefold()
        prerequisite_key = record.prerequisite_skill.strip().casefold()
        if role_key not in role_skills:
            raise ValueError(f"Unknown career role in prerequisite dataset: {record.career_role}")
        if skill_key not in role_skills[role_key]:
            raise ValueError(
                f"Unknown skill '{record.skill}' for prerequisite role '{record.career_role}'."
            )
        if prerequisite_key not in role_skills[role_key]:
            raise ValueError(
                f"Unknown prerequisite '{record.prerequisite_skill}' "
                f"for role '{record.career_role}'."
            )
        if skill_key == prerequisite_key:
            raise ValueError(f"Skill '{record.skill}' cannot be its own prerequisite.")

        role_prerequisites = prerequisites.setdefault(role_key, {})
        role_prerequisites.setdefault(skill_key, []).append(
            role_skills[role_key][prerequisite_key]
        )

    for role_key, skills in role_skills.items():
        role_prerequisites = prerequisites.get(role_key, {})
        indegree = {skill_key: 0 for skill_key in skills}
        dependents = {skill_key: [] for skill_key in skills}
        for skill_key, required_skills in role_prerequisites.items():
            for required_skill in required_skills:
                required_key = required_skill.casefold()
                indegree[skill_key] += 1
                dependents[required_key].append(skill_key)
        ready = [skill_key for skill_key, count in indegree.items() if count == 0]
        visited = 0
        while ready:
            current = ready.pop()
            visited += 1
            for dependent in dependents[current]:
                indegree[dependent] -= 1
                if indegree[dependent] == 0:
                    ready.append(dependent)
        if visited != len(skills):
            raise ValueError(
                f"Prerequisite relationships for '{role_names[role_key]}' contain a cycle."
            )

    return prerequisites


class LearningRoadmapBuilder:
    """Sequence missing and weak skills and attach recommender resources."""

    def __init__(
        self,
        prerequisites: dict[str, dict[str, list[str]]],
        recommender: LearningResourceRecommender,
    ) -> None:
        self.prerequisites = prerequisites
        self.recommender = recommender

    def build(self, career_role: str, skill_gaps: pd.DataFrame) -> dict[str, object]:
        required_columns = {
            "skill",
            "required_level",
            "required_score",
            "your_level",
            "status",
            "importance",
            "deficit",
        }
        missing_columns = required_columns.difference(skill_gaps.columns)
        if missing_columns:
            raise ValueError(
                f"Skill-gap results are missing columns: {', '.join(sorted(missing_columns))}"
            )

        gap_records = [
            record
            for record in skill_gaps.to_dict(orient="records")
            if record["status"] in {"Missing", "Weak"}
        ]
        if not gap_records:
            return {
                "career_role": career_role,
                "has_gaps": False,
                "skill_count": 0,
                "stages": [],
            }

        gaps_by_key = {record["skill"].casefold(): record for record in gap_records}
        role_prerequisites = self.prerequisites.get(career_role.casefold(), {})
        dependencies = {
            skill_key: [
                prerequisite.casefold()
                for prerequisite in role_prerequisites.get(skill_key, [])
                if prerequisite.casefold() in gaps_by_key
            ]
            for skill_key in gaps_by_key
        }
        ordered_keys = self._topological_order(dependencies, gaps_by_key)

        stage_by_skill = {}
        for skill_key in ordered_keys:
            record = gaps_by_key[skill_key]
            stage_by_skill[skill_key] = max(
                [SCORE_STAGE[int(record["required_score"])]]
                + [stage_by_skill[key] for key in dependencies[skill_key]]
            )

        roadmap_skills = {}
        for skill_key in ordered_keys:
            record = gaps_by_key[skill_key]
            prerequisite_names = role_prerequisites.get(skill_key, [])
            recommendation_record = dict(record)
            recommendation_record["recommendation_terms"] = " ".join(prerequisite_names)
            skill_resources = self.recommender.recommend(
                pd.DataFrame([recommendation_record]),
                limit=3,
                include_semantic_matches=True,
            )
            roadmap_skills[skill_key] = {
                "skill": str(record["skill"]),
                "level": str(record["required_level"]),
                "current_level": str(record["your_level"]),
                "status": str(record["status"]),
                "prerequisites": prerequisite_names,
                "prerequisite_gaps": [
                    name for name in prerequisite_names
                    if name.casefold() in gaps_by_key
                ],
                "resources": skill_resources,
            }

        stage_skills = [[] for _ in range(3)]
        for skill_key in ordered_keys:
            stage_skills[stage_by_skill[skill_key]].append(roadmap_skills[skill_key])

        project_resources = []
        seen_resource_ids = set()
        for skill_key in ordered_keys:
            for resource in roadmap_skills[skill_key]["resources"]:
                resource_id = resource["resource_id"]
                if resource_id not in seen_resource_ids:
                    project_resources.append(resource)
                    seen_resource_ids.add(resource_id)
                if len(project_resources) == 4:
                    break
            if len(project_resources) == 4:
                break

        skill_names = [roadmap_skills[key]["skill"] for key in ordered_keys]
        project = {
            "title": f"Build a {career_role} portfolio project",
            "description": (
                "Apply the roadmap skills in one practical deliverable: "
                + ", ".join(skill_names)
                + "."
            ),
            "skills": skill_names,
            "resources": project_resources,
        }
        stages = [
            {
                **stage,
                "skills": stage_skills[index],
            }
            for index, stage in enumerate(STAGES[:3])
        ]
        stages.append({**STAGES[3], "project": project})
        return {
            "career_role": career_role,
            "has_gaps": True,
            "skill_count": len(ordered_keys),
            "stages": stages,
        }

    @staticmethod
    def _topological_order(
        dependencies: dict[str, list[str]],
        gaps_by_key: dict[str, dict[str, object]],
    ) -> list[str]:
        indegree = {skill_key: len(required) for skill_key, required in dependencies.items()}
        dependents = {skill_key: [] for skill_key in dependencies}
        for skill_key, required_skills in dependencies.items():
            for required_skill in required_skills:
                dependents[required_skill].append(skill_key)

        def sort_key(skill_key: str) -> tuple[int, int, str]:
            record = gaps_by_key[skill_key]
            return (
                SCORE_STAGE[int(record["required_score"])],
                -int(record["importance"]),
                skill_key,
            )

        ready = sorted(
            (skill_key for skill_key, count in indegree.items() if count == 0),
            key=sort_key,
        )
        ordered = []
        while ready:
            skill_key = ready.pop(0)
            ordered.append(skill_key)
            for dependent in dependents[skill_key]:
                indegree[dependent] -= 1
                if indegree[dependent] == 0:
                    ready.append(dependent)
                    ready.sort(key=sort_key)
        if len(ordered) != len(dependencies):
            raise ValueError("Skill prerequisites contain a cycle in the selected roadmap.")
        return ordered
