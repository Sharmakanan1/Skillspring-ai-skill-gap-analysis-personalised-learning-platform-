"""Rank learning resources against missing and weak career skills."""

from __future__ import annotations

import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity


RESOURCE_COLUMNS = {
    "resource_id",
    "title",
    "skill_tags",
    "description",
    "difficulty",
    "url",
}
GAP_COLUMNS = {"skill", "status", "importance", "deficit"}


class LearningResourceRecommender:
    """Create a TF-IDF index over a resource catalog and rank skill matches."""

    def __init__(self, resources: pd.DataFrame) -> None:
        missing_columns = RESOURCE_COLUMNS.difference(resources.columns)
        if missing_columns:
            raise ValueError(
                f"Learning resources are missing columns: {', '.join(sorted(missing_columns))}"
            )
        if resources.empty:
            raise ValueError("At least one learning resource is required.")

        self.resources = resources.reset_index(drop=True).copy()
        documents = (
            self.resources["title"].astype(str)
            + " "
            + self.resources["skill_tags"].astype(str).str.replace(";", " ", regex=False)
            + " "
            + self.resources["description"].astype(str)
        )
        self.vectorizer = TfidfVectorizer(ngram_range=(1, 2), stop_words="english")
        self.resource_vectors = self.vectorizer.fit_transform(documents)

    def get_catalog(self) -> list[dict[str, object]]:
        """Return the catalog in the API's JSON-ready resource shape."""
        return [
            {
                "resource_id": str(resource.resource_id),
                "title": str(resource.title),
                "skill_tags": self._skill_tags(resource.skill_tags),
                "matched_skills": [],
                "description": str(resource.description),
                "difficulty": str(resource.difficulty),
                "url": str(resource.url),
            }
            for resource in self.resources.itertuples(index=False)
        ]

    def recommend(
        self,
        skill_gaps: pd.DataFrame,
        limit: int = 8,
        include_semantic_matches: bool = False,
    ) -> list[dict[str, object]]:
        """Return highest cosine-similarity resources for missing or weak skills."""
        missing_columns = GAP_COLUMNS.difference(skill_gaps.columns)
        if missing_columns:
            raise ValueError(
                f"Skill-gap results are missing columns: {', '.join(sorted(missing_columns))}"
            )
        if limit < 1:
            raise ValueError("Recommendation limit must be at least one.")

        gaps = skill_gaps[skill_gaps["status"].isin({"Missing", "Weak"})]
        if gaps.empty:
            return []

        skills = gaps["skill"].astype(str).tolist()
        queries = skills
        if include_semantic_matches and "recommendation_terms" in gaps:
            queries = [
                f"{skill} {terms}".strip()
                for skill, terms in zip(
                    skills,
                    gaps["recommendation_terms"].fillna("").astype(str),
                )
            ]
        skill_vectors = self.vectorizer.transform(queries)
        similarities = cosine_similarity(self.resource_vectors, skill_vectors)
        weights = [
            max(1, int(row.importance)) * max(1, int(row.deficit))
            for row in gaps.itertuples(index=False)
        ]
        total_weight = sum(weights)
        ranked = []

        for resource_index, resource in enumerate(self.resources.itertuples(index=False)):
            skill_tags = self._skill_tags(resource.skill_tags)
            resource_skill_tags = {tag.casefold() for tag in skill_tags}
            matched_skills = [
                skill for skill in skills
                if skill.casefold() in resource_skill_tags
            ]
            skill_scores = similarities[resource_index]
            related_skills = [
                skill for skill, skill_score in zip(skills, skill_scores)
                if skill.casefold() not in resource_skill_tags and float(skill_score) > 0
            ] if include_semantic_matches else []
            if not matched_skills and not related_skills:
                continue

            score = sum(
                float(skill_score) * weight
                for skill_score, weight in zip(skill_scores, weights)
            ) / total_weight
            if score <= 0:
                continue

            recommendation = {
                "resource_id": str(resource.resource_id),
                "title": str(resource.title),
                "skill_tags": skill_tags,
                "matched_skills": matched_skills,
                "description": str(resource.description),
                "difficulty": str(resource.difficulty),
                "url": str(resource.url),
                "similarity_score": round(score, 4),
            }
            if include_semantic_matches:
                recommendation["related_skills"] = related_skills
            ranked.append(recommendation)

        ranked.sort(key=lambda resource: (
            -resource["similarity_score"],
            resource["title"].casefold(),
            resource["resource_id"],
        ))
        return ranked[:limit]

    @staticmethod
    def _skill_tags(value: str) -> list[str]:
        return [tag.strip() for tag in str(value).split(";") if tag.strip()]
