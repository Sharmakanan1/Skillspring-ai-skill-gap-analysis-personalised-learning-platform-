"""Tests for CSV-backed TF-IDF learning resource recommendations."""

from __future__ import annotations

import unittest

from app import app


class LearningResourceRecommendationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.client = app.test_client()

    def test_resource_catalog_is_returned_from_csv(self) -> None:
        response = self.client.get("/api/resources")

        self.assertEqual(response.status_code, 200)
        resources = response.json["resources"]
        self.assertEqual(len(resources), 36)
        self.assertIn("title", resources[0])
        self.assertIn("skill_tags", resources[0])
        self.assertIn("url", resources[0])

    def test_analysis_returns_similarity_ranked_gap_resources(self) -> None:
        response = self.client.post("/api/analyze", json={
            "career_role": "Data Analyst",
            "skills": [
                {"skill": "SQL", "level": 2},
                {"skill": "Data visualization", "level": None},
                {"skill": "Statistics", "level": 3},
                {"skill": "Python", "level": 3},
                {"skill": "Spreadsheet analysis", "level": None},
                {"skill": "Communication", "level": None},
            ],
        })

        self.assertEqual(response.status_code, 200)
        resources = response.json["recommended_resources"]
        self.assertIn("SQLBolt interactive lessons", {resource["title"] for resource in resources})
        scores = [resource["similarity_score"] for resource in resources]
        self.assertEqual(scores, sorted(scores, reverse=True))
        gap_skills = {"SQL", "Data visualization", "Spreadsheet analysis", "Communication"}
        for resource in resources:
            self.assertTrue(gap_skills.intersection(resource["matched_skills"]))
            self.assertTrue(set(resource["matched_skills"]).issubset(resource["skill_tags"]))
            self.assertTrue(resource["url"].startswith("https://"))
            self.assertTrue(resource["description"])
            self.assertTrue(resource["difficulty"])

    def test_analysis_returns_no_resources_when_all_skills_meet_requirements(self) -> None:
        skills = [
            "SQL",
            "Data visualization",
            "Statistics",
            "Python",
            "Spreadsheet analysis",
            "Communication",
        ]
        response = self.client.post("/api/analyze", json={
            "career_role": "Data Analyst",
            "skills": [{"skill": skill, "level": 5} for skill in skills],
        })

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["recommended_resources"], [])


if __name__ == "__main__":
    unittest.main()
