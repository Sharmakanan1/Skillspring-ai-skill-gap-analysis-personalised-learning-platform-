"""Flask API and local web server for the SkillSpring career analysis app."""

from __future__ import annotations

from pathlib import Path
from urllib.parse import urlsplit

from flask import Flask, abort, jsonify, request, send_from_directory
import pandas as pd
from werkzeug.exceptions import HTTPException

from analyze_career_skills import (
    analyze_skill_gaps,
    load_dataset,
    parse_user_skills,
)
from recommender import LearningResourceRecommender
from roadmap import LearningRoadmapBuilder, load_skill_prerequisites


BASE_DIR = Path(__file__).resolve().parent
DATASET = load_dataset(BASE_DIR / "career_skill_dataset.csv")
RESOURCE_COLUMNS = {
    "resource_id",
    "title",
    "skill_tags",
    "description",
    "difficulty",
    "url",
}


def load_learning_resources(path: Path) -> pd.DataFrame:
    resources = pd.read_csv(path, dtype=str, keep_default_na=False)
    missing_columns = RESOURCE_COLUMNS.difference(resources.columns)
    if missing_columns:
        raise ValueError(
            f"Learning resource dataset is missing columns: {', '.join(sorted(missing_columns))}"
        )
    if resources.empty:
        raise ValueError("Learning resource dataset must contain at least one resource.")
    if resources.duplicated("resource_id").any():
        raise ValueError("Learning resource IDs must be unique.")
    if resources[list(RESOURCE_COLUMNS)].apply(lambda column: column.str.strip().eq("")).any().any():
        raise ValueError("Learning resource fields must not be empty.")
    if not resources["difficulty"].isin({"Beginner", "Intermediate", "Advanced"}).all():
        raise ValueError("Learning resource difficulty must be Beginner, Intermediate, or Advanced.")
    for url in resources["url"]:
        parsed_url = urlsplit(url)
        if parsed_url.scheme not in {"http", "https"} or not parsed_url.netloc:
            raise ValueError(f"Learning resource URL is invalid: {url}")
    return resources


RESOURCE_DATASET = load_learning_resources(BASE_DIR / "learning_resources.csv")
RESOURCE_RECOMMENDER = LearningResourceRecommender(RESOURCE_DATASET)
ROADMAP_PREREQUISITES = load_skill_prerequisites(
    BASE_DIR / "skill_prerequisites.csv",
    DATASET,
)
ROADMAP_BUILDER = LearningRoadmapBuilder(ROADMAP_PREREQUISITES, RESOURCE_RECOMMENDER)
FRONTEND_FILES = {
    "auth.html",
    "auth.js",
    "index.html",
    "learning-progress.js",
    "script.js",
    "styles.css",
}

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024


def find_role(career_role: str):
    """Return records for a case-insensitive role name, or an empty frame."""
    return DATASET[DATASET["career_role"].str.casefold() == career_role.casefold()]


def parse_skill_payload(value: object) -> dict[str, int | None]:
    """Validate JSON skill entries and pass them through the shared CLI parser."""
    if isinstance(value, dict):
        entries = [{"skill": skill, "level": level} for skill, level in value.items()]
    elif isinstance(value, list):
        entries = value
    else:
        raise ValueError("'skills' must be a list of skill objects or a skill-to-level object.")

    encoded_skills = []
    for entry in entries:
        if not isinstance(entry, dict):
            raise ValueError("Each skill must be an object with 'skill' and 'level' fields.")
        skill = entry.get("skill")
        level = entry.get("level")
        if not isinstance(skill, str) or not skill.strip():
            raise ValueError("Each skill must have a non-empty name.")
        skill = skill.strip()
        if any(delimiter in skill for delimiter in (",", ";", "=")):
            raise ValueError(f"Skill name '{skill}' contains an unsupported delimiter.")
        if level is None:
            encoded_skills.append(skill)
        elif isinstance(level, bool):
            raise ValueError(f"Skill level for '{skill}' must be between 1 and 5.")
        elif isinstance(level, int):
            if level not in range(1, 6):
                raise ValueError(f"Skill level for '{skill}' must be between 1 and 5.")
            encoded_skills.append(f"{skill}={level}")
        elif isinstance(level, str):
            encoded_skills.append(f"{skill}={level.strip()}")
        else:
            raise ValueError(
                f"Skill level for '{skill}' must be a level name, a number, or null."
            )

    return parse_user_skills(",".join(encoded_skills))


