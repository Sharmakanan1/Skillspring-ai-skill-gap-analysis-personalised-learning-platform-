"""Tests for prerequisite-aware personalized learning roadmaps."""

from __future__ import annotations

import unittest

from app import DATASET, app


class LearningRoadmapTests(unittest.TestCase):
    def setUp(self) -> None:
        self.client = app.test_client()

    @staticmethod
    def all_unassessed_skills(career_role: str) -> list[dict[str, object]]:
        role_skills = DATASET.loc[
            DATASET["career_role"].str.casefold() == career_role.casefold(),
            "skill",
        ]
        return [{"skill": skill, "level": None} for skill in role_skills]

    def analyze(self, career_role: str, skills: list[dict[str, object]]):
        return self.client.post("/api/analyze", json={
            "career_role": career_role,
            "skills": skills,
        })

    def test_api_orders_prerequisites_and_includes_resource_cards(self) -> None:
        response = self.analyze(
            "Frontend Developer",
            self.all_unassessed_skills("Frontend Developer"),
        )

        self.assertEqual(response.status_code, 200)
        roadmap = response.json["learning_roadmap"]
        self.assertEqual(
            [stage["title"] for stage in roadmap["stages"]],
            ["Foundation", "Intermediate", "Advanced", "Practical Project"],
        )
        roadmap_skills = [
            skill
            for stage in roadmap["stages"][:3]
            for skill in stage["skills"]
        ]
        skill_order = [skill["skill"] for skill in roadmap_skills]
        self.assertLess(skill_order.index("HTML and CSS"), skill_order.index("JavaScript"))
        self.assertLess(skill_order.index("JavaScript"), skill_order.index("React"))
        self.assertTrue(all(skill["resources"] for skill in roadmap_skills))
        self.assertEqual(roadmap["stages"][3]["project"]["skills"], skill_order)

    def test_semantic_resource_match_covers_skill_without_an_exact_tag(self) -> None:
        response = self.analyze(
            "Digital Marketing Specialist",
            self.all_unassessed_skills("Digital Marketing Specialist"),
        )

        self.assertEqual(response.status_code, 200)
        roadmap = response.json["learning_roadmap"]
        copywriting = next(
            skill
            for stage in roadmap["stages"][:3]
            for skill in stage["skills"]
            if skill["skill"] == "Copywriting"
        )
        self.assertTrue(copywriting["resources"])
        self.assertTrue(
            any("Copywriting" in resource["related_skills"] for resource in copywriting["resources"])
        )

    def test_no_gap_analysis_returns_an_empty_roadmap(self) -> None:
        career_role = "Frontend Developer"
        skills = [
            {"skill": skill["skill"], "level": 5}
            for skill in self.all_unassessed_skills(career_role)
        ]
        response = self.analyze(career_role, skills)

        self.assertEqual(response.status_code, 200)
        roadmap = response.json["learning_roadmap"]
        self.assertFalse(roadmap["has_gaps"])
        self.assertEqual(roadmap["stages"], [])


if __name__ == "__main__":
    unittest.main()
