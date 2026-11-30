"""Explore the career-role skill dataset with Pandas."""

from __future__ import annotations

import argparse
from pathlib import Path

import pandas as pd


DATASET_PATH = Path(__file__).with_name("career_skill_dataset.csv")
REQUIRED_COLUMNS = {
    "role_id",
    "career_role",
    "role_family",
    "skill",
    "skill_category",
    "required_level",
    "required_level_score",
    "importance",
}
LEVELS = {
    1: "Novice",
    2: "Beginner",
    3: "Intermediate",
    4: "Advanced",
    5: "Expert",
}
LEVEL_NAMES = {level.casefold(): score for score, level in LEVELS.items()}


def load_dataset(path: Path = DATASET_PATH) -> pd.DataFrame:
    """Load the CSV and validate its schema and skill-rating values."""
    data = pd.read_csv(path)
    missing_columns = REQUIRED_COLUMNS.difference(data.columns)
    if missing_columns:
        raise ValueError(f"Dataset is missing columns: {', '.join(sorted(missing_columns))}")
    if data.empty:
        raise ValueError("Dataset must contain at least one role-skill record.")
    if data.duplicated(["role_id", "skill"]).any():
        raise ValueError("Each career role must have unique skill records.")
    if not data["required_level_score"].between(1, 5).all():
        raise ValueError("Required-level scores must be between 1 and 5.")
    if not data["importance"].between(1, 5).all():
        raise ValueError("Importance ratings must be between 1 and 5.")

    expected_levels = data["required_level_score"].map(LEVELS)
    if not data["required_level"].eq(expected_levels).all():
        raise ValueError("Required-level labels must match their numeric scores.")
    return data


def parse_user_skills(value: str) -> dict[str, int | None]:
    """Parse a comma/semicolon-separated skill list with optional level scores."""
    if not value.strip():
        raise ValueError("At least one user skill is required.")

    skills: dict[str, int | None] = {}
    entries = [entry.strip() for entry in value.replace(";", ",").split(",") if entry.strip()]
    for entry in entries:
        if "=" not in entry:
            skill = entry.strip()
            if not skill:
                continue
            skills[skill.casefold()] = None
            continue

        skill, raw_level = (part.strip() for part in entry.split("=", 1))
        if not skill:
            continue
        try:
            level = int(raw_level)
        except ValueError:
            level = LEVEL_NAMES.get(raw_level.casefold())
        if level is not None and level not in range(1, 6):
            raise ValueError(f"Skill level for '{skill}' must be between 1 and 5.")
        if level is None and raw_level.casefold() not in LEVEL_NAMES:
            raise ValueError(
                f"Unknown level '{raw_level}' for '{skill}'. "
                "Use 1-5 or Novice, Beginner, Intermediate, Advanced, Expert."
            )
        skills[skill.casefold()] = level
    if not skills:
        raise ValueError("At least one user skill is required.")
    return skills


def analyze_skill_gaps(
    data: pd.DataFrame,
    career_role: str,
    user_skills: dict[str, int | None],
) -> tuple[pd.DataFrame, float]:
    """Compare user skill levels with a role and return gaps plus match percentage."""
    role_data = data[data["career_role"].str.casefold() == career_role.casefold()]
    if role_data.empty:
        roles = ", ".join(sorted(data["career_role"].unique()))
        raise ValueError(f"Unknown role '{career_role}'. Available roles: {roles}")

    rows = []
    weighted_matches = 0.0
    total_weight = 0.0
    for record in role_data.itertuples(index=False):
        user_level = user_skills.get(record.skill.casefold())
        deficit = None if user_level is None else max(0, record.required_level_score - user_level)
        if user_level is None:
            status = "Missing"
        elif deficit == 0:
            status = "Meets requirement"
        else:
            status = "Weak"

        weight = record.importance
        total_weight += weight
        if user_level is not None:
            weighted_matches += weight * min(user_level, record.required_level_score) / record.required_level_score

        rows.append({
            "skill": record.skill,
            "required_level": record.required_level,
            "required_score": record.required_level_score,
            "importance": record.importance,
            "your_level": LEVELS[user_level] if user_level is not None else "Not assessed",
            "status": status,
            "deficit": deficit if deficit is not None else record.required_level_score,
        })

    gaps = pd.DataFrame(rows)
    gaps = gaps.sort_values(
        ["status", "deficit", "importance", "skill"],
        ascending=[True, False, False, True],
    )
    match_percent = round(weighted_matches / total_weight * 100, 1) if total_weight else 0.0
    return gaps, match_percent


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Summarize career roles and required skills from the CSV dataset."
    )
    parser.add_argument(
        "--role",
        help="Show the required skills for a role (case-insensitive exact match).",
    )
    parser.add_argument(
        "--csv",
        type=Path,
        default=DATASET_PATH,
        help="Path to a career-skill CSV (defaults to the project dataset).",
    )
    parser.add_argument(
        "--skills",
        help="Comma-separated user skills, optionally with levels "
        "(for example: 'Python=3,Pandas=2,CSV=2').",
    )
    args = parser.parse_args()

    data = load_dataset(args.csv)
    if args.skills:
        if not args.role:
            parser.error("--role is required when --skills is provided.")
        try:
            user_skills = parse_user_skills(args.skills)
            gaps, match_percent = analyze_skill_gaps(data, args.role, user_skills)
        except ValueError as error:
            parser.error(str(error))
        print(f"Career role: {args.role}")
        print(f"Estimated weighted skill match: {match_percent}%")
        print(gaps.to_string(index=False))
        return

    if args.role:
        matches = data[data["career_role"].str.casefold() == args.role.casefold()]
        if matches.empty:
            roles = ", ".join(sorted(data["career_role"].unique()))
            parser.error(f"Unknown role '{args.role}'. Available roles: {roles}")
        print(
            matches[
                ["skill", "skill_category", "required_level", "importance"]
            ].to_string(index=False)
        )
        return

    role_count = data["role_id"].nunique()
    skill_count = data["skill"].nunique()
    print(f"Career roles: {role_count}")
    print(f"Unique skills: {skill_count}")
    print(f"Role-skill records: {len(data)}")
    print("\nMost common skills across roles:")
    summary = (
        data.groupby("skill", as_index=False)
        .agg(
            role_count=("role_id", "nunique"),
            average_importance=("importance", "mean"),
        )
        .sort_values(
            ["role_count", "average_importance", "skill"],
            ascending=[False, False, True],
        )
        .head(10)
    )
    summary["average_importance"] = summary["average_importance"].round(2)
    print(summary.to_string(index=False))


if __name__ == "__main__":
    main()