@app.after_request
def add_local_frontend_cors(response):
    """Allow local Live Server pages to call the API without opening it broadly."""
    origin = request.headers.get("Origin")
    if origin:
        parsed_origin = urlsplit(origin)
        if (
            parsed_origin.scheme in {"http", "https"}
            and parsed_origin.hostname in {"localhost", "127.0.0.1", "::1"}
        ):
            response.headers["Access-Control-Allow-Origin"] = origin
            response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
            response.headers["Access-Control-Allow-Headers"] = "Content-Type"
            response.headers["Vary"] = "Origin"
    return response


@app.errorhandler(HTTPException)
def handle_http_error(error: HTTPException):
    if request.path.startswith("/api/"):
        return jsonify(error=error.description), error.code
    return error


@app.get("/")
def home():
    return send_from_directory(BASE_DIR, "auth.html")


@app.get("/<path:filename>")
def frontend_file(filename: str):
    if filename not in FRONTEND_FILES:
        abort(404)
    return send_from_directory(BASE_DIR, filename)


@app.get("/api/roles")
def get_roles():
    roles = (
        DATASET[["role_id", "career_role", "role_family"]]
        .drop_duplicates()
        .sort_values("career_role")
    )
    return jsonify(roles=[
        {
            "role_id": str(role.role_id),
            "career_role": str(role.career_role),
            "role_family": str(role.role_family),
        }
        for role in roles.itertuples(index=False)
    ])


@app.get("/api/resources")
def get_learning_resources():
    return jsonify(resources=RESOURCE_RECOMMENDER.get_catalog())


@app.get("/api/roles/<career_role>/skills")
def get_role_skills(career_role: str):
    role_data = find_role(career_role)
    if role_data.empty:
        abort(404, description=f"Unknown career role '{career_role}'.")
    role_name = str(role_data.iloc[0]["career_role"])
    role_family = str(role_data.iloc[0]["role_family"])
    return jsonify(
        career_role=role_name,
        role_family=role_family,
        skills=[
            {
                "skill": str(skill.skill),
                "skill_category": str(skill.skill_category),
                "required_level": str(skill.required_level),
                "required_level_score": int(skill.required_level_score),
                "importance": int(skill.importance),
            }
            for skill in role_data.itertuples(index=False)
        ],
    )


@app.post("/api/analyze")
def analyze():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify(error="Request body must be a JSON object."), 400

    career_role = payload.get("career_role")
    if not isinstance(career_role, str) or not career_role.strip():
        return jsonify(error="'career_role' must be a non-empty role name."), 400

    try:
        user_skills = parse_skill_payload(payload.get("skills"))
        gaps, match_percent = analyze_skill_gaps(DATASET, career_role.strip(), user_skills)
    except ValueError as error:
        return jsonify(error=str(error)), 400

    role_data = find_role(career_role.strip())
    counts = gaps["status"].value_counts()
    skill_results = [
        {
            "skill": str(skill.skill),
            "required_level": str(skill.required_level),
            "required_score": int(skill.required_score),
            "importance": int(skill.importance),
            "your_level": str(skill.your_level),
            "status": str(skill.status),
            "deficit": int(skill.deficit),
        }
        for skill in gaps.itertuples(index=False)
    ]
    return jsonify(
        career_role=str(role_data.iloc[0]["career_role"]),
        role_family=str(role_data.iloc[0]["role_family"]),
        match_percent=match_percent,
        summary={
            "required_skills": int(len(gaps)),
            "missing_skills": int(counts.get("Missing", 0)),
            "weak_skills": int(counts.get("Weak", 0)),
            "skills_meeting_requirement": int(counts.get("Meets requirement", 0)),
        },
        skills=skill_results,
        recommended_resources=RESOURCE_RECOMMENDER.recommend(gaps),
        learning_roadmap=ROADMAP_BUILDER.build(
            str(role_data.iloc[0]["career_role"]),
            gaps,
        ),
    )


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000)
